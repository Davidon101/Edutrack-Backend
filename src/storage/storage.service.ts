/**
 * @fileoverview S3-compatible object storage (AWS S3, Cloudflare R2, Backblaze
 * B2, MinIO, ...). The app never writes files to local disk in production: on
 * serverless hosts the filesystem is read-only/ephemeral, so anything that must
 * survive a request (e.g. import error reports) is stored here.
 *
 * Configure with STORAGE_BUCKET, STORAGE_ACCESS_KEY_ID and
 * STORAGE_SECRET_ACCESS_KEY. For non-AWS providers also set STORAGE_ENDPOINT
 * (Cloudflare R2: https://<account-id>.r2.cloudflarestorage.com, region "auto").
 * @module StorageService
 */

import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

/**
 * Thin wrapper over the S3 client for storing and reading small files.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly client: S3Client | null;
  private readonly bucket?: string;

  /**
   * @param config - Nest config service (reads the `storage` config block)
   */
  constructor(private readonly config: ConfigService) {
    this.bucket = this.config.get<string>('storage.bucket');
    const accessKeyId = this.config.get<string>('storage.accessKeyId');
    const secretAccessKey = this.config.get<string>('storage.secretAccessKey');

    this.client =
      this.bucket && accessKeyId && secretAccessKey
        ? new S3Client({
            region: this.config.get<string>('storage.region', 'auto'),
            endpoint: this.config.get<string>('storage.endpoint') || undefined,
            forcePathStyle: this.config.get<boolean>(
              'storage.forcePathStyle',
              false,
            ),
            credentials: { accessKeyId, secretAccessKey },
          })
        : null;

    if (!this.client) {
      this.logger.warn(
        'Object storage is not configured (STORAGE_BUCKET / STORAGE_ACCESS_KEY_ID / STORAGE_SECRET_ACCESS_KEY) — import error reports will not be saved',
      );
    }
  }

  /** Whether object storage is configured. */
  get isConfigured(): boolean {
    return this.client !== null;
  }

  /**
   * Uploads a file.
   *
   * @param key - Object key, e.g. `error-reports/<schoolId>/<fileId>.csv`
   * @param body - File contents
   * @param contentType - MIME type, e.g. `text/csv`
   * @throws {ServiceUnavailableException} If storage is not configured
   */
  async put(
    key: string,
    body: Buffer | string,
    contentType: string,
  ): Promise<void> {
    const { client, bucket } = this.require();
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  /**
   * Downloads a file into memory (intended for small files such as CSVs).
   *
   * @param key - Object key
   * @returns The file contents, or `null` if the object does not exist
   * @throws {ServiceUnavailableException} If storage is not configured
   */
  async get(key: string): Promise<Buffer | null> {
    const { client, bucket } = this.require();
    try {
      const res = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );
      if (!res.Body) return null;
      return Buffer.from(await res.Body.transformToByteArray());
    } catch (err: any) {
      if (err?.name === 'NoSuchKey' || err?.$metadata?.httpStatusCode === 404) {
        return null;
      }
      throw err;
    }
  }

  /** Returns the client and bucket, or throws if storage is not configured. */
  private require(): { client: S3Client; bucket: string } {
    if (!this.client || !this.bucket) {
      throw new ServiceUnavailableException(
        'File storage is not configured on this server',
      );
    }
    return { client: this.client, bucket: this.bucket };
  }
}
