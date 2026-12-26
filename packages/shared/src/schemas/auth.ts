import { z } from 'zod';
import {
  AUTH_OTP_PURPOSES,
  PARTNER_KINDS,
  USER_ROLES,
  type AuthOtpPurpose,
} from '../enums.js';
import { e164PhoneSchema, uuidSchema } from './common.js';

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters');

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Email is required')
  .max(320, 'Email must be at most 320 characters')
  .pipe(z.email('Enter a valid email'));

export const registerPartnerSchema = z.strictObject({
  fullName: z.string().trim().min(2, 'Full name is required').max(160),
  phone: e164PhoneSchema,
  email: emailSchema,
  password: passwordSchema,
  partnerKind: z.enum(PARTNER_KINDS),
  primaryCityId: uuidSchema,
});
export type RegisterPartnerInput = z.infer<typeof registerPartnerSchema>;

export const otpPurposeSchema = z.enum(AUTH_OTP_PURPOSES);

const phoneSendOtpSchema = z.strictObject({
  channel: z.literal('PHONE').optional(),
  phone: e164PhoneSchema,
  purpose: otpPurposeSchema,
});

const emailSendOtpSchema = z.strictObject({
  channel: z.literal('EMAIL'),
  email: emailSchema,
  purpose: otpPurposeSchema,
});

export interface SendOtpPhoneInput {
  channel: 'PHONE';
  phone: string;
  purpose: AuthOtpPurpose;
}

export interface SendOtpEmailInput {
  channel: 'EMAIL';
  email: string;
  purpose: AuthOtpPurpose;
}

export type SendOtpInput = SendOtpPhoneInput | SendOtpEmailInput;

export const sendOtpSchema = z
  .union([phoneSendOtpSchema, emailSendOtpSchema])
  .transform((value): SendOtpInput => {
    if (value.channel === 'EMAIL') {
      return { channel: 'EMAIL', email: value.email, purpose: value.purpose };
    }
    return { channel: 'PHONE', phone: value.phone, purpose: value.purpose };
  });

const phoneVerifyOtpSchema = z.strictObject({
  channel: z.literal('PHONE').optional(),
  phone: e164PhoneSchema,
  purpose: otpPurposeSchema,
  code: z.string().regex(/^[0-9]{6}$/, 'OTP must be 6 digits'),
});

const emailVerifyOtpSchema = z.strictObject({
  channel: z.literal('EMAIL'),
  email: emailSchema,
  purpose: otpPurposeSchema,
  code: z.string().regex(/^[0-9]{6}$/, 'OTP must be 6 digits'),
});

export interface VerifyOtpPhoneInput extends SendOtpPhoneInput {
  code: string;
}

export interface VerifyOtpEmailInput extends SendOtpEmailInput {
  code: string;
}

export type VerifyOtpInput = VerifyOtpPhoneInput | VerifyOtpEmailInput;

export const verifyOtpSchema = z
  .union([phoneVerifyOtpSchema, emailVerifyOtpSchema])
  .transform((value): VerifyOtpInput => {
    if (value.channel === 'EMAIL') {
      return {
        channel: 'EMAIL',
        email: value.email,
        purpose: value.purpose,
        code: value.code,
      };
    }
    return {
      channel: 'PHONE',
      phone: value.phone,
      purpose: value.purpose,
      code: value.code,
    };
  });

export const loginSchema = z.strictObject({
  identifier: z.string().trim().min(3, 'Email or phone is required').max(320),
  password: passwordSchema,
});
export type LoginInput = z.infer<typeof loginSchema>;

export const mfaVerifySchema = z.strictObject({
  tempMfaToken: z.string().min(20, 'Temporary MFA token is required'),
  code: z.string().regex(/^[0-9]{6}$/, 'TOTP code must be 6 digits'),
});
export type MfaVerifyInput = z.infer<typeof mfaVerifySchema>;

export interface PartnerProfileSummary {
  partnerKind: string;
  kycStatus: string;
  primaryCityId: string | null;
  currentTierCache: string;
}

export interface BuilderMembershipSummary {
  builderId: string;
  memberRole: string;
  isActive: boolean;
}

export interface AuthUserDto {
  id: string;
  email: string | null;
  phoneE164: string;
  fullName: string;
  role: (typeof USER_ROLES)[number];
  status: string;
  totpEnabled: boolean;
  mfaVerified: boolean;
  preferredLanguage: string;
  partnerProfile?: PartnerProfileSummary | null;
  builderMemberships?: BuilderMembershipSummary[];
}

export interface AuthTokenResponse {
  accessToken: string;
  user: AuthUserDto;
}

export interface RegisterPartnerResponse {
  userId: string;
  phoneE164: string;
  maskedEmail: string;
  otp: {
    challengeId: string;
    expiresAt: string;
    channel: 'EMAIL';
  };
}

export interface SendOtpResponse {
  challengeId: string;
  expiresAt: string;
}

export interface SendEmailOtpResponse extends SendOtpResponse {
  maskedEmail: string;
}

export interface MfaChallengeResponse {
  mfaRequired: true;
  mfaEnrollmentRequired: boolean;
  tempMfaToken: string;
}

export type LoginResponse = AuthTokenResponse | MfaChallengeResponse;

export interface MfaEnrollResponse {
  secret: string;
  otpauthUrl: string;
}

export interface MeResponse {
  user: AuthUserDto;
}
