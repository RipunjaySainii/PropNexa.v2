import { loadEnv } from '../../config/env';

type ThrottleOptions = {
  limit: () => number;
  ttl: () => number;
};

/**
 * Route-scoped throttle presets. Resolvers read the validated env lazily so
 * tests can override limits before creating an application instance.
 */
export const authRateLimit: { default: ThrottleOptions } = {
  default: {
    limit: () => loadEnv().RATE_LIMIT_AUTH_LIMIT,
    ttl: () => loadEnv().RATE_LIMIT_AUTH_TTL_SECONDS * 1000,
  },
};

export const authSensitiveRateLimit: { default: ThrottleOptions } = {
  default: {
    limit: () => loadEnv().RATE_LIMIT_AUTH_SENSITIVE_LIMIT,
    ttl: () => loadEnv().RATE_LIMIT_AUTH_SENSITIVE_TTL_SECONDS * 1000,
  },
};

export const inquiryRateLimit: { default: ThrottleOptions } = {
  default: {
    limit: () => loadEnv().RATE_LIMIT_INQUIRY_LIMIT,
    ttl: () => loadEnv().RATE_LIMIT_INQUIRY_TTL_SECONDS * 1000,
  },
};

export const consentOtpRateLimit: { default: ThrottleOptions } = {
  default: {
    limit: () => loadEnv().RATE_LIMIT_CONSENT_OTP_LIMIT,
    ttl: () => loadEnv().RATE_LIMIT_CONSENT_OTP_TTL_SECONDS * 1000,
  },
};

export const exportRateLimit: { default: ThrottleOptions } = {
  default: {
    limit: () => loadEnv().RATE_LIMIT_EXPORT_LIMIT,
    ttl: () => loadEnv().RATE_LIMIT_EXPORT_TTL_SECONDS * 1000,
  },
};
