import { describe, expect, it } from 'vitest';
import {
  isValidE164,
  maskPhoneE164,
  normalizePhoneToE164,
  PhoneValidationError,
} from '../src/phone';

describe('normalizePhoneToE164', () => {
  it('normalizes ten-digit Indian mobile numbers', () => {
    expect(normalizePhoneToE164('9876543210')).toBe('+919876543210');
    expect(normalizePhoneToE164('98765 43210')).toBe('+919876543210');
    expect(normalizePhoneToE164('98765-43210')).toBe('+919876543210');
  });

  it('keeps strict E.164 numbers', () => {
    expect(normalizePhoneToE164('+919876543210')).toBe('+919876543210');
    expect(normalizePhoneToE164(' +44 7700 900123 ')).toBe('+447700900123');
  });

  it('rejects malformed numbers', () => {
    expect(() => normalizePhoneToE164('')).toThrow(PhoneValidationError);
    expect(() => normalizePhoneToE164('12345')).toThrow(PhoneValidationError);
    expect(() => normalizePhoneToE164('5876543210')).toThrow(PhoneValidationError);
    expect(() => normalizePhoneToE164('+0123456789')).toThrow(PhoneValidationError);
    expect(() => normalizePhoneToE164('98765_43210')).toThrow(PhoneValidationError);
  });

  it('validates and masks E.164 values', () => {
    expect(isValidE164('+919876543210')).toBe(true);
    expect(isValidE164('9876543210')).toBe(false);
    expect(maskPhoneE164('+919876543210')).toBe('+91******10');
  });
});
