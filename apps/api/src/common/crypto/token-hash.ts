import crypto from 'node:crypto';

export function hmacSha256Hex(secret: string, value: string): string {
  return crypto.createHmac('sha256', secret).update(value, 'utf8').digest('hex');
}

export function hashRefreshToken(token: string, refreshSecret: string): string {
  return hmacSha256Hex(refreshSecret, `refresh:${token}`);
}

export function hashOtpCode(input: {
  pepper: string;
  purpose: string;
  phoneE164: string;
  code: string;
}): string {
  return hmacSha256Hex(
    input.pepper,
    `otp:${input.purpose}:${input.phoneE164}:${input.code}`,
  );
}

export function hashBuyerPhone(phoneE164: string, pepper: string): string {
  return hmacSha256Hex(pepper, `phone:${phoneE164}`);
}

export function timingSafeEqualHex(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex, 'hex');
  const b = Buffer.from(bHex, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(48).toString('base64url');
}

export function generateOtpCode(): string {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
}
