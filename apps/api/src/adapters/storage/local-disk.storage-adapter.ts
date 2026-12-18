import fs from 'node:fs/promises';
import path from 'node:path';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import type { PutObjectInput, PutObjectResult, StorageAdapter } from './storage.adapter';

@Injectable()
export class LocalDiskStorageAdapter implements StorageAdapter, OnModuleInit {
  private readonly root: string;

  constructor(config: AppConfigService) {
    this.root = path.resolve(config.localUploadRoot);
  }

  async onModuleInit(): Promise<void> {
    await fs.mkdir(this.root, { recursive: true });
  }

  private resolveSafePath(key: string): string {
    if (!key || key.includes('\0')) {
      throw new Error('Invalid storage key');
    }
    if (path.isAbsolute(key) || key.startsWith('/') || key.startsWith('\\')) {
      throw new Error('Storage key must be relative');
    }
    const normalized = key.replace(/\\/g, '/');
    const segments = normalized.split('/');
    if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
      throw new Error('Storage key contains invalid path segments');
    }
    const resolved = path.resolve(this.root, ...segments);
    if (resolved !== this.root && !resolved.startsWith(`${this.root}${path.sep}`)) {
      throw new Error('Storage key escapes the uploads directory');
    }
    return resolved;
  }

  async putObject(input: PutObjectInput): Promise<PutObjectResult> {
    const target = this.resolveSafePath(input.key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, input.data);
    return { key: input.key, sizeBytes: input.data.byteLength };
  }

  async getObject(key: string): Promise<Buffer> {
    return fs.readFile(this.resolveSafePath(key));
  }

  async exists(key: string): Promise<boolean> {
    try {
      await fs.access(this.resolveSafePath(key));
      return true;
    } catch {
      return false;
    }
  }

  async deleteObject(key: string): Promise<void> {
    await fs.rm(this.resolveSafePath(key), { force: true });
  }
}
