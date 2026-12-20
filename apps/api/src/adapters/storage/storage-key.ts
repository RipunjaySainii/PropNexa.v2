const MAX_STORAGE_KEY_LENGTH = 512;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const ENCODED_TRAVERSAL = /%2e|%2f|%5c|%00/i;

/**
 * Validates a storage object key against path-traversal and ambiguous path
 * forms. Every StorageAdapter must call this before touching its backend.
 */
export function assertSafeStorageKey(key: string): string {
  if (typeof key !== 'string' || key.length === 0 || key.length > MAX_STORAGE_KEY_LENGTH) {
    throw new Error('Invalid storage key');
  }
  if (CONTROL_CHARS.test(key)) {
    throw new Error('Invalid storage key');
  }
  if (key.includes('\\')) {
    throw new Error('Storage key must use forward slashes');
  }
  if (key.startsWith('/') || key.endsWith('/')) {
    throw new Error('Storage key must be a relative object key');
  }
  if (/^[A-Za-z]:/.test(key) || key.startsWith('//')) {
    throw new Error('Storage key must not be an absolute or UNC path');
  }
  if (key.includes(':') || key.includes('?') || key.includes('#')) {
    throw new Error('Storage key contains forbidden characters');
  }
  if (ENCODED_TRAVERSAL.test(key)) {
    throw new Error('Storage key contains encoded traversal characters');
  }
  const segments = key.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new Error('Storage key contains invalid path segments');
  }
  if (segments.some((segment) => !SAFE_SEGMENT.test(segment))) {
    throw new Error('Storage key contains unsupported characters');
  }
  return key;
}
