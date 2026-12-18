import type { AuthOtpPurpose } from '@propnexa/shared';

export const OTP_SENDER = Symbol('OTP_SENDER');

export interface OtpMessage {
  phoneE164: string;
  purpose: AuthOtpPurpose;
  code: string;
  expiresAt: Date;
}

export interface OtpSender {
  sendOtp(message: OtpMessage): Promise<void>;
}
