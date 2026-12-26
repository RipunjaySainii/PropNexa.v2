import { describe, expect, it } from 'vitest';
import {
  currentQuarterRange,
  isValidDateOnly,
  quarterRangeForDate,
  resolveExportDateRange,
} from '../src/export-range';
import { csvExportQuerySchema } from '../src/schemas/milestone5';

describe('export date ranges', () => {
  it('defaults to the current calendar quarter in UTC', () => {
    expect(currentQuarterRange(new Date('2026-01-15T00:00:00Z'))).toEqual({
      from: '2026-01-01',
      to: '2026-03-31',
    });
    expect(currentQuarterRange(new Date('2026-05-02T12:00:00Z'))).toEqual({
      from: '2026-04-01',
      to: '2026-06-30',
    });
    expect(currentQuarterRange(new Date('2026-09-30T23:59:59Z'))).toEqual({
      from: '2026-07-01',
      to: '2026-09-30',
    });
    expect(currentQuarterRange(new Date('2026-12-24T00:00:00Z'))).toEqual({
      from: '2026-10-01',
      to: '2026-12-31',
    });
  });

  it('resolves explicit, single-ended and omitted ranges', () => {
    const now = new Date('2026-12-24T10:00:00Z');
    const defaults = resolveExportDateRange({ now });
    expect(defaults.from).toBe('2026-10-01');
    expect(defaults.to).toBe('2026-12-31');
    expect(defaults.fromTimestamp.toISOString()).toBe('2026-10-01T00:00:00.000Z');
    expect(defaults.toExclusiveTimestamp.toISOString()).toBe('2027-01-01T00:00:00.000Z');

    const explicit = resolveExportDateRange({ from: '2026-02-01', to: '2026-02-28', now });
    expect(explicit).toMatchObject({ from: '2026-02-01', to: '2026-02-28' });
    expect(explicit.toExclusiveTimestamp.toISOString()).toBe('2026-03-01T00:00:00.000Z');

    expect(resolveExportDateRange({ from: '2026-08-05', now })).toMatchObject({
      from: '2026-08-05',
      to: '2026-09-30',
    });
    expect(resolveExportDateRange({ to: '2026-02-12', now })).toMatchObject({
      from: '2026-01-01',
      to: '2026-02-12',
    });
  });

  it('rejects invalid dates, leap-day mistakes and inverted ranges', () => {
    expect(isValidDateOnly('2026-02-28')).toBe(true);
    expect(isValidDateOnly('2024-02-29')).toBe(true);
    expect(isValidDateOnly('2026-02-29')).toBe(false);
    expect(isValidDateOnly('2026-13-01')).toBe(false);
    expect(isValidDateOnly('24-12-2026')).toBe(false);
    expect(() => resolveExportDateRange({ from: '2026-12-31', to: '2026-01-01' })).toThrow(
      /on or before/,
    );
    expect(() => quarterRangeForDate('2026-04-31')).toThrow(/Invalid calendar date/);
  });

  it('validates query strings and normalizes empty values', () => {
    expect(csvExportQuerySchema.parse({ from: '', to: '' })).toEqual({});
    expect(csvExportQuerySchema.parse({ from: '2026-10-01', to: '2026-12-31' })).toEqual({
      from: '2026-10-01',
      to: '2026-12-31',
    });
    expect(() => csvExportQuerySchema.parse({ from: '2026-12-31', to: '2026-01-01' })).toThrow();
    expect(() => csvExportQuerySchema.parse({ from: '2026-02-30' })).toThrow();
  });
});
