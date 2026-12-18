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

export const registerPartnerSchema = z.strictObject({
  fullName: z.string().trim().min(2, 'Full name is required').max(160),
  phone: e164PhoneSchema,
  email: z.email('Enter a valid email').max(320).optional(),
  password: passwordSchema,
  partnerKind: z.enum(PARTNER_KINDS),
  primaryCityId: uuidSchema,
});
export type RegisterPartnerInput = z.infer<typeof registerPartnerSchema>;

export const otpPurposeSchema = z.enum(AUTH_OTP_PURPOSES);

export const sendOtpSchema = z.strictObject({
  phone: e164PhoneSchema,
  purpose: otpPurposeSchema,
});
export type SendOtpInput = z.infer<typeof sendOtpSchema>;

export const verifyOtpSchema = z.strictObject({
  phone: e164PhoneSchema,
  purpose: otpPurposeSchema,
  code: z.string().regex(/^[0-9]{6}$/, 'OTP must be 6 digits'),
});
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;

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
  otp: {
    challengeId: string;
    expiresAt: string;
  };
}

export interface SendOtpResponse {
  challengeId: string;
  expiresAt: string;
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
