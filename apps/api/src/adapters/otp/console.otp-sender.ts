import { Injectable, Logger } from '@nestjs/common';
import type { OtpMessage, OtpSender } from './otp-sender';

@Injectable()
export class ConsoleOtpSender implements OtpSender {
  private readonly logger = new Logger('ConsoleOtpSender');

  async sendOtp(message: OtpMessage): Promise<void> {
    this.logger.log(
      `[DEV OTP] purpose=${message.purpose} phone=${message.phoneE164} code=${message.code} expiresAt=${message.expiresAt.toISOString()}`,
    );
  }
}
