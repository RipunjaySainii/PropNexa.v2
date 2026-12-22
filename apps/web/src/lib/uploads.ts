import { apiRequest } from './api-client';
import type { UploadedFileResponse } from './milestone4-types';

export const MAX_EVIDENCE_UPLOAD_BYTES = 10 * 1024 * 1024;
export const EVIDENCE_FILE_ACCEPT =
  '.pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp';

const ALLOWED_EVIDENCE_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

/**
 * Client-side mirror of the API upload limits. The API still performs the
 * authoritative MIME, magic-byte and size validation server-side.
 */
export function validateEvidenceFile(file: File): string | null {
  if (file.size <= 0) return 'The selected file is empty.';
  if (file.size > MAX_EVIDENCE_UPLOAD_BYTES) {
    return 'The selected file exceeds the 10 MB upload limit.';
  }
  const declared = file.type.trim().toLowerCase();
  if (declared && !ALLOWED_EVIDENCE_MIME_TYPES.has(declared)) {
    return 'Only PDF, JPG, PNG and WEBP files are allowed.';
  }
  return null;
}

export async function uploadEvidenceFile(file: File): Promise<UploadedFileResponse> {
  const formData = new FormData();
  formData.append('file', file);
  return apiRequest<UploadedFileResponse>('/files/upload', {
    method: 'POST',
    body: formData,
  });
}
