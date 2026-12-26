import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  generateOpaqueToken,
  generateOtpCode,
  hashBuyerPhone,
  hashOtpCode,
  hashRefreshToken,
  hmacSha256Hex,
  timingSafeEqualHex,
} from './token-hash';

describe('token hashing helpers', () => {
  it('hashes refresh tokens deterministically with a purpose prefix', () => {
    const secret = 'refresh-secret-at-least-32-characters-long';
    const token = generateOpaqueToken();
    const hash = hashRefreshToken(token, secret);

    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashRefreshToken(token, secret)).toBe(hash);
    expect(hash).toBe(hmacSha256Hex(secret, `refresh:${token}`));
    expect(hashRefreshToken(`${token}x`, secret)).not.toBe(hash);
    expect(hashRefreshToken(token, `${secret}x`)).not.toBe(hash);
  });

  it('binds OTP hashes to purpose, phone and code', () => {
    const input = {
      pepper: 'pepper-value-at-least-32-characters-long',
      purpose: 'SIGNUP',
      phoneE164: '+919900000021',
      code: '123456',
    };
    const hash = hashOtpCode(input);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashOtpCode({ ...input }));
    expect(hashOtpCode({ ...input, code: '123457' })).not.toBe(hash);
    expect(hashOtpCode({ ...input, purpose: 'LOGIN' })).not.toBe(hash);
    expect(hashOtpCode({ ...input, phoneE164: '+919900000022' })).not.toBe(hash);
  });

  it('hashes email OTPs in a separate lowercase namespace and rejects ambiguous input', () => {
    const pepper = 'pepper-value-at-least-32-characters-long';
    const emailHash = hashOtpCode({
      pepper,
      purpose: 'LOGIN',
      email: '  Partner@Example.COM ',
      code: '123456',
    });
    expect(emailHash).toMatch(/^[0-9a-f]{64}$/);
    expect(emailHash).toBe(
      hashOtpCode({
        pepper,
        purpose: 'LOGIN',
        email: 'partner@example.com',
        code: '123456',
      }),
    );
    expect(emailHash).toBe(
      crypto
        .createHmac('sha256', pepper)
        .update('otp:LOGIN:email:partner@example.com:123456')
        .digest('hex'),
    );
    expect(
      hashOtpCode({ pepper, purpose: 'LOGIN', email: 'partner@example.com', code: '123456' }),
    ).not.toBe(
      hashOtpCode({
        pepper,
        purpose: 'LOGIN',
        phoneE164: 'partner@example.com',
        code: '123456',
      }),
    );
    expect(() => hashOtpCode({ pepper, purpose: 'LOGIN', code: '123456' })).toThrow(
      /exactly one/,
    );
    expect(() =>
      hashOtpCode({
        pepper,
        purpose: 'LOGIN',
        phoneE164: '+919876543210',
        email: 'partner@example.com',
        code: '123456',
      }),
    ).toThrow(/exactly one/);
  });

  it('hashes buyer phone numbers with the pepper', () => {
    const hash = hashBuyerPhone('+919810000001', 'pepper-value-at-least-32-characters-long');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(
      crypto
        .createHmac('sha256', 'pepper-value-at-least-32-characters-long')
        .update('phone:+919810000001')
        .digest('hex'),
    );
  });

  it('compares hex strings in constant time and rejects malformed values', () => {
    const hex = hmacSha256Hex('secret', 'value');
    expect(timingSafeEqualHex(hex, hex)).toBe(true);
    expect(timingSafeEqualHex(hex, `${hex.slice(0, -1)}0`)).toBe(false);
    expect(timingSafeEqualHex(hex, hex.slice(0, 10))).toBe(false);
    expect(timingSafeEqualHex('zz-not-hex', 'zz-not-hex')).toBe(false);
  });

  it('generates URL-safe opaque tokens and 6-digit OTP codes', () => {
    const token = generateOpaqueToken();
    expect(token.length).toBeGreaterThanOrEqual(60);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(generateOpaqueToken()).not.toBe(token);

    for (let i = 0; i < 25; i += 1) {
      expect(generateOtpCode()).toMatch(/^[0-9]{6}$/);
    }
  });
});
