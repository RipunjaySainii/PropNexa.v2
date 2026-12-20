import fs from 'node:fs/promises';
import path from 'node:path';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { assertSafeStorageKey } from './storage-key';
import type { PutObjectInput, PutObjectResult, StorageAdapter } from './storage.adapter';

function isWithin(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

@Injectable()
export class LocalDiskStorageAdapter implements StorageAdapter, OnModuleInit {
  private readonly root: string;
  private realRoot: string | null = null;

  constructor(config: AppConfigService) {
    this.root = path.resolve(config.localUploadRoot);
  }

  async onModuleInit(): Promise<void> {
    await fs.mkdir(this.root, { recursive: true });
    this.realRoot = await fs.realpath(this.root);
  }

  private resolveSafePath(key: string): string {
    const safeKey = assertSafeStorageKey(key);
    const segments = safeKey.split('/');
    const resolved = path.resolve(this.root, ...segments);
    if (!isWithin(this.root, resolved)) {
      throw new Error('Storage key escapes the uploads directory');
    }
    return resolved;
  }

  private async getRealRoot(): Promise<string> {
    if (!this.realRoot) {
      await fs.mkdir(this.root, { recursive: true });
      this.realRoot = await fs.realpath(this.root);
    }
    return this.realRoot;
  }

  private async assertRealPathWithinRoot(candidate: string): Promise<void> {
    const realRoot = await this.getRealRoot();
    const realCandidate = await fs.realpath(candidate);
    if (!isWithin(realRoot, realCandidate)) {
      throw new Error('Storage key resolves outside the uploads directory');
    }
  }

  private async assertSafeParent(target: string): Promise<void> {
    const parent = path.dirname(target);
    const realRoot = await this.getRealRoot();
    const realParent = await fs.realpath(parent);
    if (realParent !== realRoot && !isWithin(realRoot, realParent)) {
      throw new Error('Storage key resolves outside the uploads directory');
    }
  }

  private async assertNoEscapingSymlink(target: string): Promise<void> {
    let stats: Awaited<ReturnType<typeof fs.lstat>> | null = null;
    try {
      stats = await fs.lstat(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    if (stats.isSymbolicLink()) {
      await this.assertRealPathWithinRoot(target);
    }
  }

  async putObject(input: PutObjectInput): Promise<PutObjectResult> {
    const target = this.resolveSafePath(input.key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await this.assertSafeParent(target);
    await this.assertNoEscapingSymlink(target);
    await fs.writeFile(target, input.data);
    return { key: input.key, sizeBytes: input.data.byteLength };
  }

  async getObject(key: string): Promise<Buffer> {
    const target = this.resolveSafePath(key);
    await this.assertRealPathWithinRoot(target);
    return fs.readFile(target);
  }

  async exists(key: string): Promise<boolean> {
    const target = this.resolveSafePath(key);
    try {
      await this.assertRealPathWithinRoot(target);
      return true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') return false;
      if (error instanceof Error && error.message.includes('outside the uploads directory')) {
        throw error;
      }
      return false;
    }
  }

  async deleteObject(key: string): Promise<void> {
    const target = this.resolveSafePath(key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await this.assertSafeParent(target);
    await this.assertNoEscapingSymlink(target);
    await fs.rm(target, { force: true });
  }
}
