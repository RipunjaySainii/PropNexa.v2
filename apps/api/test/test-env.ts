import path from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { findRepoRoot, resetEnvCacheForTests } from '../src/config/env';

const REQUIRED_KEYS = [
  'DATABASE_URL',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'PHONE_HASH_PEPPER',
  'FIELD_ENCRYPTION_KEY',
] as const;

const RATE_LIMIT_KEYS = [
  'RATE_LIMIT_AUTH_LIMIT',
  'RATE_LIMIT_AUTH_SENSITIVE_LIMIT',
  'RATE_LIMIT_INQUIRY_LIMIT',
  'RATE_LIMIT_CONSENT_OTP_LIMIT',
  'RATE_LIMIT_EXPORT_LIMIT',
] as const;

/**
 * Prepares the e2e environment so tests always talk to the dedicated
 * propnexa_test database and never touch the development database.
 */
export function configureTestEnv(): string {
  // Capture rate-limit values explicitly provided by a test (e.g. the
  // security-hardening suite) before dotenv fills in .env.example defaults.
  const explicitRateLimits = Object.fromEntries(
    RATE_LIMIT_KEYS.map((key) => [key, process.env[key]]),
  ) as Record<(typeof RATE_LIMIT_KEYS)[number], string | undefined>;

  const missingAny = REQUIRED_KEYS.some((key) => !process.env[key]);
  if (missingAny) {
    // Local-only fallback: tests can run without a hand-copied .env file.
    loadDotenv({
      path: path.join(findRepoRoot(), '.env.example'),
      override: false,
      quiet: true,
    });
  }

  process.env.NODE_ENV = 'test';

  let testUrl = process.env.TEST_DATABASE_URL;
  if (!testUrl) {
    const base = process.env.DATABASE_URL;
    if (!base) throw new Error('TEST_DATABASE_URL or DATABASE_URL must be set for e2e tests');
    const parsed = new URL(base);
    if (!/^propnexa(_[a-z0-9_]+)?$/.test(parsed.pathname.slice(1))) {
      throw new Error('Refusing to derive test database from a non-propnexa database name');
    }
    parsed.pathname = '/propnexa_test';
    testUrl = parsed.toString();
  }

  const parsedTestUrl = new URL(testUrl);
  if (parsedTestUrl.pathname !== '/propnexa_test') {
    throw new Error('E2E tests must run against the propnexa_test database');
  }

  process.env.TEST_DATABASE_URL = testUrl;
  process.env.DATABASE_URL = testUrl;
  // Keep normal E2E suites from tripping throttles; security tests override these explicitly.
  process.env.RATE_LIMIT_AUTH_LIMIT = explicitRateLimits.RATE_LIMIT_AUTH_LIMIT ?? '10000';
  process.env.RATE_LIMIT_AUTH_SENSITIVE_LIMIT =
    explicitRateLimits.RATE_LIMIT_AUTH_SENSITIVE_LIMIT ?? '10000';
  process.env.RATE_LIMIT_INQUIRY_LIMIT = explicitRateLimits.RATE_LIMIT_INQUIRY_LIMIT ?? '10000';
  process.env.RATE_LIMIT_CONSENT_OTP_LIMIT =
    explicitRateLimits.RATE_LIMIT_CONSENT_OTP_LIMIT ?? '10000';
  process.env.RATE_LIMIT_EXPORT_LIMIT = explicitRateLimits.RATE_LIMIT_EXPORT_LIMIT ?? '10000';
  resetEnvCacheForTests();
  return testUrl;
}
