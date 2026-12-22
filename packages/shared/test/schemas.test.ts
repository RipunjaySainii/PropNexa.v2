import { describe, expect, it } from 'vitest';
import { ERROR_CODES, ERROR_HTTP_STATUS } from '../src/error-codes';
import {
  loginSchema,
  mfaVerifySchema,
  registerPartnerSchema,
  sendOtpSchema,
  verifyOtpSchema,
} from '../src/schemas/auth';
import {
  manualLedgerEntrySchema,
  paymentProofSubmitSchema,
} from '../src/schemas/milestone4';

const cityId = '11111111-1111-4111-8111-111111111111';

describe('strict auth schemas', () => {
  it('accepts and normalizes a valid partner registration', () => {
    const parsed = registerPartnerSchema.parse({
      fullName: '  Asha Rao  ',
      phone: '98765 43210',
      email: 'asha@example.com',
      password: 'correct-horse-battery',
      partnerKind: 'FREELANCER',
      primaryCityId: cityId,
    });
    expect(parsed.phone).toBe('+919876543210');
    expect(parsed.fullName).toBe('Asha Rao');
  });

  it('rejects unknown keys on every request schema', () => {
    expect(() =>
      registerPartnerSchema.parse({
        fullName: 'Asha Rao',
        phone: '9876543210',
        password: 'correct-horse-battery',
        partnerKind: 'FREELANCER',
        primaryCityId: cityId,
        role: 'SUPER_ADMIN',
      }),
    ).toThrow();

    expect(() =>
      sendOtpSchema.parse({ phone: '9876543210', purpose: 'LOGIN', extra: true }),
    ).toThrow();
    expect(() =>
      verifyOtpSchema.parse({ phone: '9876543210', purpose: 'LOGIN', code: '123456', extra: true }),
    ).toThrow();
    expect(() =>
      loginSchema.parse({ identifier: 'asha@example.com', password: 'password123', extra: true }),
    ).toThrow();
    expect(() =>
      mfaVerifySchema.parse({ tempMfaToken: 'x'.repeat(30), code: '123456', extra: true }),
    ).toThrow();
  });

  it('rejects buyer-consent purpose on auth OTP endpoints', () => {
    expect(() => sendOtpSchema.parse({ phone: '9876543210', purpose: 'BUYER_CONSENT' })).toThrow();
  });

  it('rejects non-6-digit OTP codes', () => {
    expect(() =>
      verifyOtpSchema.parse({ phone: '9876543210', purpose: 'SIGNUP', code: '12345' }),
    ).toThrow();
    expect(() =>
      mfaVerifySchema.parse({ tempMfaToken: 'x'.repeat(30), code: 'abcdef' }),
    ).toThrow();
  });

  it('rejects raw storage keys on payment proof submission and requires payout evidence on PAID_TO_PARTNER entries', () => {
    const proof = {
      amountPaise: '35000000',
      paymentDate: '2026-12-20',
      paymentMode: 'NEFT',
      utrReference: 'UTR123',
      invoiceReference: 'INV123',
      idempotencyKey: 'proof:1',
    };
    expect(paymentProofSubmitSchema.parse(proof)).toMatchObject(proof);
    expect(() =>
      paymentProofSubmitSchema.parse({
        ...proof,
        evidenceStorageKey: 'users/00000000-0000-4000-8000-000000000001/file.pdf',
      }),
    ).toThrow();

    const payout = {
      bookingId: '11111111-1111-4111-8111-111111111111',
      entryType: 'PAID_TO_PARTNER',
      amountPaise: '-29925000',
      reason: 'Manual payout',
      idempotencyKey: 'ledger:1',
      invoiceReference: 'INV123',
      paymentUtrReference: 'UTR123',
    };
    expect(() => manualLedgerEntrySchema.parse(payout)).toThrow();
    expect(
      manualLedgerEntrySchema.parse({
        ...payout,
        paymentEvidenceStorageKey: 'users/00000000-0000-4000-8000-000000000001/file.pdf',
      }),
    ).toMatchObject({ entryType: 'PAID_TO_PARTNER' });
  });

  it('exposes canonical error codes with HTTP statuses', () => {
    expect(ERROR_CODES.DUPLICATE_ACTIVE_LEAD).toBe('DUPLICATE_ACTIVE_LEAD');
    expect(ERROR_HTTP_STATUS.MFA_REQUIRED).toBe(401);
    expect(ERROR_HTTP_STATUS.RATE_LIMITED).toBe(429);
  });
});
