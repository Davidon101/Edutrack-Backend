/**
 * @fileoverview Global mail module exposing {@link MailService} to the whole app.
 * @module MailModule
 */

import { Global, Module } from '@nestjs/common';
import { MailService } from './mail.service';

/**
 * Global module providing outbound email (SMTP via nodemailer).
 */
@Global()
@Module({
  providers: [MailService],
  exports: [MailService],
})
export class MailModule {}
