/**
 * @fileoverview Outbound email service (SMTP via nodemailer).
 * Used for password reset emails. If SMTP is not configured, emails are not
 * sent: in development the reset token is logged to the console instead, and in
 * production a warning is logged.
 * @module MailService
 */

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

/** Escapes text for safe inclusion in HTML. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Sends transactional email for EduTrack.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: Transporter | null = null;

  /**
   * @param config - Nest config service (reads the `mail` config block)
   */
  constructor(private readonly config: ConfigService) {
    const host = this.config.get<string>('mail.host');
    if (host) {
      const port = this.config.get<number>('mail.port', 587);
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: this.config.get<string>('mail.user')
          ? {
              user: this.config.get<string>('mail.user'),
              pass: this.config.get<string>('mail.pass'),
            }
          : undefined,
      });
    }
  }

  /** Whether SMTP is configured. */
  get isConfigured(): boolean {
    return this.transporter !== null;
  }

  /**
   * Sends a password reset email containing the reset token and, when
   * `RESET_PASSWORD_URL` is set, a clickable link carrying the token.
   *
   * Never throws: delivery failures are logged so the forgot-password endpoint
   * keeps returning the same response whether or not the email exists.
   *
   * @param to - Recipient email address
   * @param fullName - Recipient's display name
   * @param token - Password reset token (valid for 1 hour)
   * @returns `true` if the email was handed to the SMTP server, otherwise `false`
   */
  async sendPasswordReset(
    to: string,
    fullName: string,
    token: string,
  ): Promise<boolean> {
    if (!this.transporter) {
      if (process.env.NODE_ENV === 'development') {
        this.logger.log(`[DEV] Password reset token for ${to}: ${token}`);
      } else {
        this.logger.warn(
          'SMTP is not configured (set SMTP_HOST etc.) — password reset email not sent',
        );
      }
      return false;
    }

    const baseUrl = this.config.get<string>('mail.resetUrl');
    const link = baseUrl
      ? `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`
      : undefined;
    const from = this.config.get<string>('mail.from');
    const name = escapeHtml(fullName || 'there');

    const text =
      `Hello ${fullName || 'there'},\n\n` +
      `We received a request to reset your EduTrack password.\n\n` +
      (link ? `Reset link: ${link}\n\n` : '') +
      `Reset code: ${token}\n\n` +
      `This expires in 1 hour. If you did not request this, ignore this email.\n\n` +
      `— EduTrack AI`;

    const html =
      `<p>Hello ${name},</p>` +
      `<p>We received a request to reset your EduTrack password.</p>` +
      (link
        ? `<p><a href="${escapeHtml(link)}">Reset your password</a></p>`
        : '') +
      `<p>Reset code: <strong>${escapeHtml(token)}</strong></p>` +
      `<p>This expires in 1 hour. If you did not request this, ignore this email.</p>` +
      `<p>— EduTrack AI</p>`;

    try {
      await this.transporter.sendMail({
        from,
        to,
        subject: 'Reset your EduTrack password',
        text,
        html,
      });
      return true;
    } catch (err) {
      this.logger.error(
        `Failed to send password reset email to ${to}`,
        err instanceof Error ? err.stack : String(err),
      );
      return false;
    }
  }
}
