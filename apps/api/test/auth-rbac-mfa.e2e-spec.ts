import crypto from 'node:crypto';
import argon2 from 'argon2';
import { JwtService } from '@nestjs/jwt';
import { Pool } from 'pg';
import { generate } from 'otplib';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_PASSWORD, SEEDED } from '../src/db/seed-fixtures';
import {
  createTestApp,
  extractRefreshCookie,
  refreshTokenFromSetCookie,
  type TestHarness,
} from './app-harness';

function expectErrorEnvelope(
  res: request.Response,
  status: number,
  code: string,
): void {
  expect(res.status).toBe(status);
  expect(res.headers['content-type']).toMatch(/application\/json/);
  expect(Object.keys(res.body)).toEqual(['error']);
  const error = res.body.error as {
    code: string;
    message: string;
    details: Record<string, unknown>;
    requestId: string;
  };
  expect(Object.keys(error).sort()).toEqual(['code', 'details', 'message', 'requestId']);
  expect(error.code).toBe(code);
  expect(typeof error.message).toBe('string');
  expect(error.message.length).toBeGreaterThan(0);
  expect(error.details).toBeTypeOf('object');
  expect(error.requestId).toMatch(/^req_[0-9a-f-]{36}$/);
  expect(res.headers['x-request-id']).toBe(error.requestId);
}

describe('PropNexa API — auth, RBAC, MFA and refresh sessions (e2e)', () => {
  let harness: TestHarness;
  let server: ReturnType<TestHarness['app']['getHttpServer']>;
  let pool: Pool;
  const jwt = new JwtService();

  beforeAll(async () => {
    harness = await createTestApp();
    server = harness.app.getHttpServer();
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
  });

  afterAll(async () => {
    if (pool) await pool.end();
    if (harness) await harness.close();
  });

  it('serves public reference data without auth and protects admin/me routes', async () => {
    const reference = await request(server).get('/api/v1/public/reference');
    expect(reference.status).toBe(200);
    expect(Array.isArray(reference.body.languages)).toBe(true);
    expect(reference.body.languages.map((l: { code: string }) => l.code)).toContain('en');
    expect(reference.body.states.map((s: { code: string }) => s.code)).toContain('HR');
    const gurugram = reference.body.regions
      .flatMap((region: { cities: Array<{ slug: string; id: string }> }) => region.cities)
      .find((city: { slug: string }) => city.slug === 'gurugram');
    expect(gurugram?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(reference.body.propertyCategories).toHaveLength(4);

    const unauthAdmin = await request(server).get('/api/v1/admin/ping');
    expectErrorEnvelope(unauthAdmin, 401, 'UNAUTHORIZED');

    const unauthMe = await request(server).get('/api/v1/auth/me');
    expectErrorEnvelope(unauthMe, 401, 'UNAUTHORIZED');
  });

  it('denies admin /admin/ping before TOTP verification and grants it after TOTP', async () => {
    const login = await request(server).post('/api/v1/auth/login').send({
      identifier: SEEDED.superAdmin.email,
      password: SEED_PASSWORD,
    });
    expect(login.status).toBe(200);
    expect(login.body).toMatchObject({
      mfaRequired: true,
      mfaEnrollmentRequired: false,
    });
    expect(typeof login.body.tempMfaToken).toBe('string');
    expect(login.body.accessToken).toBeUndefined();
    expect(login.headers['set-cookie']).toBeUndefined();

    const tempMfaToken = login.body.tempMfaToken as string;

    // Temporary MFA token cannot be used as an access token on admin routes.
    const withTempToken = await request(server)
      .get('/api/v1/admin/ping')
      .set('Authorization', `Bearer ${tempMfaToken}`);
    expectErrorEnvelope(withTempToken, 401, 'MFA_REQUIRED');

    // Even an access-token-shaped JWT with mfa_verified: false is rejected.
    const forgedPreMfaAccess = await jwt.signAsync(
      {
        sub: SEEDED.superAdmin.id,
        role: 'SUPER_ADMIN',
        mfa_verified: false,
        sid: crypto.randomUUID(),
        typ: 'access',
      },
      { secret: process.env.JWT_ACCESS_SECRET, expiresIn: 300 },
    );
    const withForgedAccess = await request(server)
      .get('/api/v1/admin/ping')
      .set('Authorization', `Bearer ${forgedPreMfaAccess}`);
    expectErrorEnvelope(withForgedAccess, 401, 'MFA_REQUIRED');

    // Wrong TOTP code is rejected.
    const validCode = await generate({ secret: SEEDED.superAdmin.totpSecret });
    const wrongCode = validCode === '000000' ? '111111' : '000000';
    const badVerify = await request(server).post('/api/v1/auth/mfa/verify').send({
      tempMfaToken,
      code: wrongCode,
    });
    expectErrorEnvelope(badVerify, 401, 'MFA_REQUIRED');

    // Correct TOTP code issues access + refresh tokens.
    const verify = await request(server).post('/api/v1/auth/mfa/verify').send({
      tempMfaToken,
      code: validCode,
    });
    expect(verify.status).toBe(200);
    expect(typeof verify.body.accessToken).toBe('string');
    expect(verify.body.user).toMatchObject({
      id: SEEDED.superAdmin.id,
      role: 'SUPER_ADMIN',
      totpEnabled: true,
      mfaVerified: true,
    });
    expect(verify.body.refreshToken).toBeUndefined();
    const cookie = extractRefreshCookie(verify.headers['set-cookie']);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/api/v1/auth');

    const decoded = await jwt.verifyAsync<Record<string, unknown>>(verify.body.accessToken, {
      secret: process.env.JWT_ACCESS_SECRET,
    });
    expect(decoded).toMatchObject({
      sub: SEEDED.superAdmin.id,
      role: 'SUPER_ADMIN',
      mfa_verified: true,
      typ: 'access',
    });
    expect(typeof decoded.sid).toBe('string');

    const ping = await request(server)
      .get('/api/v1/admin/ping')
      .set('Authorization', `Bearer ${verify.body.accessToken}`);
    expect(ping.status).toBe(200);
    expect(ping.body).toEqual({
      ok: true,
      userId: SEEDED.superAdmin.id,
      role: 'SUPER_ADMIN',
      mfaVerified: true,
    });

    const me = await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${verify.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({
      id: SEEDED.superAdmin.id,
      role: 'SUPER_ADMIN',
      mfaVerified: true,
    });
  });

  it('forbids a partner from /admin/* with FORBIDDEN_ROLE', async () => {
    const login = await request(server).post('/api/v1/auth/login').send({
      identifier: SEEDED.partnerA.email,
      password: SEED_PASSWORD,
    });
    expect(login.status).toBe(200);
    expect(typeof login.body.accessToken).toBe('string');
    expect(login.body.user).toMatchObject({
      id: SEEDED.partnerA.id,
      role: 'PROPERTY_CONSULTANT',
      mfaVerified: true,
      partnerProfile: {
        partnerKind: 'CONSULTANT',
        kycStatus: 'APPROVED',
        currentTierCache: 'STANDARD',
      },
    });
    expect(login.body.mfaRequired).toBeUndefined();
    const cookie = extractRefreshCookie(login.headers['set-cookie']);
    expect(cookie).toContain('HttpOnly');

    const adminPing = await request(server)
      .get('/api/v1/admin/ping')
      .set('Authorization', `Bearer ${login.body.accessToken}`);
    expectErrorEnvelope(adminPing, 403, 'FORBIDDEN_ROLE');

    const me = await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${login.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.user.partnerProfile.kycStatus).toBe('APPROVED');

    // Seeded showcase partner states: Partner B GOLD cache, Partner C pending KYC.
    const partnerB = await request(server).post('/api/v1/auth/login').send({
      identifier: SEEDED.partnerB.phone,
      password: SEED_PASSWORD,
    });
    expect(partnerB.status).toBe(200);
    expect(partnerB.body.user).toMatchObject({
      role: 'DEALER_ADMIN',
      partnerProfile: { currentTierCache: 'GOLD', kycStatus: 'APPROVED' },
    });

    const partnerC = await request(server).post('/api/v1/auth/login').send({
      identifier: SEEDED.partnerC.email,
      password: SEED_PASSWORD,
    });
    expect(partnerC.status).toBe(200);
    expect(partnerC.body.user).toMatchObject({
      role: 'INDIVIDUAL_FREELANCER',
      partnerProfile: { kycStatus: 'PENDING_REVIEW' },
    });
  });

  it('rejects invalid refresh tokens cleanly with the standard envelope', async () => {
    const noCookie = await request(server).post('/api/v1/auth/refresh');
    expectErrorEnvelope(noCookie, 401, 'UNAUTHORIZED');

    const badCookie = await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', 'pnx_refresh=definitely-not-a-real-refresh-token-value');
    expectErrorEnvelope(badCookie, 401, 'UNAUTHORIZED');
    const cleared = String(badCookie.headers['set-cookie'] ?? '');
    expect(cleared).toContain('pnx_refresh=');

    const malformed = await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', 'pnx_refresh=short');
    expectErrorEnvelope(malformed, 401, 'UNAUTHORIZED');
  });

  it('rotates refresh tokens, rejects reuse of a rotated token and revokes on logout', async () => {
    const login = await request(server).post('/api/v1/auth/login').send({
      identifier: SEEDED.partnerA.email,
      password: SEED_PASSWORD,
    });
    expect(login.status).toBe(200);
    const firstToken = refreshTokenFromSetCookie(login.headers['set-cookie']);

    const refreshed = await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `pnx_refresh=${firstToken}`);
    expect(refreshed.status).toBe(200);
    expect(typeof refreshed.body.accessToken).toBe('string');
    expect(refreshed.body.user.id).toBe(SEEDED.partnerA.id);
    const secondToken = refreshTokenFromSetCookie(refreshed.headers['set-cookie']);
    expect(secondToken).not.toBe(firstToken);

    const reuse = await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `pnx_refresh=${firstToken}`);
    expectErrorEnvelope(reuse, 401, 'UNAUTHORIZED');

    const logout = await request(server)
      .post('/api/v1/auth/logout')
      .set('Cookie', `pnx_refresh=${secondToken}`);
    expect(logout.status).toBe(200);
    expect(logout.body).toEqual({ ok: true });
    expect(String(logout.headers['set-cookie'] ?? '')).toContain('pnx_refresh=');

    const afterLogout = await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `pnx_refresh=${secondToken}`);
    expectErrorEnvelope(afterLogout, 401, 'UNAUTHORIZED');
  });

  it('registers a partner, verifies signup OTP, and enforces OTP rate limiting', async () => {
    const reference = await request(server).get('/api/v1/public/reference');
    const gurugram = reference.body.regions
      .flatMap((region: { cities: Array<{ slug: string; id: string }> }) => region.cities)
      .find((city: { slug: string }) => city.slug === 'gurugram') as { id: string };

    const phone = '+919812345678';
    const email = 'e2e.partner@seeded.propnexa.local';
    const password = 'E2ePartner@2026!';

    const register = await request(server).post('/api/v1/auth/register/partner').send({
      fullName: 'E2E Registered Partner',
      phone,
      email,
      password,
      partnerKind: 'FREELANCER',
      primaryCityId: gurugram.id,
    });
    expect(register.status).toBe(201);
    expect(register.body.phoneE164).toBe(phone);
    expect(register.body.userId).toMatch(/^[0-9a-f-]{36}$/);
    expect(register.body.otp.challengeId).toMatch(/^[0-9a-f-]{36}$/);
    const registeredUserId = register.body.userId as string;
    expect(harness.otp.latestCode(phone, 'SIGNUP')).toMatch(/^[0-9]{6}$/);

    // Duplicate phone cannot register again.
    const duplicate = await request(server).post('/api/v1/auth/register/partner').send({
      fullName: 'Duplicate Partner',
      phone,
      password,
      partnerKind: 'CONSULTANT',
      primaryCityId: gurugram.id,
    });
    expectErrorEnvelope(duplicate, 400, 'VALIDATION_ERROR');

    // Registration already sent OTP #1; two more sends are allowed, the 4th is rate-limited.
    for (let i = 0; i < 2; i += 1) {
      const resend = await request(server)
        .post('/api/v1/auth/otp/send')
        .send({ phone, purpose: 'SIGNUP' });
      expect(resend.status).toBe(200);
    }
    const limited = await request(server)
      .post('/api/v1/auth/otp/send')
      .send({ phone, purpose: 'SIGNUP' });
    expectErrorEnvelope(limited, 429, 'RATE_LIMITED');

    const code = harness.otp.latestCode(phone, 'SIGNUP');
    const wrongCode = code === '000000' ? '111111' : '000000';
    const badVerify = await request(server).post('/api/v1/auth/otp/verify').send({
      phone,
      purpose: 'SIGNUP',
      code: wrongCode,
    });
    expectErrorEnvelope(badVerify, 400, 'CONSENT_OTP_INVALID');

    const verify = await request(server).post('/api/v1/auth/otp/verify').send({
      phone,
      purpose: 'SIGNUP',
      code,
    });
    expect(verify.status).toBe(200);
    expect(typeof verify.body.accessToken).toBe('string');
    expect(verify.body.user).toMatchObject({
      phoneE164: phone,
      email,
      role: 'INDIVIDUAL_FREELANCER',
      status: 'ACTIVE',
      mfaVerified: true,
      partnerProfile: {
        partnerKind: 'FREELANCER',
        kycStatus: 'NOT_SUBMITTED',
        currentTierCache: 'STANDARD',
      },
    });
    const cookie = extractRefreshCookie(verify.headers['set-cookie']);
    expect(cookie).toContain('HttpOnly');

    const decoded = await jwt.verifyAsync<Record<string, unknown>>(verify.body.accessToken, {
      secret: process.env.JWT_ACCESS_SECRET,
    });
    expect(verify.body.user.id).toBe(registeredUserId);
    expect(decoded).toMatchObject({
      sub: registeredUserId,
      role: 'INDIVIDUAL_FREELANCER',
      mfa_verified: true,
      typ: 'access',
    });

    // Verified OTP cannot be replayed.
    const replay = await request(server).post('/api/v1/auth/otp/verify').send({
      phone,
      purpose: 'SIGNUP',
      code,
    });
    expectErrorEnvelope(replay, 400, 'CONSENT_OTP_INVALID');

    const login = await request(server).post('/api/v1/auth/login').send({
      identifier: email,
      password,
    });
    expect(login.status).toBe(200);
    expect(login.body.user.status).toBe('ACTIVE');
  });

  it('requires a newly provisioned admin to enroll TOTP before verifying MFA', async () => {
    const phone = '+919900000099';
    const email = 'enroll.admin@seeded.propnexa.local';
    const passwordHash = await argon2.hash(SEED_PASSWORD, { type: argon2.argon2id });
    await pool.query(
      `INSERT INTO users (id, email, phone_e164, full_name, password_hash, role, status, totp_enabled)
       VALUES ($1, $2, $3, $4, $5, 'OPS_ADMIN', 'ACTIVE', false)`,
      [crypto.randomUUID(), email, phone, 'SEEDED Enroll Admin', passwordHash],
    );

    const login = await request(server).post('/api/v1/auth/login').send({
      identifier: email,
      password: SEED_PASSWORD,
    });
    expect(login.status).toBe(200);
    expect(login.body).toMatchObject({
      mfaRequired: true,
      mfaEnrollmentRequired: true,
    });
    const tempMfaToken = login.body.tempMfaToken as string;

    const preEnrollPing = await request(server)
      .get('/api/v1/admin/ping')
      .set('Authorization', `Bearer ${tempMfaToken}`);
    expectErrorEnvelope(preEnrollPing, 401, 'MFA_REQUIRED');

    const noTokenEnroll = await request(server).post('/api/v1/auth/mfa/enroll').send({});
    expectErrorEnvelope(noTokenEnroll, 401, 'UNAUTHORIZED');

    const enroll = await request(server)
      .post('/api/v1/auth/mfa/enroll')
      .set('Authorization', `Bearer ${tempMfaToken}`)
      .send({});
    expect(enroll.status).toBe(200);
    expect(enroll.body.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(enroll.body.otpauthUrl).toContain('otpauth://totp/');
    expect(enroll.body.otpauthUrl).toContain('PropNexa');

    // Enrollment token still cannot reach admin routes before TOTP verification.
    const postEnrollPing = await request(server)
      .get('/api/v1/admin/ping')
      .set('Authorization', `Bearer ${tempMfaToken}`);
    expectErrorEnvelope(postEnrollPing, 401, 'MFA_REQUIRED');

    const code = await generate({ secret: enroll.body.secret });
    const verify = await request(server).post('/api/v1/auth/mfa/verify').send({
      tempMfaToken,
      code,
    });
    expect(verify.status).toBe(200);
    expect(verify.body.user).toMatchObject({
      role: 'OPS_ADMIN',
      totpEnabled: true,
      mfaVerified: true,
    });
    expect(verify.body.accessToken).toBeTypeOf('string');
    expect(extractRefreshCookie(verify.headers['set-cookie'])).toContain('HttpOnly');

    const ping = await request(server)
      .get('/api/v1/admin/ping')
      .set('Authorization', `Bearer ${verify.body.accessToken}`);
    expect(ping.status).toBe(200);
    expect(ping.body).toMatchObject({ ok: true, role: 'OPS_ADMIN', mfaVerified: true });

    const secondEnroll = await request(server)
      .post('/api/v1/auth/mfa/enroll')
      .set('Authorization', `Bearer ${tempMfaToken}`)
      .send({});
    expectErrorEnvelope(secondEnroll, 400, 'VALIDATION_ERROR');
  });
});
