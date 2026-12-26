const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

export interface DateOnlyParts {
  year: number;
  month: number;
  day: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function utcDate(year: number, monthIndex: number, day: number): Date {
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, monthIndex, day);
  return date;
}

function formatUtcDate(date: Date): string {
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${pad2(
    date.getUTCMonth() + 1,
  )}-${pad2(date.getUTCDate())}`;
}

export function parseDateOnly(value: string): DateOnlyParts | null {
  const match = DATE_ONLY.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = utcDate(year, month - 1, day);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function isValidDateOnly(value: string): boolean {
  return parseDateOnly(value) !== null;
}

export function dateOnlyToUtcStart(value: string): Date {
  const parts = parseDateOnly(value);
  if (!parts) throw new Error(`Invalid calendar date "${value}". Use YYYY-MM-DD.`);
  return utcDate(parts.year, parts.month - 1, parts.day);
}

export function dateOnlyToUtcNextDay(value: string): Date {
  const start = dateOnlyToUtcStart(value);
  return new Date(start.getTime() + DAY_MS);
}

/** UTC calendar date (YYYY-MM-DD) for the provided instant. */
export function utcDateOnly(now: Date = new Date()): string {
  return formatUtcDate(
    utcDate(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

export interface CalendarQuarterRange {
  from: string;
  to: string;
}

/** Calendar quarter (UTC calendar months) containing the supplied YYYY-MM-DD date. */
export function quarterRangeForDate(dateOnly: string): CalendarQuarterRange {
  const parts = parseDateOnly(dateOnly);
  if (!parts) throw new Error(`Invalid calendar date "${dateOnly}". Use YYYY-MM-DD.`);
  const quarterStartMonthIndex = Math.floor((parts.month - 1) / 3) * 3;
  const fromDate = utcDate(parts.year, quarterStartMonthIndex, 1);
  const toDate = utcDate(parts.year, quarterStartMonthIndex + 3, 0);
  return { from: formatUtcDate(fromDate), to: formatUtcDate(toDate) };
}

export function currentQuarterRange(now: Date = new Date()): CalendarQuarterRange {
  return quarterRangeForDate(utcDateOnly(now));
}

export interface ExportDateRangeInput {
  from?: string;
  to?: string;
  now?: Date;
}

export interface ResolvedExportRange extends CalendarQuarterRange {
  fromTimestamp: Date;
  toExclusiveTimestamp: Date;
}

/**
 * Resolves an inclusive YYYY-MM-DD export range.
 * Both omitted -> current calendar quarter; one omitted -> quarter boundary for the other.
 */
export function resolveExportDateRange(input: ExportDateRangeInput = {}): ResolvedExportRange {
  const now = input.now ?? new Date();
  let from = input.from?.trim() || undefined;
  let to = input.to?.trim() || undefined;

  if (from !== undefined && !isValidDateOnly(from)) {
    throw new Error('Invalid "from" date. Use YYYY-MM-DD.');
  }
  if (to !== undefined && !isValidDateOnly(to)) {
    throw new Error('Invalid "to" date. Use YYYY-MM-DD.');
  }

  if (!from && !to) {
    const quarter = currentQuarterRange(now);
    from = quarter.from;
    to = quarter.to;
  } else if (from && !to) {
    to = quarterRangeForDate(from).to;
  } else if (!from && to) {
    from = quarterRangeForDate(to).from;
  }

  if (from! > to!) {
    throw new Error('"from" must be on or before "to".');
  }

  return {
    from: from!,
    to: to!,
    fromTimestamp: dateOnlyToUtcStart(from!),
    toExclusiveTimestamp: dateOnlyToUtcNextDay(to!),
  };
}
