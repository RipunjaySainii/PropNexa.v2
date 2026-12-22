import type { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PG_POOL } from '../src/db/db.module';
import { SEED_IDS, SEED_PASSWORD, SEEDED } from '../src/db/seed-fixtures';
import { resetDatabase } from '../src/db/reset-db';
import { seedDatabase } from '../src/db/seed';
import { resetEnvCacheForTests } from '../src/config/env';
import { configureTestEnv } from './test-env';
import { createTestApp, type TestHarness } from './app-harness';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
  'base64',
);

const ENV_OVERRIDES = {
  CORS_ORIGIN: 'http://localhost:3000,https://partner.propnexa.test',
  RATE_LIMIT_AUTH_LIMIT: '1000',
  RATE_LIMIT_AUTH_TTL_SECONDS: '60',
  RATE_LIMIT_AUTH_SENSITIVE_LIMIT: '4',
  RATE_LIMIT_AUTH_SENSITIVE_TTL_SECONDS: '60',
  RATE_LIMIT_INQUIRY_LIMIT: '2',
  RATE_LIMIT_INQUIRY_TTL_SECONDS: '60',
  RATE_LIMIT_CONSENT_OTP_LIMIT: '2',
  RATE_LIMIT_CONSENT_OTP_TTL_SECONDS: '60',
} as const;

function expectErrorEnvelope(res: request.Response, status: number, code: string): void {
  expect(res.status).toBe(status);
  expect(res.body?.error?.code).toBe(code);
  expect(typeof res.body.error.message).toBe('string');
  expect(res.body.error.details).toBeTypeOf('object');
  expect(res.body.error.requestId).toMatch(/^req_[0-9a-f-]{36}$/);
}

describe('Milestone 5 - security and operational hardening (e2e)', () => {
  let harness: TestHarness;
  let server: ReturnType<TestHarness['app']['getHttpServer']>;
  let partnerAToken: string;
  const savedEnv = new Map<string, string | undefined>();

  beforeAll(async () => {
    for (const [key, value] of Object.entries(ENV_OVERRIDES)) {
      savedEnv.set(key, process.env[key]);
      process.env[key] = value;
    }
    configureTestEnv();
    resetEnvCacheForTests();
    harness = await createTestApp();
    server = harness.app.getHttpServer();

    const login = await request(server)
      .post('/api/v1/auth/login')
      .send({ identifier: SEEDED.partnerA.email, password: SEED_PASSWORD });
    expect(login.status).toBe(200);
    partnerAToken = login.body.accessToken as string;
  });

  afterAll(async () => {
    if (harness) await harness.close();
    for (const [key, value] of savedEnv.entries()) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    resetEnvCacheForTests();
    const testUrl = configureTestEnv();
    await resetDatabase(testUrl);
    await seedDatabase(testUrl, { print: false });
  });

  it('serves a database-backed health check with Helmet headers and no sensitive details', async () => {
    const res = await request(server).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'ok',
      database: { status: 'up' },
    });
    expect(res.body.uptimeSeconds).toBeTypeOf('number');
    expect(res.body.database.latencyMs).toBeTypeOf('number');
    expect(new Date(res.body.timestamp).toString()).not.toBe('Invalid Date');
    expect(res.headers['cache-control']).toBe('no-store');

    // Helmet standard headers; x-powered-by is removed.
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
    // Production-only headers are intentionally off in the test environment.
    expect(res.headers['content-security-policy']).toBeUndefined();
    expect(res.headers['strict-transport-security']).toBeUndefined();

    const raw = JSON.stringify(res.body);
    expect(raw).not.toMatch(/postgres(ql)?:\/\//i);
    expect(raw).not.toMatch(/DATABASE_URL|JWT_|PASSWORD|SECRET/i);
  });

  it('enables CSP and HSTS when NODE_ENV=production', async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    const previousAllowConsoleOtp = process.env.ALLOW_CONSOLE_OTP;
    process.env.NODE_ENV = 'production';
    // Production rejects OTP_DRIVER=console unless explicitly overridden; the harness
    // replaces OTP_SENDER, so this only satisfies startup config validation.
    process.env.ALLOW_CONSOLE_OTP = 'true';
    resetEnvCacheForTests();
    let prodHarness: TestHarness | null = null;
    try {
      prodHarness = await createTestApp();
      const prodServer = prodHarness.app.getHttpServer();
      const res = await request(prodServer).get('/api/v1/health');
      expect(res.status).toBe(200);
      expect(res.headers['content-security-policy']).toContain("default-src 'self'");
      expect(res.headers['strict-transport-security']).toContain('max-age=15552000');
      expect(res.headers['strict-transport-security']).toContain('includeSubDomains');
      expect(res.headers['x-powered-by']).toBeUndefined();
    } finally {
      if (prodHarness) await prodHarness.close();
      process.env.NODE_ENV = previousNodeEnv;
      if (previousAllowConsoleOtp === undefined) delete process.env.ALLOW_CONSOLE_OTP;
      else process.env.ALLOW_CONSOLE_OTP = previousAllowConsoleOtp;
      resetEnvCacheForTests();
    }
  });

  it('enforces the strict CORS allowlist', async () => {
    const allowed = await request(server)
      .get('/api/v1/health')
      .set('Origin', 'http://localhost:3000');
    expect(allowed.status).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const secondAllowed = await request(server)
      .get('/api/v1/health')
      .set('Origin', 'https://partner.propnexa.test');
    expect(secondAllowed.status).toBe(200);
    expect(secondAllowed.headers['access-control-allow-origin']).toBe(
      'https://partner.propnexa.test',
    );

    const rejected = await request(server)
      .get('/api/v1/health')
      .set('Origin', 'https://evil.example');
    expect(rejected.status).toBe(200);
    expect(rejected.headers['access-control-allow-origin']).toBeUndefined();

    const allowedPreflight = await request(server)
      .options('/api/v1/public/inquiries')
      .set('Origin', 'http://localhost:3000')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');
    expect(allowedPreflight.status).toBe(204);
    expect(allowedPreflight.headers['access-control-allow-origin']).toBe('http://localhost:3000');

    const rejectedPreflight = await request(server)
      .options('/api/v1/public/inquiries')
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'POST');
    expect(rejectedPreflight.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('rate limits /auth/* sensitive endpoints with 429 RATE_LIMITED', async () => {
    const statuses: number[] = [];
    let firstThrottled: request.Response | null = null;
    for (let attempt = 0; attempt < 6 && !firstThrottled; attempt += 1) {
      const res = await request(server)
        .post('/api/v1/auth/login')
        .send({ identifier: SEEDED.partnerA.email, password: 'Totally-Wrong-Password-1!' });
      statuses.push(res.status);
      if (res.status === 429) {
        firstThrottled = res;
      } else {
        expect(res.status).toBe(401);
      }
    }

    expect(firstThrottled).not.toBeNull();
    expectErrorEnvelope(firstThrottled!, 429, 'RATE_LIMITED');
    // beforeAll consumed one login, so the remaining three allowed attempts precede the 429.
    expect(statuses.filter((status) => status === 401).length).toBe(3);
    expect(statuses.filter((status) => status === 429).length).toBeGreaterThanOrEqual(1);
  });

  it('rate limits /public/inquiries and partner consent OTP with 429 RATE_LIMITED', async () => {
    const inquiryStatuses: number[] = [];
    for (let index = 0; index < 3; index += 1) {
      const res = await request(server)
        .post('/api/v1/public/inquiries')
        .send({
          inquiryType: 'GENERAL',
          fullName: `Security Inquiry ${index + 1}`,
          phone: `981110000${index + 1}`,
          message: 'Checking the public inquiry rate limit.',
        });
      inquiryStatuses.push(res.status);
      if (index < 2) {
        expect(res.status).toBe(201);
      } else {
        expectErrorEnvelope(res, 429, 'RATE_LIMITED');
      }
    }
    expect(inquiryStatuses).toEqual([201, 201, 429]);

    for (let index = 0; index < 3; index += 1) {
      const res = await request(server)
        .post('/api/v1/partner/leads/consent-otp')
        .set('Authorization', `Bearer ${partnerAToken}`)
        .send({
          projectId: SEED_IDS.projects.gurugramResidential,
          buyerPhone: `+91983000050${index + 1}`,
          consentLanguage: 'en',
        });
      if (index < 2) {
        expect(res.status).toBe(200);
      } else {
        expectErrorEnvelope(res, 429, 'RATE_LIMITED');
      }
    }
  });

  it('rejects oversized uploads, MIME magic-byte mismatches and unsafe storage keys', async () => {
    // Valid upload still works and yields a server-generated tenant key.
    const valid = await request(server)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .attach('file', TINY_PNG, { filename: 'valid.png', contentType: 'image/png' });
    expect(valid.status).toBe(201);
    expect(valid.body.storageKey).toMatch(
      new RegExp(`^users/${SEEDED.partnerA.id}/[0-9a-f-]{36}\\.png$`),
    );

    // Payload > 10 MB is rejected by Multer limits and mapped to 413.
    const oversized = Buffer.concat([TINY_PNG, Buffer.alloc(10 * 1024 * 1024, 0)]);
    const tooBig = await request(server)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .attach('file', oversized, { filename: 'too-big.png', contentType: 'image/png' });
    expectErrorEnvelope(tooBig, 413, 'VALIDATION_ERROR');

    // Magic bytes do not match declared MIME.
    const fakePdf = await request(server)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .attach('file', Buffer.from('this is definitely not a pdf'), {
        filename: 'fake.pdf',
        contentType: 'application/pdf',
      });
    expectErrorEnvelope(fakePdf, 400, 'VALIDATION_ERROR');

    const mismatched = await request(server)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .attach('file', TINY_PNG, { filename: 'png-as-pdf.pdf', contentType: 'application/pdf' });
    expectErrorEnvelope(mismatched, 400, 'VALIDATION_ERROR');

    const disallowedMime = await request(server)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .attach('file', Buffer.from('plain text'), {
        filename: 'notes.txt',
        contentType: 'text/plain',
      });
    expectErrorEnvelope(disallowedMime, 400, 'VALIDATION_ERROR');

    // Document registration rejects traversal keys, absolute paths and foreign paths.
    const baseDocument = {
      ownerType: 'USER',
      ownerId: SEEDED.partnerA.id,
      docType: 'PAN_CARD',
      originalFilename: 'malicious.png',
      mimeType: 'image/png',
      sizeBytes: TINY_PNG.length,
    };
    for (const storageKey of [
      `users/${SEEDED.partnerA.id}/../../etc/passwd`,
      `users/${SEEDED.partnerA.id}/..\\..\\windows\\system32`,
      '/etc/passwd',
      'seed/projects/seeded-ahmedabad-villa-community.png',
    ]) {
      const res = await request(server)
        .post('/api/v1/documents')
        .set('Authorization', `Bearer ${partnerAToken}`)
        .send({ ...baseDocument, storageKey });
      expectErrorEnvelope(res, 400, 'VALIDATION_ERROR');
    }

    // Registering with an oversized declared size or disallowed MIME is rejected too.
    const oversizedDoc = await request(server)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .send({
        ...baseDocument,
        storageKey: valid.body.storageKey,
        sizeBytes: 10 * 1024 * 1024 + 1,
      });
    expectErrorEnvelope(oversizedDoc, 400, 'VALIDATION_ERROR');

    const badDocMime = await request(server)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .send({
        ...baseDocument,
        storageKey: valid.body.storageKey,
        mimeType: 'text/html',
      });
    expectErrorEnvelope(badDocMime, 400, 'VALIDATION_ERROR');
  });

  it('reports 503 degraded health without leaking internals when the database pool is closed', async () => {
    const pool = harness.app.get<Pool>(PG_POOL);
    await pool.end();

    const res = await request(server).get('/api/v1/health');
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({
      status: 'degraded',
      database: { status: 'down' },
    });
    expect(res.body.uptimeSeconds).toBeTypeOf('number');
    expect(new Date(res.body.timestamp).toString()).not.toBe('Invalid Date');
    expect(res.headers['cache-control']).toBe('no-store');

    const raw = JSON.stringify(res.body);
    expect(raw).not.toMatch(/ECONNREFUSED|terminated|DATABASE_URL|postgres(ql)?:\/\//i);
  });
});
