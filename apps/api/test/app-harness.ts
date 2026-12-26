import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { OtpPurpose } from '@propnexa/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import {
  EMAIL_SENDER,
  type EmailOtpMessage,
  type EmailSender,
} from '../src/adapters/email/email-sender';
import { OTP_SENDER, type OtpMessage, type OtpSender } from '../src/adapters/otp/otp-sender';

export class CapturingOtpSender implements OtpSender {
  readonly messages: OtpMessage[] = [];

  async sendOtp(message: OtpMessage): Promise<void> {
    this.messages.push(message);
  }

  latestCode(phoneE164: string, purpose: OtpPurpose): string {
    const match = [...this.messages]
      .reverse()
      .find((message) => message.phoneE164 === phoneE164 && message.purpose === purpose);
    if (!match) {
      throw new Error(`No captured OTP for ${phoneE164} (${purpose})`);
    }
    return match.code;
  }

  clear(): void {
    this.messages.length = 0;
  }
}

export class CapturingEmailSender implements EmailSender {
  readonly messages: EmailOtpMessage[] = [];

  async sendOtp(message: EmailOtpMessage): Promise<void> {
    this.messages.push(message);
  }

  latestCode(email: string, purpose: OtpPurpose): string {
    const normalized = email.trim().toLowerCase();
    const match = [...this.messages]
      .reverse()
      .find(
        (message) =>
          message.email.trim().toLowerCase() === normalized && message.purpose === purpose,
      );
    if (!match) {
      throw new Error(`No captured email OTP for ${email} (${purpose})`);
    }
    return match.code;
  }

  clear(): void {
    this.messages.length = 0;
  }
}

export interface TestHarness {
  app: INestApplication;
  otp: CapturingOtpSender;
  email: CapturingEmailSender;
  close: () => Promise<void>;
}

export async function createTestApp(): Promise<TestHarness> {
  const otp = new CapturingOtpSender();
  const email = new CapturingEmailSender();
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(OTP_SENDER)
    .useValue(otp)
    .overrideProvider(EMAIL_SENDER)
    .useValue(email)
    .compile();

  const app = moduleRef.createNestApplication({ logger: false });
  configureApp(app);
  await app.init();
  return {
    app,
    otp,
    email,
    close: async () => {
      await app.close();
    },
  };
}

export function extractRefreshCookie(setCookieHeader: string | string[] | undefined): string {
  const cookies = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const cookie = cookies.find((value) => value.startsWith('pnx_refresh='));
  if (!cookie) throw new Error('Refresh cookie was not set');
  return cookie;
}

export function refreshTokenFromSetCookie(setCookieHeader: string | string[] | undefined): string {
  const cookie = extractRefreshCookie(setCookieHeader);
  const pair = cookie.split(';')[0];
  return pair.slice('pnx_refresh='.length);
}
