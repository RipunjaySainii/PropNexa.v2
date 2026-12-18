export const E164_REGEX = /^\+[1-9][0-9]{7,14}$/;

export class PhoneValidationError extends Error {
  constructor(message = 'Invalid phone number') {
    super(message);
    this.name = 'PhoneValidationError';
  }
}

/**
 * Normalizes common Indian and E.164 phone input to strict E.164.
 * - strips spaces and hyphens
 * - ten-digit Indian mobile numbers (6-9XXXXXXXXX) become +91XXXXXXXXXX
 * - all other input must already be strict E.164
 */
export function normalizePhoneToE164(input: string): string {
  if (typeof input !== 'string') {
    throw new PhoneValidationError('Phone number must be a string');
  }

  const compact = input.trim().replace(/[ -]/g, '');
  if (compact.length === 0) {
    throw new PhoneValidationError('Phone number is required');
  }

  if (E164_REGEX.test(compact)) {
    return compact;
  }

  if (/^[6-9][0-9]{9}$/.test(compact)) {
    return `+91${compact}`;
  }

  throw new PhoneValidationError('Phone number must be a valid E.164 number');
}

export function isValidE164(input: string): boolean {
  return E164_REGEX.test(input);
}

export function maskPhoneE164(phoneE164: string): string {
  if (!E164_REGEX.test(phoneE164)) {
    return '******';
  }
  return `${phoneE164.slice(0, 3)}******${phoneE164.slice(-2)}`;
}
