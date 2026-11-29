/**
 * @fileoverview Outbound email service backed by Resend (https://resend.com).
 *
 * Needs `RESEND_API_KEY` and `MAIL_FROM` (an address on a domain you have
 * verified in Resend). If either is missing nothing is sent: in development the
 * reset token is logged to the console, in production a warning is logged.
 * @module MailService
 */

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';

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
  private readonly resend: Resend | null;
  private readonly from?: string;
  private readonly resetUrl?: string;

  /**
   * @param config - Nest config service (reads the `mail` config block)
   */
  constructor(private readonly config: ConfigService) {
    const apiKey = this.config.get<string>('mail.resendApiKey');
    this.from = this.config.get<string>('mail.from');
    this.resetUrl = this.config.get<string>('mail.resetUrl');
    this.resend = apiKey && this.from ? new Resend(apiKey) : null;
  }

  /** Whether Resend is configured (API key and sender address both set). */
  get isConfigured(): boolean {
    return this.resend !== null;
  }

  /**
   * Sends a password reset email containing the reset code and, when
   * `RESET_PASSWORD_URL` is set, a clickable link carrying the token.
   *
   * Never throws: delivery failures are logged so the forgot-password endpoint
   * returns the same response whether or not the email exists.
   *
   * @param to - Recipient email address
   * @param fullName - Recipient's display name
   * @param token - Password reset token (valid for 1 hour)
   * @returns `true` if Resend accepted the email, otherwise `false`
   */
  async sendPasswordReset(
    to: string,
    fullName: string,
    token: string,
  ): Promise<boolean> {
    if (!this.resend || !this.from) {
      if (process.env.NODE_ENV === 'development') {
        this.logger.log(`[DEV] Password reset token for ${to}: ${token}`);
      } else {
        this.logger.warn(
          'Resend is not configured (set RESEND_API_KEY and MAIL_FROM) — password reset email not sent',
        );
      }
      return false;
    }

    const link = this.resetUrl
      ? `${this.resetUrl}${this.resetUrl.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`
      : undefined;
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
      const { error } = await this.resend.emails.send({
        from: this.from,
        to,
        subject: 'Reset your EduTrack password',
        text,
        html,
      });
      if (error) {
        this.logger.error(
          `Resend rejected password reset email to ${to}: ${error.name} — ${error.message}`,
        );
        return false;
      }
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
