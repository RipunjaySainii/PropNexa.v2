export function normalizeEmail(input: string): string {
  return input.trim().toLowerCase();
}

/**
 * Returns a privacy-preserving display form such as `a***@example.com`.
 * Never returns the full mailbox local part.
 */
export function maskEmailAddress(input: string): string {
  const normalized = normalizeEmail(input);
  const atIndex = normalized.lastIndexOf('@');
  if (atIndex <= 0 || atIndex === normalized.length - 1) {
    return '***';
  }
  const local = normalized.slice(0, atIndex);
  const domain = normalized.slice(atIndex + 1);
  return `${local.slice(0, 1)}***@${domain}`;
}
