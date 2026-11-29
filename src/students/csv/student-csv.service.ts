/**
 * @fileoverview Student CSV import service.
 * Parses student roster CSVs, validates rows against class rosters and unique admission numbers,
 * provides preview tokens, and executes batch student generation.
 * @module students/csv/student-csv.service
 */

import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { StudentsService } from '../students.service';
import { Gender } from '@prisma/client';
import { v4 as uuid } from 'uuid';
import { StorageService } from '../../storage/storage.service';
import { toCsv } from '../../common/utils/csv.util';

/**
 * Representation of a parsed CSV row for student bulk upload.
 */
export interface StudentCsvRow {
  rowNumber: number;
  fullName: string;
  gender: string;
  dateOfBirth: string;
  className: string;
  admissionNumber: string;
  // studentId is NEVER read from CSV — always auto-generated
  status: 'VALID' | 'ERROR';
  reason?: string;
  resolvedClassId?: string;
}

/** How long an uploaded preview stays valid before /confirm refuses it. */
const PREVIEW_TTL_MS = 30 * 60 * 1000;

/**
 * Service managing CSV parsing, row verification, and confirmation imports for students.
 */
@Injectable()
export class StudentCsvService {
  /**
   * Initializes the StudentCsvService.
   *
   * @param prisma - Prisma database client.
   * @param studentsService - Service executing student creation.
   */
  private readonly logger = new Logger(StudentCsvService.name);

  constructor(
    private prisma: PrismaService,
    private studentsService: StudentsService,
    private storage: StorageService,
  ) {}

  /**
   * Returns the standard student CSV template as text (generated in memory, nothing is written to disk).
   *
   * Note: The `studentId` column is omitted because it is always auto-generated.
   *
   * @returns {string} CSV text of the template.
   *
   * @example
   * ```ts
   * const csv = studentCsvService.getTemplateCsv();
   * ```
   */
  public getTemplateCsv(): string {
    return toCsv(
      ['fullName', 'gender', 'dateOfBirth', 'className', 'admissionNumber'],
      [['David John Okafor', 'MALE', '2015-04-10', 'Primary 4 Gold', 'BFA/ADM/2025/001']],
    );
  }

  /**
   * Parses uploaded CSV buffer, validates student fields and class references, and returns a preview summary.
   *
   * @param fileBuffer - Raw buffer of uploaded file.
   * @param originalName - Original filename.
   * @param schoolId - UUID of the school.
   * @param uploadedBy - UUID of the administrator uploading the file.
   * @returns Preview token, breakdown counts, and parsed row array.
   * @throws {BadRequestException} If the file is empty or missing required columns.
   *
   * @example
   * ```ts
   * const preview = await studentCsvService.uploadCsv(file.buffer, 'students.csv', 'school-uuid', 'admin-uuid');
   * ```
   */
  async uploadCsv(
    fileBuffer: Buffer,
    originalName: string,
    schoolId: string,
    uploadedBy: string,
  ) {
    const content = fileBuffer.toString('utf-8');
    const lines = content
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length < 2)
      throw new BadRequestException('CSV file is empty or has no data rows');

    const headers = lines[0]
      .toLowerCase()
      .split(',')
      .map((h) => h.trim());
    for (const req of [
      'fullname',
      'gender',
      'dateofbirth',
      'classname',
      'admissionnumber',
    ]) {
      if (!headers.includes(req))
        throw new BadRequestException(`CSV missing required column: ${req}`);
    }

    // Pre-load all active classes for this school for validation
    const classes = await this.prisma.class.findMany({
      where: { schoolId, isActive: true },
      select: { id: true, name: true },
    });
    const classMap = new Map(classes.map((c) => [c.name.toLowerCase(), c]));

    // Pre-load existing admission numbers for duplicate detection
    const existingAdmNums = await this.prisma.student.findMany({
      where: { schoolId },
      select: { admissionNumber: true },
    });
    const admNumSet = new Set(
      existingAdmNums.map((s) => s.admissionNumber.toLowerCase()),
    );

    const rows: StudentCsvRow[] = [];
    const admNumsInBatch = new Set<string>(); // Catch duplicates within the CSV itself

    for (let i = 1; i < lines.length; i++) {
      const values = lines[i].split(',').map((v) => v.trim());
      const col: any = {};
      headers.forEach((h, idx) => {
        col[h] = values[idx] || '';
      });

      const row: StudentCsvRow = {
        rowNumber: i,
        fullName: col['fullname'] || '',
        gender: (col['gender'] || '').toUpperCase(),
        dateOfBirth: col['dateofbirth'] || '',
        className: col['classname'] || '',
        admissionNumber: col['admissionnumber'] || '',
        status: 'VALID',
      };

      // Validate each field
      if (!row.fullName || row.fullName.length < 2) {
        row.status = 'ERROR';
        row.reason = 'fullName is required (min 2 chars)';
      } else if (!['MALE', 'FEMALE'].includes(row.gender)) {
        row.status = 'ERROR';
        row.reason = 'gender must be MALE or FEMALE';
      } else if (!row.dateOfBirth || isNaN(Date.parse(row.dateOfBirth))) {
        row.status = 'ERROR';
        row.reason = 'dateOfBirth must be a valid date e.g. 2015-04-10';
      } else if (!row.className) {
        row.status = 'ERROR';
        row.reason = 'className is required';
      } else if (!classMap.has(row.className.toLowerCase())) {
        row.status = 'ERROR';
        row.reason = `Class "${row.className}" not found in this school`;
      } else if (!row.admissionNumber) {
        row.status = 'ERROR';
        row.reason = 'admissionNumber is required — admin must provide it';
      } else if (admNumSet.has(row.admissionNumber.toLowerCase())) {
        row.status = 'ERROR';
        row.reason = `Admission number "${row.admissionNumber}" already exists in this school`;
      } else if (admNumsInBatch.has(row.admissionNumber.toLowerCase())) {
        row.status = 'ERROR';
        row.reason = `Admission number "${row.admissionNumber}" appears more than once in this CSV`;
      } else {
        row.resolvedClassId = classMap.get(
          row.className.toLowerCase(),
        )!.id;
        admNumsInBatch.add(row.admissionNumber.toLowerCase());
      }

      rows.push(row);
    }

    const validCount = rows.filter((r) => r.status === 'VALID').length;
    const errorCount = rows.filter((r) => r.status === 'ERROR').length;

    const fileRecord = await this.prisma.file.create({
      data: {
        schoolId,
        uploadedBy,
        fileName: originalName,
        fileType: 'STUDENT_IMPORT',
        mimeType: 'text/csv',
        status: 'PROCESSING',
        totalRows: rows.length,
      },
    });

    const previewToken = uuid();
    // Stored in the database (not memory) so confirm works on any server instance.
    await this.prisma.csvPreview.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    await this.prisma.csvPreview.create({
      data: {
        token: previewToken,
        schoolId,
        kind: 'STUDENT',
        uploadedBy,
        fileId: fileRecord.id,
        rows: rows as any,
        expiresAt: new Date(Date.now() + PREVIEW_TTL_MS),
      },
    });

    return {
      data: {
        previewToken,
        fileName: originalName,
        totalRows: rows.length,
        validRows: validCount,
        errorRows: errorCount,
        rows,
      },
      message: 'CSV parsed. Review rows and call /confirm to import.',
    };
  }

  /**
   * Confirms a preview session and creates records for all valid rows in the CSV.
   *
   * @param previewToken - Preview token generated during upload.
   * @param schoolId - UUID of the school.
   * @param adminId - UUID of the administrator confirming the import.
   * @returns Summary of imported and failed records.
   * @throws {BadRequestException} If the preview session has expired or is invalid.
   *
   * @example
   * ```ts
   * const result = await studentCsvService.confirmCsv('preview-token', 'school-uuid', 'admin-uuid');
   * ```
   */
  async confirmCsv(previewToken: string, schoolId: string, adminId: string) {
    const stored = await this.prisma.csvPreview.findUnique({
      where: { token: previewToken },
    });
    if (!stored || stored.kind !== 'STUDENT' || stored.expiresAt < new Date())
      throw new BadRequestException(
        'Preview session expired. Please upload the CSV again.',
      );
    if (stored.schoolId !== schoolId)
      throw new BadRequestException('Invalid preview token');

    // Claim the preview atomically so a double-click / retry cannot import twice.
    const claimed = await this.prisma.csvPreview.deleteMany({
      where: { token: previewToken, schoolId },
    });
    if (claimed.count !== 1)
      throw new BadRequestException(
        'This preview was already confirmed. Upload the CSV again if needed.',
      );

    const preview = {
      rows: stored.rows as unknown as StudentCsvRow[],
      schoolId: stored.schoolId,
      uploadedBy: stored.uploadedBy,
      fileId: stored.fileId ?? undefined,
    };

    const validRows = preview.rows.filter((r) => r.status === 'VALID');
    const errorRows = preview.rows.filter((r) => r.status === 'ERROR');

    let created = 0;
    const runtimeFailed: any[] = [];

    for (const row of validRows) {
      try {
        await this.studentsService.createStudent(schoolId, adminId, {
          fullName: row.fullName,
          gender: row.gender as Gender,
          dateOfBirth: row.dateOfBirth,
          classId: row.resolvedClassId!,
          admissionNumber: row.admissionNumber,
        });
        created++;
      } catch (err) {
        runtimeFailed.push({ ...row, reason: err.message });
      }
    }

    const totalFailed = errorRows.length + runtimeFailed.length;
    const status =
      totalFailed === 0
        ? 'COMPLETED'
        : created === 0
          ? 'FAILED'
          : 'PARTIALLY_COMPLETED';

    if (preview.fileId) {
      const errorPath =
        totalFailed > 0
          ? await this.saveErrorReport(schoolId, preview.fileId, [
              ...errorRows,
              ...runtimeFailed,
            ])
          : undefined;
      await this.prisma.file.update({
        where: { id: preview.fileId },
        data: {
          status,
          successRows: created,
          failedRows: totalFailed,
          ...(errorPath && { errorPath }),
        },
      });
    }

    await this.prisma.auditLog.create({
      data: {
        schoolId,
        userId: adminId,
        action: 'IMPORT',
        entity: 'Student',
        after: {
          created,
          failed: totalFailed,
          total: preview.rows.length,
        } as any,
      },
    });

    return {
      data: {
        created,
        failed: totalFailed,
        total: preview.rows.length,
        status,
        importId: preview.fileId,
      },
      message: `Import complete. ${created} students created.`,
    };
  }

  /**
   * Saves a CSV of the rows that failed validation or import to object storage.
   * Never throws: if storage is unavailable the import still succeeds, just
   * without a downloadable error report.
   *
   * @param schoolId - School UUID (used in the storage key)
   * @param fileId - Import record UUID (used in the storage key)
   * @param failed - Rows that failed, each with a `reason`
   * @returns The storage key, or `undefined` if nothing was saved
   */
  private async saveErrorReport(
    schoolId: string,
    fileId: string,
    failed: StudentCsvRow[],
  ): Promise<string | undefined> {
    if (!this.storage.isConfigured) return undefined;
    const key = `error-reports/${schoolId}/${fileId}.csv`;
    try {
      await this.storage.put(
        key,
        toCsv(
          ['row', 'fullName', 'gender', 'dateOfBirth', 'className', 'admissionNumber', 'reason'],
          failed.map((r) => [r.rowNumber, r.fullName, r.gender, r.dateOfBirth, r.className, r.admissionNumber, r.reason]),
        ),
        'text/csv',
      );
      return key;
    } catch (err) {
      this.logger.error(
        `Could not save error report for import ${fileId}`,
        err instanceof Error ? err.stack : String(err),
      );
      return undefined;
    }
  }
}
