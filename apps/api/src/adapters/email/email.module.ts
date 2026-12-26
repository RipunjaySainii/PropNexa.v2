import { Global, Logger, Module } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { ConsoleEmailSender } from './console.email-sender';
import { EMAIL_SENDER, type EmailSender } from './email-sender';
import { ResendEmailSender } from './resend.email-sender';
import { DEFAULT_EMAIL_TIMEOUT_MS, SmtpEmailSender } from './smtp.email-sender';

const logger = new Logger('EmailModule');

function requireDriverEnv(
  value: string | undefined,
  envName: string,
  driver: string,
): string {
  const trimmed = value?.trim();
  if (!trimmed) {
    throw new Error(`EMAIL_DRIVER=${driver} requires ${envName}.`);
  }
  return trimmed;
}

export function createEmailSender(config: AppConfigService): EmailSender {
  const env = config.env;
  const timeoutMs = env.EMAIL_TIMEOUT_MS ?? DEFAULT_EMAIL_TIMEOUT_MS;

  switch (env.EMAIL_DRIVER) {
    case 'console': {
      if (env.NODE_ENV === 'production') {
        if (!env.ALLOW_CONSOLE_OTP) {
          throw new Error(
            'EMAIL_DRIVER=console is not allowed when NODE_ENV=production unless ALLOW_CONSOLE_OTP=true is explicitly set.',
          );
        }
        logger.warn(
          'SECURITY WARNING: EMAIL_DRIVER=console is enabled in production because ALLOW_CONSOLE_OTP=true. Plaintext email OTP codes will be written to application logs. Disable this override immediately after staging verification.',
        );
      }
      return new ConsoleEmailSender();
    }
    case 'smtp': {
      const port = env.SMTP_PORT ?? 465;
      return new SmtpEmailSender({
        host: requireDriverEnv(env.SMTP_HOST, 'SMTP_HOST', 'smtp'),
        port,
        secure: env.SMTP_SECURE ?? port === 465,
        user: requireDriverEnv(env.SMTP_USER, 'SMTP_USER', 'smtp'),
        pass: requireDriverEnv(env.SMTP_PASS, 'SMTP_PASS', 'smtp'),
        from: requireDriverEnv(env.EMAIL_FROM, 'EMAIL_FROM', 'smtp'),
        timeoutMs,
        brandName: config.brandName,
      });
    }
    case 'resend':
      return new ResendEmailSender({
        apiKey: requireDriverEnv(env.RESEND_API_KEY, 'RESEND_API_KEY', 'resend'),
        from: requireDriverEnv(env.EMAIL_FROM, 'EMAIL_FROM', 'resend'),
        timeoutMs,
        brandName: config.brandName,
      });
    default:
      throw new Error(`Unsupported EMAIL_DRIVER: ${String(env.EMAIL_DRIVER)}`);
  }
}

@Global()
@Module({
  providers: [
    {
      provide: EMAIL_SENDER,
      inject: [AppConfigService],
      useFactory: createEmailSender,
    },
  ],
  exports: [EMAIL_SENDER],
})
export class EmailModule {}
