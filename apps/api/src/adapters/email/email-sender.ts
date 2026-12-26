import type { OtpPurpose } from '@propnexa/shared';

export const EMAIL_SENDER = Symbol('EMAIL_SENDER');

export interface EmailOtpMessage {
  email: string;
  purpose: OtpPurpose;
  code: string;
  expiresAt: Date;
}

export interface EmailSender {
  sendOtp(message: EmailOtpMessage): Promise<void>;
}
