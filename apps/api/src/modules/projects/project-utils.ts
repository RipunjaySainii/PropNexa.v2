import crypto from 'node:crypto';

export function slugifyTitle(title: string): string {
  const base = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 160);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'project'}-${suffix}`.slice(0, 180);
}

export function toIsoStringOrNull(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  return value;
}

export function padTwo(value: number | string): string {
  return String(value).padStart(2, '0');
}
