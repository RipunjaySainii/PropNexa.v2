import { AppError } from '../../common/errors/app-error';
import { assertSafeStorageKey } from '../../adapters/storage/storage-key';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export interface DetectedFileType {
  mimeType: string;
  extension: 'pdf' | 'jpg' | 'png' | 'webp';
}

const ALLOWED_DECLARED_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export function isAllowedDocumentMimeType(mimeType: string): boolean {
  return ALLOWED_DECLARED_MIMES.has(mimeType.trim().toLowerCase());
}

export function detectFileType(buffer: Buffer): DetectedFileType | null {
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { mimeType: 'application/pdf', extension: 'pdf' };
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: 'image/png', extension: 'png' };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', extension: 'webp' };
  }
  return null;
}

export function validateUpload(
  buffer: Buffer,
  declaredMimeType: string,
  sizeBytes: number,
): DetectedFileType {
  if (sizeBytes > MAX_UPLOAD_BYTES || buffer.length > MAX_UPLOAD_BYTES) {
    throw new AppError('VALIDATION_ERROR', 'File exceeds the 10 MB upload limit.');
  }
  if (sizeBytes <= 0 || buffer.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Uploaded file is empty.');
  }
  const normalizedDeclared = declaredMimeType.trim().toLowerCase();
  if (!ALLOWED_DECLARED_MIMES.has(normalizedDeclared)) {
    throw new AppError('VALIDATION_ERROR', 'Only PDF, JPG, PNG and WEBP files are allowed.');
  }
  const detected = detectFileType(buffer);
  if (!detected) {
    throw new AppError('VALIDATION_ERROR', 'Uploaded file content does not match an allowed file type.');
  }
  const declaredMatches =
    normalizedDeclared === detected.mimeType ||
    (detected.mimeType === 'image/jpeg' && normalizedDeclared === 'image/jpg');
  if (!declaredMatches) {
    throw new AppError('VALIDATION_ERROR', 'Declared MIME type does not match the file contents.');
  }
  return detected;
}

const SERVER_UPLOAD_KEY_PATTERN =
  /^users\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(pdf|jpg|png|webp)$/;

export function assertUploadKeyBelongsToUser(storageKey: string, userId: string): void {
  try {
    assertSafeStorageKey(storageKey);
  } catch {
    throw new AppError('VALIDATION_ERROR', 'Invalid storage key.');
  }
  if (storageKey.startsWith('users/') && !storageKey.startsWith(`users/${userId}/`)) {
    throw new AppError('CROSS_TENANT_FORBIDDEN', 'Storage key belongs to another account.');
  }
  const match = SERVER_UPLOAD_KEY_PATTERN.exec(storageKey);
  if (!match || match[1] !== userId) {
    throw new AppError(
      'VALIDATION_ERROR',
      'Storage key must reference a server-generated upload for this account.',
    );
  }
}
