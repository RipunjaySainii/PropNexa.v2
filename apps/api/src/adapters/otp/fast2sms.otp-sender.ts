import { Injectable, Logger } from '@nestjs/common';
import type { OtpMessage, OtpSender } from './otp-sender';
import {
  assertNonEmptyConfig,
  buildHttpError,
  DEFAULT_OTP_HTTP_TIMEOUT_MS,
  extractProviderErrorDetail,
  FAST2SMS_DEFAULT_API_URL,
  isRecord,
  OtpDeliveryError,
  postOtpJson,
  sanitizeForLog,
  toE164Digits,
  type OtpFetch,
} from './otp-http';

export interface Fast2SmsOtpSenderOptions {
  apiKey: string;
  apiUrl?: string;
  timeoutMs?: number;
  fetchImpl?: OtpFetch;
}

function toFast2SmsNumber(phoneE164: string): string {
  const digits = toE164Digits(phoneE164);
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  return digits;
}

@Injectable()
export class Fast2SmsOtpSender implements OtpSender {
  private readonly logger = new Logger('Fast2SmsOtpSender');
  private readonly apiKey: string;
  private readonly apiUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl?: OtpFetch;

  constructor(options: Fast2SmsOtpSenderOptions) {
    this.apiKey = assertNonEmptyConfig(options.apiKey, 'FAST2SMS_API_KEY', 'Fast2SMS');
    this.apiUrl = options.apiUrl?.trim() || FAST2SMS_DEFAULT_API_URL;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_OTP_HTTP_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl;
  }

  async sendOtp(message: OtpMessage): Promise<void> {
    const sensitive = [
      this.apiKey,
      message.code,
      message.phoneE164,
      message.phoneE164.replace(/^\+/, ''),
    ];
    let status: number | null = null;
    try {
      const numbers = toFast2SmsNumber(message.phoneE164);
      const response = await postOtpJson({
        provider: 'Fast2SMS',
        url: this.apiUrl,
        headers: {
          authorization: this.apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: {
          route: 'otp',
          variables_values: message.code,
          numbers,
          flash: 0,
        },
        timeoutMs: this.timeoutMs,
        fetchImpl: this.fetchImpl,
        sensitiveValues: sensitive,
      });
      status = response.status;

      if (!response.ok) {
        throw buildHttpError('Fast2SMS', response, sensitive);
      }
      if (response.invalidJson) {
        throw new OtpDeliveryError('Fast2SMS OTP provider returned an invalid JSON response.');
      }
      if (isRecord(response.payload)) {
        const payload = response.payload;
        const hasReturnFlag = Object.prototype.hasOwnProperty.call(payload, 'return');
        const rejected =
          (hasReturnFlag && payload.return !== true) ||
          payload.success === false ||
          Boolean(payload.error);
        if (rejected) {
          const detail = extractProviderErrorDetail(payload, response.rawText, sensitive);
          throw new OtpDeliveryError(
            `Fast2SMS OTP provider rejected the request (HTTP ${response.status}): ${detail}`,
          );
        }
      }
      this.logger.log(`OTP accepted by fast2sms purpose=${message.purpose}`);
    } catch (error) {
      const safe = sanitizeForLog(error, sensitive);
      this.logger.error(
        `OTP delivery failed via fast2sms purpose=${message.purpose}${
          status !== null ? ` status=${status}` : ''
        }: ${safe}`,
      );
      if (error instanceof OtpDeliveryError) throw error;
      throw new OtpDeliveryError(`Fast2SMS OTP delivery failed: ${safe}`);
    }
  }
}
