/**
 * @fileoverview Application configuration factory loading settings from environment variables.
 * Provides port, CORS, JWT, file upload, and super admin defaults.
 * @module common/config/app
 */

/**
 * Interface representing the application configuration settings.
 */
export interface AppConfiguration {
  port: number;
  corsOrigins: string[];
  jwt: {
    secret: string;
    refreshSecret: string;
    expiresIn: string;
    refreshExpiresIn: string;
  };
  upload: {
    maxFileSizeMb: number;
  };
  storage: {
    bucket?: string;
    region: string;
    endpoint?: string;
    accessKeyId?: string;
    secretAccessKey?: string;
    forcePathStyle: boolean;
  };
  mail: {
    resendApiKey?: string;
    from?: string;
    resetUrl?: string;
  };
  superAdmin: {
    email?: string;
    password?: string;
    name: string;
  };
}

/**
 * Generates application configuration mapping environment variables into typed structures.
 *
 * @returns {AppConfiguration} Structured configuration object for NestJS ConfigModule.
 *
 * @example
 * ```ts
 * import { ConfigModule } from '@nestjs/config';
 * import { appConfig } from './common/config/app.config';
 *
 * ConfigModule.forRoot({
 *   load: [appConfig],
 *   isGlobal: true,
 * });
 * ```
 */
export const appConfig = (): AppConfiguration => ({
  port: parseInt(process.env.PORT || '3000', 10),
  corsOrigins: process.env.CORS_ORIGINS?.split(',').map((o) => o.trim()).filter(Boolean) || ['http://localhost:3000'],

  jwt: {
    // No default values: validateEnv() (env.validation.ts) refuses to start
    // without strong, distinct secrets.
    secret: process.env.JWT_SECRET as string,
    refreshSecret: process.env.JWT_REFRESH_SECRET as string,
    expiresIn: process.env.JWT_EXPIRES_IN || '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d',
  },

  upload: {
    maxFileSizeMb: parseInt(process.env.MAX_FILE_SIZE_MB || '10', 10),
  },

  // S3-compatible object storage (AWS S3, Cloudflare R2, Backblaze B2, MinIO...)
  storage: {
    bucket: process.env.STORAGE_BUCKET,
    region: process.env.STORAGE_REGION || 'auto',
    endpoint: process.env.STORAGE_ENDPOINT,
    accessKeyId: process.env.STORAGE_ACCESS_KEY_ID,
    secretAccessKey: process.env.STORAGE_SECRET_ACCESS_KEY,
    forcePathStyle: process.env.STORAGE_FORCE_PATH_STYLE === 'true',
  },

  mail: {
    resendApiKey: process.env.RESEND_API_KEY,
    from: process.env.MAIL_FROM,
    resetUrl: process.env.RESET_PASSWORD_URL,
  },

  superAdmin: {
    email: process.env.SUPER_ADMIN_EMAIL,
    password: process.env.SUPER_ADMIN_PASSWORD,
    name: process.env.SUPER_ADMIN_NAME || 'Dragks Technologies',
  },
});
