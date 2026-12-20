import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppConfigService } from '../../config/app-config.service';
import { LocalDiskStorageAdapter } from './local-disk.storage-adapter';
import { assertSafeStorageKey } from './storage-key';

describe('storage key validation', () => {
  it.each([
    ['empty key', ''],
    ['parent traversal', '../secret.txt'],
    ['nested traversal', 'users/a/../../secret.txt'],
    ['absolute unix path', '/etc/passwd'],
    ['windows drive path', 'C:/Windows/win.ini'],
    ['unc path', '//server/share/file.txt'],
    ['backslash', 'users\\a\\file.pdf'],
    ['double slash', 'users//a/file.pdf'],
    ['dot segment', 'users/./a/file.pdf'],
    ['trailing slash', 'users/a/'],
    ['encoded traversal', 'users/%2e%2e/secret.txt'],
    ['encoded slash', 'users%2fa/file.pdf'],
    ['null byte', 'users/a\0.pdf'],
    ['ads colon', 'users/a.pdf:stream'],
    ['query string', 'users/a.pdf?x=1'],
  ])('rejects %s', (_label, key) => {
    expect(() => assertSafeStorageKey(key)).toThrow();
  });

  it('accepts server-generated keys and seed-style keys', () => {
    expect(assertSafeStorageKey('users/10000000-0000-4000-8000-000000000021/abc.pdf')).toBe(
      'users/10000000-0000-4000-8000-000000000021/abc.pdf',
    );
    expect(assertSafeStorageKey('seed/projects/demo.png')).toBe('seed/projects/demo.png');
  });
});

describe('LocalDiskStorageAdapter', () => {
  let root: string;
  let outside: string;
  let adapter: LocalDiskStorageAdapter;

  beforeEach(async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'propnexa-storage-'));
    root = path.join(base, 'uploads');
    outside = path.join(base, 'outside');
    await fs.mkdir(root, { recursive: true });
    await fs.mkdir(outside, { recursive: true });
    adapter = new LocalDiskStorageAdapter({ localUploadRoot: root } as AppConfigService);
    await adapter.onModuleInit();
  });

  afterEach(async () => {
    await fs.rm(path.dirname(root), { recursive: true, force: true });
  });

  it('round-trips put/get/exists/delete inside the upload root', async () => {
    const data = Buffer.from('%PDF-1.7 test');
    const result = await adapter.putObject({
      key: 'users/user-1/doc.pdf',
      data,
      contentType: 'application/pdf',
    });
    expect(result).toEqual({ key: 'users/user-1/doc.pdf', sizeBytes: data.length });
    expect(await adapter.exists('users/user-1/doc.pdf')).toBe(true);
    expect(await adapter.getObject('users/user-1/doc.pdf')).toEqual(data);

    await adapter.deleteObject('users/user-1/doc.pdf');
    expect(await adapter.exists('users/user-1/doc.pdf')).toBe(false);
    await expect(adapter.getObject('users/user-1/doc.pdf')).rejects.toThrow();
  });

  it('rejects traversal keys on every operation', async () => {
    for (const key of ['../outside.txt', 'users/../../outside.txt', '/etc/passwd', 'a\\b']) {
      await expect(
        adapter.putObject({ key, data: Buffer.from('x'), contentType: 'text/plain' }),
      ).rejects.toThrow();
      await expect(adapter.getObject(key)).rejects.toThrow();
      await expect(adapter.exists(key)).rejects.toThrow();
      await expect(adapter.deleteObject(key)).rejects.toThrow();
    }
  });

  it('blocks reads and writes through a symlinked directory that escapes the upload root', async () => {
    await fs.writeFile(path.join(outside, 'secret.txt'), 'top-secret');
    const linkPath = path.join(root, 'linked');
    try {
      await fs.symlink(outside, linkPath, 'junction');
    } catch {
      // Symlink creation can be restricted on some Windows setups; nothing to assert then.
      return;
    }

    await expect(adapter.getObject('linked/secret.txt')).rejects.toThrow(/outside the uploads directory/);
    await expect(adapter.exists('linked/secret.txt')).rejects.toThrow(/outside the uploads directory/);
    await expect(
      adapter.putObject({
        key: 'linked/created.txt',
        data: Buffer.from('escape'),
        contentType: 'text/plain',
      }),
    ).rejects.toThrow(/outside the uploads directory/);
    await expect(fs.readFile(path.join(outside, 'secret.txt'), 'utf8')).resolves.toBe('top-secret');
  });
});
