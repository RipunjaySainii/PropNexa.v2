import { Injectable, Logger } from '@nestjs/common';
import type { EmailOtpMessage, EmailSender } from './email-sender';

@Injectable()
export class ConsoleEmailSender implements EmailSender {
  private readonly logger = new Logger('ConsoleEmailSender');

  async sendOtp(message: EmailOtpMessage): Promise<void> {
    this.logger.log(
      `[DEV EMAIL OTP] purpose=${message.purpose} email=${message.email} code=${message.code} expiresAt=${message.expiresAt.toISOString()}`,
    );
  }
}
