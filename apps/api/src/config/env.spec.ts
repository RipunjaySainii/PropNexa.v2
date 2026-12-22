import { afterEach, describe, expect, it } from 'vitest';
import { loadEnv, parseEnv, resetEnvCacheForTests } from './env';

const baseEnv = {
  DATABASE_URL: 'postgresql://propnexa:propnexa_dev@localhost:55432/propnexa',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
  JWT_REFRESH_SECRET: 'b'.repeat(40),
  PHONE_HASH_PEPPER: 'c'.repeat(40),
  FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
};

describe('OTP environment configuration', () => {
  afterEach(() => {
    resetEnvCacheForTests();
  });

  it('accepts all supported OTP drivers and defaults console for development', () => {
    expect(parseEnv({ ...baseEnv }).OTP_DRIVER).toBe('console');
    expect(parseEnv({ ...baseEnv, NODE_ENV: 'test', OTP_DRIVER: 'console' }).ALLOW_CONSOLE_OTP).toBe(
      false,
    );
    expect(
      parseEnv({
        ...baseEnv,
        OTP_DRIVER: 'msg91',
        MSG91_AUTH_KEY: 'key',
        MSG91_TEMPLATE_ID: 'template',
      }).OTP_DRIVER,
    ).toBe('msg91');
    expect(
      parseEnv({ ...baseEnv, OTP_DRIVER: 'fast2sms', FAST2SMS_API_KEY: 'key' }).OTP_DRIVER,
    ).toBe('fast2sms');
    expect(
      parseEnv({
        ...baseEnv,
        OTP_DRIVER: 'whatsapp',
        WHATSAPP_ACCESS_TOKEN: 'token',
        WHATSAPP_PHONE_NUMBER_ID: 'phone-id',
        WHATSAPP_TEMPLATE_NAME: 'otp_template',
      }).OTP_DRIVER,
    ).toBe('whatsapp');
  });

  it('rejects unknown OTP drivers', () => {
    expect(() => parseEnv({ ...baseEnv, OTP_DRIVER: 'twilio' })).toThrow(
      /Invalid environment configuration/,
    );
  });

  it('blocks console OTP in production unless ALLOW_CONSOLE_OTP=true is explicit', () => {
    expect(() =>
      parseEnv({ ...baseEnv, NODE_ENV: 'production', OTP_DRIVER: 'console' }),
    ).toThrow(/ALLOW_CONSOLE_OTP=true/);
    expect(() =>
      parseEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        OTP_DRIVER: 'console',
        ALLOW_CONSOLE_OTP: 'false',
      }),
    ).toThrow(/ALLOW_CONSOLE_OTP=true/);
    const allowed = parseEnv({
      ...baseEnv,
      NODE_ENV: 'production',
      OTP_DRIVER: 'console',
      ALLOW_CONSOLE_OTP: 'true',
    });
    expect(allowed.OTP_DRIVER).toBe('console');
    expect(allowed.ALLOW_CONSOLE_OTP).toBe(true);
  });

  it('enforces the production console guard through loadEnv()', () => {
    const keys = [
      ...Object.keys(baseEnv),
      'NODE_ENV',
      'OTP_DRIVER',
      'ALLOW_CONSOLE_OTP',
    ] as const;
    const previous = new Map<string, string | undefined>();
    for (const key of keys) {
      previous.set(key, process.env[key]);
    }
    try {
      for (const [key, value] of Object.entries(baseEnv)) {
        process.env[key] = value;
      }
      process.env.NODE_ENV = 'production';
      process.env.OTP_DRIVER = 'console';
      delete process.env.ALLOW_CONSOLE_OTP;
      resetEnvCacheForTests();
      expect(() => loadEnv()).toThrow(/ALLOW_CONSOLE_OTP=true/);

      process.env.ALLOW_CONSOLE_OTP = 'true';
      resetEnvCacheForTests();
      expect(loadEnv().ALLOW_CONSOLE_OTP).toBe(true);
    } finally {
      for (const [key, value] of previous.entries()) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      resetEnvCacheForTests();
    }
  });

  it('requires provider credentials when a real OTP driver is selected', () => {
    expect(() => parseEnv({ ...baseEnv, OTP_DRIVER: 'msg91' })).toThrow(/MSG91_AUTH_KEY/);
    expect(() =>
      parseEnv({ ...baseEnv, OTP_DRIVER: 'msg91', MSG91_AUTH_KEY: 'key' }),
    ).toThrow(/MSG91_TEMPLATE_ID/);
    expect(() => parseEnv({ ...baseEnv, OTP_DRIVER: 'fast2sms' })).toThrow(/FAST2SMS_API_KEY/);
    expect(() => parseEnv({ ...baseEnv, OTP_DRIVER: 'whatsapp' })).toThrow(
      /WHATSAPP_ACCESS_TOKEN/,
    );
    expect(() =>
      parseEnv({ ...baseEnv, OTP_DRIVER: 'whatsapp', WHATSAPP_ACCESS_TOKEN: 'token' }),
    ).toThrow(/WHATSAPP_PHONE_NUMBER_ID/);
    expect(() =>
      parseEnv({
        ...baseEnv,
        OTP_DRIVER: 'whatsapp',
        WHATSAPP_ACCESS_TOKEN: 'token',
        WHATSAPP_PHONE_NUMBER_ID: 'phone-id',
      }),
    ).toThrow(/WHATSAPP_TEMPLATE_NAME/);
  });

  it('validates the provider timeout and optional URL fields', () => {
    expect(() =>
      parseEnv({ ...baseEnv, OTP_DRIVER: 'msg91', OTP_HTTP_TIMEOUT_MS: '0' }),
    ).toThrow(/OTP_HTTP_TIMEOUT_MS/);
    expect(() =>
      parseEnv({
        ...baseEnv,
        OTP_DRIVER: 'fast2sms',
        FAST2SMS_API_KEY: 'key',
        FAST2SMS_API_URL: 'not-a-url',
      }),
    ).toThrow(/FAST2SMS_API_URL/);
  });
});
