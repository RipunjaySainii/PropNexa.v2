import { BRAND } from './brand.js';

export type CsvValue = string | number | bigint | boolean | null | undefined;

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/**
 * Serializes a single CSV cell safely:
 * - neutralizes spreadsheet formula injection by prefixing a leading single quote
 * - RFC 4180 quotes cells containing quotes, commas, CR or LF
 */
export function escapeCsvCell(value: CsvValue): string {
  let text: string;
  if (value === null || value === undefined) {
    text = '';
  } else if (typeof value === 'bigint') {
    text = value.toString();
  } else {
    text = String(value);
  }

  if (FORMULA_PREFIX.test(text)) {
    text = `'${text}`;
  }

  if (/[",\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

/** Serializes headers and rows using RFC 4180 quoting and CRLF line endings. */
export function serializeCsv(
  headers: readonly CsvValue[],
  rows: ReadonlyArray<readonly CsvValue[]>,
): string {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** Keeps filenames to a single safe header token with a .csv extension. */
export function sanitizeCsvFilename(
  candidate: string,
  fallback = `${BRAND.slug}-export.csv`,
): string {
  const leaf = candidate.split(/[\\/]/).pop() ?? '';
  let safe = leaf
    .replace(/[\r\n"]+/g, '-')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.-]+/, '')
    .replace(/[.-]+$/, '');
  if (!safe.toLowerCase().endsWith('.csv')) {
    safe = `${safe}.csv`;
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.csv$/.test(safe)) {
    return fallback;
  }
  if (safe.length > 120) {
    safe = `${safe.slice(0, -4).slice(0, 115)}.csv`;
  }
  return safe;
}

/** Builds a safe Content-Disposition attachment header value. */
export function contentDispositionAttachment(
  filename: string,
  fallback = `${BRAND.slug}-export.csv`,
): string {
  return `attachment; filename="${sanitizeCsvFilename(filename, fallback)}"`;
}

export function csvRangeFilename(prefix: string, from: string, to: string): string {
  return sanitizeCsvFilename(`${prefix}-${from}-to-${to}.csv`);
}
