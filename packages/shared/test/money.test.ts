import { describe, expect, it } from 'vitest';
import { mulBps, paiseToInrString, parsePaiseString } from '../src/money';

describe('mulBps', () => {
  it('computes the blueprint platform commission on Rs 1 Cr at 350 bps', () => {
    expect(mulBps(1_000_000_000n, 350)).toBe(35_000_000n);
  });

  it('computes standard, gold, and platinum platform shares exactly', () => {
    const gross = mulBps(1_000_000_000n, 350);
    expect(mulBps(gross, 1000)).toBe(3_500_000n);
    expect(mulBps(gross, 750)).toBe(2_625_000n);
    expect(mulBps(gross, 500)).toBe(1_750_000n);
    expect(gross - mulBps(gross, 1000)).toBe(31_500_000n);
    expect(gross - mulBps(gross, 750)).toBe(32_375_000n);
    expect(gross - mulBps(gross, 500)).toBe(33_250_000n);
  });

  it('rounds half up without floating point', () => {
    expect(mulBps(100n, 50)).toBe(1n);
    expect(mulBps(99n, 50)).toBe(0n);
    expect(mulBps(1n, 5000)).toBe(1n);
    expect(mulBps(1n, 4999)).toBe(0n);
  });

  it('rejects invalid inputs', () => {
    expect(() => mulBps(-1n, 100)).toThrow(RangeError);
    expect(() => mulBps(100n, 10.5)).toThrow(RangeError);
    expect(() => mulBps(100n, 10_001)).toThrow(RangeError);
  });

  it('formats paise without floats', () => {
    expect(paiseToInrString(1_000_000_000n)).toBe('10000000.00');
    expect(paiseToInrString(12345n)).toBe('123.45');
    expect(paiseToInrString(-105n)).toBe('-1.05');
  });
});

describe('parsePaiseString', () => {
  it('parses signed integer paise strings into bigint', () => {
    expect(parsePaiseString('1000000000')).toBe(1000000000n);
    expect(parsePaiseString('-3150000')).toBe(-3150000n);
  });

  it('rejects floats and non-integer strings', () => {
    expect(() => parsePaiseString('100.50')).toThrow(RangeError);
    expect(() => parsePaiseString('1e6')).toThrow(RangeError);
    expect(() => parsePaiseString('abc')).toThrow(RangeError);
  });
});
