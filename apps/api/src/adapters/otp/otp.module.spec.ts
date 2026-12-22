import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfigService } from '../../config/app-config.service';
import type { AppEnv } from '../../config/env';
import { ConsoleOtpSender } from './console.otp-sender';
import { Fast2SmsOtpSender } from './fast2sms.otp-sender';
import { Msg91OtpSender } from './msg91.otp-sender';
import { createOtpSender } from './otp.module';
import { WhatsAppOtpSender } from './whatsapp.otp-sender';

function fakeConfig(env: Partial<AppEnv>): AppConfigService {
  return {
    env: {
      NODE_ENV: 'development',
      OTP_DRIVER: 'console',
      ALLOW_CONSOLE_OTP: false,
      OTP_HTTP_TIMEOUT_MS: 10000,
      ...env,
    },
  } as unknown as AppConfigService;
}

describe('OTP sender factory', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('creates ConsoleOtpSender in development and test', () => {
    expect(createOtpSender(fakeConfig({ NODE_ENV: 'development' }))).toBeInstanceOf(
      ConsoleOtpSender,
    );
    expect(createOtpSender(fakeConfig({ NODE_ENV: 'test' }))).toBeInstanceOf(ConsoleOtpSender);
  });

  it('refuses ConsoleOtpSender in production unless ALLOW_CONSOLE_OTP=true', () => {
    expect(() => createOtpSender(fakeConfig({ NODE_ENV: 'production' }))).toThrow(
      /ALLOW_CONSOLE_OTP=true/,
    );
  });

  it('allows ConsoleOtpSender in production with ALLOW_CONSOLE_OTP=true and logs a loud warning', () => {
    const warnSpy = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const sender = createOtpSender(
      fakeConfig({
        NODE_ENV: 'production',
        ALLOW_CONSOLE_OTP: true,
      }),
    );
    expect(sender).toBeInstanceOf(ConsoleOtpSender);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(String(warnSpy.mock.calls[0][0])).toMatch(/SECURITY WARNING/);
    expect(String(warnSpy.mock.calls[0][0])).toMatch(/ALLOW_CONSOLE_OTP=true/);
  });

  it('creates Msg91OtpSender when configured and validates required env', () => {
    expect(() => createOtpSender(fakeConfig({ OTP_DRIVER: 'msg91' }))).toThrow(
      /MSG91_AUTH_KEY/,
    );
    expect(() =>
      createOtpSender(fakeConfig({ OTP_DRIVER: 'msg91', MSG91_AUTH_KEY: 'key' })),
    ).toThrow(/MSG91_TEMPLATE_ID/);
    expect(
      createOtpSender(
        fakeConfig({
          OTP_DRIVER: 'msg91',
          MSG91_AUTH_KEY: 'key',
          MSG91_TEMPLATE_ID: 'template',
        }),
      ),
    ).toBeInstanceOf(Msg91OtpSender);
  });

  it('creates Fast2SmsOtpSender when configured and validates required env', () => {
    expect(() => createOtpSender(fakeConfig({ OTP_DRIVER: 'fast2sms' }))).toThrow(
      /FAST2SMS_API_KEY/,
    );
    expect(
      createOtpSender(fakeConfig({ OTP_DRIVER: 'fast2sms', FAST2SMS_API_KEY: 'key' })),
    ).toBeInstanceOf(Fast2SmsOtpSender);
  });

  it('creates WhatsAppOtpSender when configured and validates required env', () => {
    expect(() => createOtpSender(fakeConfig({ OTP_DRIVER: 'whatsapp' }))).toThrow(
      /WHATSAPP_ACCESS_TOKEN/,
    );
    expect(() =>
      createOtpSender(fakeConfig({ OTP_DRIVER: 'whatsapp', WHATSAPP_ACCESS_TOKEN: 'token' })),
    ).toThrow(/WHATSAPP_PHONE_NUMBER_ID/);
    expect(() =>
      createOtpSender(
        fakeConfig({
          OTP_DRIVER: 'whatsapp',
          WHATSAPP_ACCESS_TOKEN: 'token',
          WHATSAPP_PHONE_NUMBER_ID: 'phone-id',
        }),
      ),
    ).toThrow(/WHATSAPP_TEMPLATE_NAME/);
    expect(
      createOtpSender(
        fakeConfig({
          OTP_DRIVER: 'whatsapp',
          WHATSAPP_ACCESS_TOKEN: 'token',
          WHATSAPP_PHONE_NUMBER_ID: 'phone-id',
          WHATSAPP_TEMPLATE_NAME: 'otp_template',
        }),
      ),
    ).toBeInstanceOf(WhatsAppOtpSender);
  });

  it('rejects unsupported drivers at the factory boundary', () => {
    expect(() =>
      createOtpSender(fakeConfig({ OTP_DRIVER: 'twilio' as AppEnv['OTP_DRIVER'] })),
    ).toThrow(/Unsupported OTP_DRIVER/);
  });
});
