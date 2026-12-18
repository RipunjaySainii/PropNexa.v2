import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptField, encryptField } from './aes-gcm';

const KEY = Buffer.alloc(32, 7).toString('base64');

describe('aes-gcm field encryption', () => {
  it('encrypts and decrypts a value with a random IV per call', () => {
    const plaintext = 'JBSWY3DPEHPK3PXP';
    const first = encryptField(plaintext, KEY);
    const second = encryptField(plaintext, KEY);

    expect(first).not.toBe(second);
    expect(first.startsWith('v1:')).toBe(true);
    expect(decryptField(first, KEY)).toBe(plaintext);
    expect(decryptField(second, KEY)).toBe(plaintext);
  });

  it('rejects tampered ciphertext or auth tag', () => {
    const payload = encryptField('secret-value', KEY);
    const parts = payload.split(':');
    const cipherBytes = Buffer.from(parts[3], 'base64');
    cipherBytes[0] ^= 0xff;
    const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:${cipherBytes.toString('base64')}`;
    expect(() => decryptField(tampered, KEY)).toThrow();
  });

  it('rejects decryption with the wrong key', () => {
    const payload = encryptField('secret-value', KEY);
    const otherKey = crypto.randomBytes(32).toString('base64');
    expect(() => decryptField(payload, otherKey)).toThrow();
  });

  it('validates the key length and payload format', () => {
    expect(() => encryptField('x', Buffer.alloc(16).toString('base64'))).toThrow(
      /32 bytes/,
    );
    expect(() => decryptField('not-a-valid-payload', KEY)).toThrow(/format/);
  });
});
