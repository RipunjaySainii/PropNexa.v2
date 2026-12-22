import { Global, Logger, Module } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { ConsoleOtpSender } from './console.otp-sender';
import { Fast2SmsOtpSender } from './fast2sms.otp-sender';
import { Msg91OtpSender } from './msg91.otp-sender';
import { DEFAULT_OTP_HTTP_TIMEOUT_MS } from './otp-http';
import { OTP_SENDER, type OtpSender } from './otp-sender';
import { WhatsAppOtpSender } from './whatsapp.otp-sender';

const logger = new Logger('OtpModule');

function requireDriverEnv(
  value: string | undefined,
  envName: string,
  driver: string,
): string {
  const trimmed = value?.trim();
  if (!trimmed) {
    throw new Error(`OTP_DRIVER=${driver} requires ${envName}.`);
  }
  return trimmed;
}

export function createOtpSender(config: AppConfigService): OtpSender {
  const env = config.env;
  const timeoutMs = env.OTP_HTTP_TIMEOUT_MS ?? DEFAULT_OTP_HTTP_TIMEOUT_MS;

  switch (env.OTP_DRIVER) {
    case 'console': {
      if (env.NODE_ENV === 'production') {
        if (!env.ALLOW_CONSOLE_OTP) {
          throw new Error(
            'OTP_DRIVER=console is not allowed when NODE_ENV=production unless ALLOW_CONSOLE_OTP=true is explicitly set.',
          );
        }
        logger.warn(
          'SECURITY WARNING: OTP_DRIVER=console is enabled in production because ALLOW_CONSOLE_OTP=true. Plaintext OTP codes will be written to application logs. Disable this override immediately after staging verification.',
        );
      }
      return new ConsoleOtpSender();
    }
    case 'msg91':
      return new Msg91OtpSender({
        authKey: requireDriverEnv(env.MSG91_AUTH_KEY, 'MSG91_AUTH_KEY', 'msg91'),
        templateId: requireDriverEnv(env.MSG91_TEMPLATE_ID, 'MSG91_TEMPLATE_ID', 'msg91'),
        apiUrl: env.MSG91_API_URL,
        timeoutMs,
      });
    case 'fast2sms':
      return new Fast2SmsOtpSender({
        apiKey: requireDriverEnv(env.FAST2SMS_API_KEY, 'FAST2SMS_API_KEY', 'fast2sms'),
        apiUrl: env.FAST2SMS_API_URL,
        timeoutMs,
      });
    case 'whatsapp':
      return new WhatsAppOtpSender({
        accessToken: requireDriverEnv(
          env.WHATSAPP_ACCESS_TOKEN,
          'WHATSAPP_ACCESS_TOKEN',
          'whatsapp',
        ),
        phoneNumberId: requireDriverEnv(
          env.WHATSAPP_PHONE_NUMBER_ID,
          'WHATSAPP_PHONE_NUMBER_ID',
          'whatsapp',
        ),
        templateName: requireDriverEnv(
          env.WHATSAPP_TEMPLATE_NAME,
          'WHATSAPP_TEMPLATE_NAME',
          'whatsapp',
        ),
        templateLanguage: env.WHATSAPP_TEMPLATE_LANGUAGE,
        apiVersion: env.WHATSAPP_API_VERSION,
        apiUrl: env.WHATSAPP_API_URL,
        timeoutMs,
      });
    default:
      throw new Error(`Unsupported OTP_DRIVER: ${String(env.OTP_DRIVER)}`);
  }
}

@Global()
@Module({
  providers: [
    {
      provide: OTP_SENDER,
      inject: [AppConfigService],
      useFactory: createOtpSender,
    },
  ],
  exports: [OTP_SENDER],
})
export class OtpModule {}
