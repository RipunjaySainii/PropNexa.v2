import { describe, expect, it } from 'vitest';
import { TotpService } from './totp.service';

describe('TotpService', () => {
  const service = new TotpService();

  it('generates a base32 secret and an otpauth provisioning URI', () => {
    const secret = service.generateSecret();
    expect(secret).toMatch(/^[A-Z2-7]+$/);
    expect(secret.length).toBe(32);

    const uri = service.buildUri('super.admin@seeded.propnexa.local', secret);
    expect(uri.startsWith('otpauth://totp/')).toBe(true);
    expect(uri).toContain('DealKarta');
    expect(uri).toContain(`secret=${secret}`);
  });

  it('verifies a freshly generated TOTP code and rejects others', async () => {
    const secret = service.generateSecret();
    const code = await service.generateCode(secret);
    expect(code).toMatch(/^[0-9]{6}$/);
    await expect(service.verifyCode(secret, code)).resolves.toBe(true);

    const wrongCode = code === '000000' ? '111111' : '000000';
    await expect(service.verifyCode(secret, wrongCode)).resolves.toBe(false);
    await expect(service.verifyCode(secret, 'not-a-code')).resolves.toBe(false);
  });
});
