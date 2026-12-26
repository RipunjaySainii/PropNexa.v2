import fs from 'node:fs';
import path from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';
import { BRAND } from '@propnexa/shared';

export function findRepoRoot(startDir: string = __dirname): string {
  let current = path.resolve(startDir);
  for (let depth = 0; depth < 10; depth += 1) {
    const pkgPath = path.join(current, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { name?: string };
        if (pkg.name === 'propnexa') return current;
      } catch {
        // keep walking
      }
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return process.cwd();
}

export function loadRootDotenv(): void {
  const envPath = path.join(findRepoRoot(), '.env');
  if (fs.existsSync(envPath)) {
    loadDotenv({ path: envPath, override: false, quiet: true });
  }
}

const durationPattern = /^(\d+)(s|m|h|d)$/;

export function durationToSeconds(value: string, fallbackSeconds: number): number {
  if (/^\d+$/.test(value)) return Number(value);
  const match = durationPattern.exec(value);
  if (!match) return fallbackSeconds;
  const amount = Number(match[1]);
  switch (match[2]) {
    case 's':
      return amount;
    case 'm':
      return amount * 60;
    case 'h':
      return amount * 60 * 60;
    case 'd':
      return amount * 60 * 60 * 24;
    default:
      return fallbackSeconds;
  }
}

const booleanFlag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

export function parseCorsOrigins(raw: string): string[] {
  return [...new Set(raw.split(',').map((origin) => origin.trim()).filter(Boolean))];
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    DATABASE_URL: z.string().min(1),
    TEST_DATABASE_URL: z.string().min(1).optional(),
    PORT: z.coerce.number().int().positive().default(4000),
    APP_BRAND_NAME: z.string().min(1).default(BRAND.name),
    TOTP_ISSUER: z.string().min(1).optional(),
    CORS_ORIGIN: z.string().default('http://localhost:3000'),
    // Exact number of trusted reverse-proxy hops (integer only; never `true`).
    TRUST_PROXY: z.coerce.number().int().min(0).max(20).default(1),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_REFRESH_SECRET: z.string().min(32),
    JWT_ACCESS_TTL: z.string().default('15m'),
    JWT_REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(30),
    PHONE_HASH_PEPPER: z.string().min(32),
    FIELD_ENCRYPTION_KEY: z
      .string()
      .refine((value) => {
        try {
          return Buffer.from(value, 'base64').length === 32;
        } catch {
          return false;
        }
      }, 'FIELD_ENCRYPTION_KEY must be base64-encoded 32 bytes'),
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    LOCAL_UPLOAD_DIR: z.string().default('./var/uploads'),
    S3_REGION: z.string().min(1).optional(),
    S3_BUCKET: z.string().min(1).optional(),
    S3_ENDPOINT: z.string().url().optional(),
    S3_FORCE_PATH_STYLE: booleanFlag,
    S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    OTP_DRIVER: z.enum(['console', 'msg91', 'fast2sms', 'whatsapp']).default('console'),
    ALLOW_CONSOLE_OTP: booleanFlag,
    OTP_HTTP_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
    MSG91_AUTH_KEY: z.string().min(1).optional(),
    MSG91_TEMPLATE_ID: z.string().min(1).optional(),
    MSG91_API_URL: z.string().url().optional(),
    FAST2SMS_API_KEY: z.string().min(1).optional(),
    FAST2SMS_API_URL: z.string().url().optional(),
    WHATSAPP_ACCESS_TOKEN: z.string().min(1).optional(),
    WHATSAPP_PHONE_NUMBER_ID: z.string().min(1).optional(),
    WHATSAPP_TEMPLATE_NAME: z.string().min(1).optional(),
    WHATSAPP_TEMPLATE_LANGUAGE: z.string().min(1).default('en_US'),
    WHATSAPP_API_VERSION: z.string().min(1).default('v20.0'),
    WHATSAPP_API_URL: z.string().url().optional(),
    EMAIL_DRIVER: z.enum(['console', 'smtp', 'resend']).default('console'),
    EMAIL_FROM: z.string().trim().min(1).optional(),
    EMAIL_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
    SMTP_HOST: z.string().trim().min(1).optional(),
    SMTP_PORT: z.coerce.number().int().positive().max(65535).default(465),
    SMTP_SECURE: z.enum(['true', 'false']).optional(),
    SMTP_USER: z.string().trim().min(1).optional(),
    SMTP_PASS: z.string().min(1).optional(),
    RESEND_API_KEY: z.string().min(1).optional(),
    NEXT_PUBLIC_API_BASE_URL: z.string().url().optional(),
    RATE_LIMIT_AUTH_LIMIT: z.coerce.number().int().positive().default(60),
    RATE_LIMIT_AUTH_TTL_SECONDS: z.coerce.number().int().positive().default(60),
    RATE_LIMIT_AUTH_SENSITIVE_LIMIT: z.coerce.number().int().positive().default(10),
    RATE_LIMIT_AUTH_SENSITIVE_TTL_SECONDS: z.coerce.number().int().positive().default(60),
    RATE_LIMIT_INQUIRY_LIMIT: z.coerce.number().int().positive().default(20),
    RATE_LIMIT_INQUIRY_TTL_SECONDS: z.coerce.number().int().positive().default(600),
    RATE_LIMIT_CONSENT_OTP_LIMIT: z.coerce.number().int().positive().default(10),
    RATE_LIMIT_CONSENT_OTP_TTL_SECONDS: z.coerce.number().int().positive().default(600),
    RATE_LIMIT_EXPORT_LIMIT: z.coerce.number().int().positive().default(30),
    RATE_LIMIT_EXPORT_TTL_SECONDS: z.coerce.number().int().positive().default(60),
    LEAD_EXPIRY_INTERVAL_MS: z.coerce.number().int().min(0).default(300000),
    STRUCTURED_LOGS: booleanFlag,
    ERROR_WEBHOOK_URL: z.string().url().optional(),
  })
  .superRefine((value, ctx) => {
    const origins = parseCorsOrigins(value.CORS_ORIGIN);
    if (origins.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ORIGIN'],
        message: 'At least one explicit CORS origin is required.',
      });
    }
    for (const origin of origins) {
      if (origin.includes('*')) {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGIN'],
          message: 'Wildcard CORS origins are not allowed; list explicit origins.',
        });
        continue;
      }
      let parsed: URL | null = null;
      try {
        parsed = new URL(origin);
      } catch {
        parsed = null;
      }
      if (
        !parsed ||
        (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
        parsed.origin !== origin
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGIN'],
          message: `Invalid CORS origin "${origin}": use exact scheme://host[:port] origins.`,
        });
      }
    }

    if (value.STORAGE_DRIVER === 's3') {
      if (!value.S3_REGION) {
        ctx.addIssue({
          code: 'custom',
          path: ['S3_REGION'],
          message: 'S3_REGION is required when STORAGE_DRIVER=s3.',
        });
      }
      if (!value.S3_BUCKET) {
        ctx.addIssue({
          code: 'custom',
          path: ['S3_BUCKET'],
          message: 'S3_BUCKET is required when STORAGE_DRIVER=s3.',
        });
      }
    }
    if (Boolean(value.S3_ACCESS_KEY_ID) !== Boolean(value.S3_SECRET_ACCESS_KEY)) {
      ctx.addIssue({
        code: 'custom',
        path: ['S3_ACCESS_KEY_ID'],
        message: 'S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY must be provided together.',
      });
    }

    if (value.OTP_DRIVER === 'console' && value.NODE_ENV === 'production' && !value.ALLOW_CONSOLE_OTP) {
      ctx.addIssue({
        code: 'custom',
        path: ['OTP_DRIVER'],
        message:
          'OTP_DRIVER=console is not allowed when NODE_ENV=production unless ALLOW_CONSOLE_OTP=true is explicitly set.',
      });
    }
    if (value.OTP_DRIVER === 'msg91') {
      if (!value.MSG91_AUTH_KEY) {
        ctx.addIssue({
          code: 'custom',
          path: ['MSG91_AUTH_KEY'],
          message: 'MSG91_AUTH_KEY is required when OTP_DRIVER=msg91.',
        });
      }
      if (!value.MSG91_TEMPLATE_ID) {
        ctx.addIssue({
          code: 'custom',
          path: ['MSG91_TEMPLATE_ID'],
          message: 'MSG91_TEMPLATE_ID is required when OTP_DRIVER=msg91.',
        });
      }
    }
    if (value.OTP_DRIVER === 'fast2sms' && !value.FAST2SMS_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['FAST2SMS_API_KEY'],
        message: 'FAST2SMS_API_KEY is required when OTP_DRIVER=fast2sms.',
      });
    }
    if (value.OTP_DRIVER === 'whatsapp') {
      if (!value.WHATSAPP_ACCESS_TOKEN) {
        ctx.addIssue({
          code: 'custom',
          path: ['WHATSAPP_ACCESS_TOKEN'],
          message: 'WHATSAPP_ACCESS_TOKEN is required when OTP_DRIVER=whatsapp.',
        });
      }
      if (!value.WHATSAPP_PHONE_NUMBER_ID) {
        ctx.addIssue({
          code: 'custom',
          path: ['WHATSAPP_PHONE_NUMBER_ID'],
          message: 'WHATSAPP_PHONE_NUMBER_ID is required when OTP_DRIVER=whatsapp.',
        });
      }
      if (!value.WHATSAPP_TEMPLATE_NAME) {
        ctx.addIssue({
          code: 'custom',
          path: ['WHATSAPP_TEMPLATE_NAME'],
          message: 'WHATSAPP_TEMPLATE_NAME is required when OTP_DRIVER=whatsapp.',
        });
      }
    }

    if (
      value.EMAIL_DRIVER === 'console' &&
      value.NODE_ENV === 'production' &&
      !value.ALLOW_CONSOLE_OTP
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['EMAIL_DRIVER'],
        message:
          'EMAIL_DRIVER=console is not allowed when NODE_ENV=production unless ALLOW_CONSOLE_OTP=true is explicitly set.',
      });
    }
    if (value.EMAIL_DRIVER === 'smtp') {
      const requiredSmtpKeys = [
        ['SMTP_HOST', value.SMTP_HOST],
        ['SMTP_USER', value.SMTP_USER],
        ['SMTP_PASS', value.SMTP_PASS],
        ['EMAIL_FROM', value.EMAIL_FROM],
      ] as const;
      for (const [key, fieldValue] of requiredSmtpKeys) {
        if (!fieldValue) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `${key} is required when EMAIL_DRIVER=smtp.`,
          });
        }
      }
    }
    if (value.EMAIL_DRIVER === 'resend') {
      const requiredResendKeys = [
        ['RESEND_API_KEY', value.RESEND_API_KEY],
        ['EMAIL_FROM', value.EMAIL_FROM],
      ] as const;
      for (const [key, fieldValue] of requiredResendKeys) {
        if (!fieldValue) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `${key} is required when EMAIL_DRIVER=resend.`,
          });
        }
      }
    }
  })
  .transform((value) => ({
    ...value,
    SMTP_SECURE:
      value.SMTP_SECURE === undefined
        ? value.SMTP_PORT === 465
        : value.SMTP_SECURE === 'true',
  }));

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}

let cachedEnv: AppEnv | null = null;

export function loadEnv(options: { reload?: boolean } = {}): AppEnv {
  if (cachedEnv && !options.reload) return cachedEnv;
  loadRootDotenv();
  cachedEnv = parseEnv(process.env);
  return cachedEnv;
}

export function resetEnvCacheForTests(): void {
  cachedEnv = null;
}
