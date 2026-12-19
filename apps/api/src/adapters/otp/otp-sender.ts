import type { OtpPurpose } from '@propnexa/shared';

export const OTP_SENDER = Symbol('OTP_SENDER');

export interface OtpMessage {
  phoneE164: string;
  purpose: OtpPurpose;
  code: string;
  expiresAt: Date;
}

export interface OtpSender {
  sendOtp(message: OtpMessage): Promise<void>;
}
