import { describe, expect, it } from 'vitest';
import { AppError } from '../../common/errors/app-error';
import {
  assertUploadKeyBelongsToUser,
  detectFileType,
  MAX_UPLOAD_BYTES,
  validateUpload,
} from './file-validation';

const PDF = Buffer.from('%PDF-1.7\nbody');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]);
const USER_ID = '10000000-0000-4000-8000-000000000021';

function expectValidationError(fn: () => unknown, message: RegExp): void {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('VALIDATION_ERROR');
    expect((error as AppError).message).toMatch(message);
    return;
  }
  throw new Error('Expected validation error');
}

describe('file upload validation', () => {
  it('detects PDF, PNG, JPEG and WEBP magic bytes', () => {
    expect(detectFileType(PDF)).toEqual({ mimeType: 'application/pdf', extension: 'pdf' });
    expect(detectFileType(PNG)).toEqual({ mimeType: 'image/png', extension: 'png' });
    expect(detectFileType(JPEG)).toEqual({ mimeType: 'image/jpeg', extension: 'jpg' });
    expect(detectFileType(WEBP)).toEqual({ mimeType: 'image/webp', extension: 'webp' });
    expect(detectFileType(Buffer.from('not a file'))).toBeNull();
  });

  it('accepts matching declared MIME and magic bytes', () => {
    expect(validateUpload(PDF, 'application/pdf', PDF.length).mimeType).toBe('application/pdf');
    expect(validateUpload(JPEG, 'image/jpg', JPEG.length).mimeType).toBe('image/jpeg');
  });

  it('rejects renamed/fake content and MIME mismatches', () => {
    expectValidationError(
      () => validateUpload(Buffer.from('fake pdf'), 'application/pdf', 8),
      /does not match an allowed file type/,
    );
    expectValidationError(
      () => validateUpload(PDF, 'image/png', PDF.length),
      /does not match the file contents/,
    );
    expectValidationError(
      () => validateUpload(Buffer.from('MZ'), 'application/x-msdownload', 2),
      /Only PDF, JPG, PNG and WEBP/,
    );
  });

  it('rejects empty and oversized uploads', () => {
    expectValidationError(() => validateUpload(Buffer.alloc(0), 'application/pdf', 0), /empty/);
    expectValidationError(
      () => validateUpload(PDF, 'application/pdf', MAX_UPLOAD_BYTES + 1),
      /10 MB upload limit/,
    );
  });

  it('enforces server-generated, owner-scoped storage keys', () => {
    const ownKey = `users/${USER_ID}/20000000-0000-4000-8000-000000000001.pdf`;
    expect(() => assertUploadKeyBelongsToUser(ownKey, USER_ID)).not.toThrow();

    const foreignKey = `users/10000000-0000-4000-8000-000000000022/20000000-0000-4000-8000-000000000001.pdf`;
    try {
      assertUploadKeyBelongsToUser(foreignKey, USER_ID);
      throw new Error('Expected cross-tenant error');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('CROSS_TENANT_FORBIDDEN');
    }

    for (const badKey of [
      `users/${USER_ID}/../other.pdf`,
      `users/${USER_ID}/%2e%2e/other.pdf`,
      `/users/${USER_ID}/20000000-0000-4000-8000-000000000001.pdf`,
      'seed/projects/demo.png',
      `users/${USER_ID}/not-a-uuid.pdf`,
    ]) {
      expectValidationError(() => assertUploadKeyBelongsToUser(badKey, USER_ID), /storage key/i);
    }
  });
});
