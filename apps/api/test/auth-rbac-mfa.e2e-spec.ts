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

describe('DealKarta API — auth, RBAC, MFA and refresh sessions (e2e)', () => {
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

  it('registers a partner with required email, verifies email OTP, enforces rate limits, and keeps phone OTP working', async () => {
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
    expect(register.body.maskedEmail).toBe('e***@seeded.propnexa.local');
    expect(register.body.userId).toMatch(/^[0-9a-f-]{36}$/);
    expect(register.body.otp.challengeId).toMatch(/^[0-9a-f-]{36}$/);
    expect(register.body.otp.channel).toBe('EMAIL');
    expect(register.body.otp.expiresAt).toBeTruthy();
    const registeredUserId = register.body.userId as string;
    const firstChallengeId = register.body.otp.challengeId as string;
    const firstCode = harness.email.latestCode(email, 'SIGNUP');
    expect(firstCode).toMatch(/^[0-9]{6}$/);

    const pendingUser = await pool.query<{ status: string; email_verified_at: Date | null }>(
      'SELECT status, email_verified_at FROM users WHERE id = $1',
      [registeredUserId],
    );
    expect(pendingUser.rows[0]).toEqual({ status: 'PENDING_VERIFICATION', email_verified_at: null });

    // Duplicate email is a clean 409 (case-insensitive) while duplicate phone keeps 400.
    const duplicateEmail = await request(server).post('/api/v1/auth/register/partner').send({
      fullName: 'Duplicate Email Partner',
      phone: '+919812345679',
      email: 'E2E.PARTNER@SEEDED.PROPNEXA.LOCAL',
      password,
      partnerKind: 'CONSULTANT',
      primaryCityId: gurugram.id,
    });
    expectErrorEnvelope(duplicateEmail, 409, 'EMAIL_ALREADY_REGISTERED');

    const duplicatePhone = await request(server).post('/api/v1/auth/register/partner').send({
      fullName: 'Duplicate Phone Partner',
      phone,
      email: 'e2e.other@seeded.propnexa.local',
      password,
      partnerKind: 'CONSULTANT',
      primaryCityId: gurugram.id,
    });
    expectErrorEnvelope(duplicatePhone, 400, 'VALIDATION_ERROR');

    // Password authentication is checked first; unverified email blocks with 403.
    const wrongPassword = await request(server).post('/api/v1/auth/login').send({
      identifier: email,
      password: 'WrongPassword@2026!',
    });
    expectErrorEnvelope(wrongPassword, 401, 'UNAUTHORIZED');

    const unverifiedLogin = await request(server).post('/api/v1/auth/login').send({
      identifier: email,
      password,
    });
    expectErrorEnvelope(unverifiedLogin, 403, 'EMAIL_VERIFICATION_REQUIRED');
    expect(unverifiedLogin.body.error.details.maskedEmail).toBe('e***@seeded.propnexa.local');

    // Wrong OTP increments the challenge attempts_count.
    const wrongCode = firstCode === '000000' ? '111111' : '000000';
    const badVerify = await request(server).post('/api/v1/auth/otp/verify').send({
      channel: 'EMAIL',
      email,
      purpose: 'SIGNUP',
      code: wrongCode,
    });
    expectErrorEnvelope(badVerify, 400, 'CONSENT_OTP_INVALID');
    const attemptsRow = await pool.query<{ attempts_count: number }>(
      'SELECT attempts_count FROM otp_challenges WHERE id = $1',
      [firstChallengeId],
    );
    expect(attemptsRow.rows[0]?.attempts_count).toBe(1);

    const emailOtpSentAudit = await pool.query<{ after_json: Record<string, unknown> }>(
      `SELECT after_json FROM audit_logs WHERE action = 'EMAIL_OTP_SENT' AND entity_id = $1`,
      [firstChallengeId],
    );
    expect(emailOtpSentAudit.rows).toHaveLength(1);
    expect(emailOtpSentAudit.rows[0]?.after_json).toMatchObject({
      purpose: 'SIGNUP',
      channel: 'EMAIL',
      maskedEmail: 'e***@seeded.propnexa.local',
    });
    const sentAuditText = JSON.stringify(emailOtpSentAudit.rows);
    expect(sentAuditText).not.toContain(email);
    expect(sentAuditText).not.toContain(firstCode);

    // Expired challenges are rejected.
    const expiredResend = await request(server)
      .post('/api/v1/auth/otp/send')
      .send({ channel: 'EMAIL', email, purpose: 'SIGNUP' });
    expect(expiredResend.status).toBe(200);
    expect(expiredResend.body.maskedEmail).toBe('e***@seeded.propnexa.local');
    const expiredChallengeId = expiredResend.body.challengeId as string;
    const expiredCode = harness.email.latestCode(email, 'SIGNUP');
    await pool.query(
      `UPDATE otp_challenges SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1`,
      [expiredChallengeId],
    );
    const expiredVerify = await request(server).post('/api/v1/auth/otp/verify').send({
      channel: 'EMAIL',
      email,
      purpose: 'SIGNUP',
      code: expiredCode,
    });
    expectErrorEnvelope(expiredVerify, 400, 'CONSENT_OTP_INVALID');

    // Registration OTP #1 + two resends = 3/10min; the next send is rate-limited.
    const resend = await request(server)
      .post('/api/v1/auth/otp/send')
      .send({ channel: 'EMAIL', email, purpose: 'SIGNUP' });
    expect(resend.status).toBe(200);
    const validChallengeId = resend.body.challengeId as string;
    const validCode = harness.email.latestCode(email, 'SIGNUP');

    const limited = await request(server)
      .post('/api/v1/auth/otp/send')
      .send({ channel: 'EMAIL', email, purpose: 'SIGNUP' });
    expectErrorEnvelope(limited, 429, 'RATE_LIMITED');

    const verify = await request(server).post('/api/v1/auth/otp/verify').send({
      channel: 'EMAIL',
      email,
      purpose: 'SIGNUP',
      code: validCode,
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

    const activated = await pool.query<{ status: string; email_verified_at: Date | null }>(
      'SELECT status, email_verified_at FROM users WHERE id = $1',
      [registeredUserId],
    );
    expect(activated.rows[0]?.status).toBe('ACTIVE');
    expect(activated.rows[0]?.email_verified_at).toBeInstanceOf(Date);

    const verifiedAudit = await pool.query<{ after_json: Record<string, unknown> }>(
      `SELECT after_json FROM audit_logs WHERE action = 'EMAIL_OTP_VERIFIED' AND entity_id = $1`,
      [validChallengeId],
    );
    expect(verifiedAudit.rows).toHaveLength(1);
    expect(verifiedAudit.rows[0]?.after_json).toMatchObject({
      purpose: 'SIGNUP',
      channel: 'EMAIL',
      maskedEmail: 'e***@seeded.propnexa.local',
    });
    const verifiedAuditText = JSON.stringify(verifiedAudit.rows);
    expect(verifiedAuditText).not.toContain(email);
    expect(verifiedAuditText).not.toContain(validCode);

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
      channel: 'EMAIL',
      email,
      purpose: 'SIGNUP',
      code: validCode,
    });
    expectErrorEnvelope(replay, 400, 'CONSENT_OTP_INVALID');

    const login = await request(server).post('/api/v1/auth/login').send({
      identifier: email,
      password,
    });
    expect(login.status).toBe(200);
    expect(login.body.user.status).toBe('ACTIVE');

    // Backward-compatible phone payloads still work for sign-in OTP.
    const phoneSend = await request(server)
      .post('/api/v1/auth/otp/send')
      .send({ phone, purpose: 'LOGIN' });
    expect(phoneSend.status).toBe(200);
    expect(phoneSend.body).toMatchObject({
      challengeId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      expiresAt: expect.any(String),
    });
    const phoneCode = harness.otp.latestCode(phone, 'LOGIN');
    const phoneVerify = await request(server).post('/api/v1/auth/otp/verify').send({
      phone,
      purpose: 'LOGIN',
      code: phoneCode,
    });
    expect(phoneVerify.status).toBe(200);
    expect(phoneVerify.body.user).toMatchObject({
      id: registeredUserId,
      status: 'ACTIVE',
      mfaVerified: true,
    });
    expect(typeof phoneVerify.body.accessToken).toBe('string');
  });

  it('keeps email OTP sign-in enumeration-safe and requires admin TOTP MFA after email OTP', async () => {
    const emailMessagesBefore = harness.email.messages.length;
    const unknownEmail = 'unknown.partner@seeded.propnexa.local';

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const unknownSend = await request(server)
        .post('/api/v1/auth/otp/send')
        .send({ channel: 'EMAIL', email: unknownEmail, purpose: 'LOGIN' });
      expect(unknownSend.status).toBe(200);
      expect(unknownSend.body.maskedEmail).toBe('u***@seeded.propnexa.local');
      expect(unknownSend.body.challengeId).toMatch(/^[0-9a-f-]{36}$/);
      expect(typeof unknownSend.body.expiresAt).toBe('string');
    }
    const unknownRows = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM otp_challenges WHERE email = $1',
      [unknownEmail],
    );
    expect(unknownRows.rows[0]?.count).toBe(0);
    expect(harness.email.messages.length).toBe(emailMessagesBefore);

    // Suspended accounts receive the generic response but no challenge or email.
    const suspendedEmail = 'suspended.partner@seeded.propnexa.local';
    const suspendedPhone = '+919812345680';
    const suspendedPasswordHash = await argon2.hash(SEED_PASSWORD, {
      type: argon2.argon2id,
    });
    await pool.query(
      `INSERT INTO users (id, email, phone_e164, full_name, password_hash, role, status, totp_enabled, email_verified_at)
       VALUES ($1, $2, $3, $4, $5, 'PROPERTY_CONSULTANT', 'SUSPENDED', false, NOW())`,
      [
        crypto.randomUUID(),
        suspendedEmail,
        suspendedPhone,
        'SEEDED Suspended Partner',
        suspendedPasswordHash,
      ],
    );
    const suspendedSend = await request(server)
      .post('/api/v1/auth/otp/send')
      .send({ channel: 'EMAIL', email: suspendedEmail, purpose: 'LOGIN' });
    expect(suspendedSend.status).toBe(200);
    expect(suspendedSend.body.maskedEmail).toBe('s***@seeded.propnexa.local');
    const suspendedRows = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM otp_challenges WHERE email = $1',
      [suspendedEmail],
    );
    expect(suspendedRows.rows[0]?.count).toBe(0);
    expect(harness.email.messages.length).toBe(emailMessagesBefore);
    const suspendedLogin = await request(server).post('/api/v1/auth/login').send({
      identifier: suspendedEmail,
      password: SEED_PASSWORD,
    });
    expectErrorEnvelope(suspendedLogin, 401, 'UNAUTHORIZED');

    // Existing verified partner can sign in with email OTP.
    const partnerEmail = SEEDED.partnerA.email;
    const partnerSend = await request(server)
      .post('/api/v1/auth/otp/send')
      .send({ channel: 'EMAIL', email: partnerEmail, purpose: 'LOGIN' });
    expect(partnerSend.status).toBe(200);
    expect(partnerSend.body.maskedEmail).toBe('p***@seeded.propnexa.local');
    const partnerCode = harness.email.latestCode(partnerEmail, 'LOGIN');
    const partnerVerify = await request(server).post('/api/v1/auth/otp/verify').send({
      channel: 'EMAIL',
      email: partnerEmail,
      purpose: 'LOGIN',
      code: partnerCode,
    });
    expect(partnerVerify.status).toBe(200);
    expect(typeof partnerVerify.body.accessToken).toBe('string');
    expect(partnerVerify.body.user).toMatchObject({
      id: SEEDED.partnerA.id,
      status: 'ACTIVE',
      mfaVerified: true,
    });
    expect(extractRefreshCookie(partnerVerify.headers['set-cookie'])).toContain('HttpOnly');

    // Admin email OTP must still return the TOTP MFA challenge, never a session.
    const adminEmail = SEEDED.superAdmin.email;
    const adminSend = await request(server)
      .post('/api/v1/auth/otp/send')
      .send({ channel: 'EMAIL', email: adminEmail, purpose: 'LOGIN' });
    expect(adminSend.status).toBe(200);
    const adminCode = harness.email.latestCode(adminEmail, 'LOGIN');
    const adminVerify = await request(server).post('/api/v1/auth/otp/verify').send({
      channel: 'EMAIL',
      email: adminEmail,
      purpose: 'LOGIN',
      code: adminCode,
    });
    expect(adminVerify.status).toBe(200);
    expect(adminVerify.body).toMatchObject({
      mfaRequired: true,
      mfaEnrollmentRequired: false,
    });
    expect(typeof adminVerify.body.tempMfaToken).toBe('string');
    expect(adminVerify.body.accessToken).toBeUndefined();
    expect(adminVerify.headers['set-cookie']).toBeUndefined();

    const preMfaPing = await request(server)
      .get('/api/v1/admin/ping')
      .set('Authorization', `Bearer ${adminVerify.body.tempMfaToken}`);
    expectErrorEnvelope(preMfaPing, 401, 'MFA_REQUIRED');
  });

  it('activates a pending account and stamps email_verified_at on email LOGIN OTP verification', async () => {
    const email = 'pending.login@seeded.propnexa.local';
    const phone = '+919812345681';
    const passwordHash = await argon2.hash(SEED_PASSWORD, { type: argon2.argon2id });
    const userId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO users (id, email, phone_e164, full_name, password_hash, role, status, totp_enabled, email_verified_at)
       VALUES ($1, $2, $3, $4, $5, 'PROPERTY_CONSULTANT', 'PENDING_VERIFICATION', false, NULL)`,
      [userId, email, phone, 'SEEDED Pending Login Partner', passwordHash],
    );

    const send = await request(server)
      .post('/api/v1/auth/otp/send')
      .send({ channel: 'EMAIL', email, purpose: 'LOGIN' });
    expect(send.status).toBe(200);
    expect(send.body.maskedEmail).toBe('p***@seeded.propnexa.local');
    const code = harness.email.latestCode(email, 'LOGIN');

    const verify = await request(server).post('/api/v1/auth/otp/verify').send({
      channel: 'EMAIL',
      email,
      purpose: 'LOGIN',
      code,
    });
    expect(verify.status).toBe(200);
    expect(typeof verify.body.accessToken).toBe('string');
    expect(verify.body.user).toMatchObject({
      id: userId,
      status: 'ACTIVE',
      mfaVerified: true,
    });
    expect(extractRefreshCookie(verify.headers['set-cookie'])).toContain('HttpOnly');

    const row = await pool.query<{ status: string; email_verified_at: Date | null }>(
      'SELECT status, email_verified_at FROM users WHERE id = $1',
      [userId],
    );
    expect(row.rows[0]?.status).toBe('ACTIVE');
    expect(row.rows[0]?.email_verified_at).toBeInstanceOf(Date);
  });

  it('requires a newly provisioned admin to enroll TOTP before verifying MFA', async () => {
    const phone = '+919900000099';
    const email = 'enroll.admin@seeded.propnexa.local';
    const passwordHash = await argon2.hash(SEED_PASSWORD, { type: argon2.argon2id });
    await pool.query(
      `INSERT INTO users (id, email, phone_e164, full_name, password_hash, role, status, totp_enabled, email_verified_at)
       VALUES ($1, $2, $3, $4, $5, 'OPS_ADMIN', 'ACTIVE', false, NOW())`,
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

    // Email OTP sign-in for the same admin returns the enrollment-required challenge too.
    const emailSend = await request(server)
      .post('/api/v1/auth/otp/send')
      .send({ channel: 'EMAIL', email, purpose: 'LOGIN' });
    expect(emailSend.status).toBe(200);
    const emailCode = harness.email.latestCode(email, 'LOGIN');
    const emailOtpLogin = await request(server).post('/api/v1/auth/otp/verify').send({
      channel: 'EMAIL',
      email,
      purpose: 'LOGIN',
      code: emailCode,
    });
    expect(emailOtpLogin.status).toBe(200);
    expect(emailOtpLogin.body).toMatchObject({
      mfaRequired: true,
      mfaEnrollmentRequired: true,
    });
    expect(typeof emailOtpLogin.body.tempMfaToken).toBe('string');
    expect(emailOtpLogin.body.accessToken).toBeUndefined();
    expect(emailOtpLogin.headers['set-cookie']).toBeUndefined();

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
    expect(enroll.body.otpauthUrl).toContain('DealKarta');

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
