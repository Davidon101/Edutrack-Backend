/**
 * @fileoverview Global storage module exposing {@link StorageService}.
 * @module StorageModule
 */

import { Global, Module } from '@nestjs/common';
import { StorageService } from './storage.service';

/**
 * Global module providing S3-compatible object storage.
 */
@Global()
@Module({
  providers: [StorageService],
  exports: [StorageService],
})
export class StorageModule {}
