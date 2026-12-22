import { Injectable, Logger } from '@nestjs/common';
import type { OtpMessage, OtpSender } from './otp-sender';
import {
  assertNonEmptyConfig,
  buildHttpError,
  DEFAULT_OTP_HTTP_TIMEOUT_MS,
  extractProviderErrorDetail,
  isRecord,
  MSG91_DEFAULT_API_URL,
  OtpDeliveryError,
  postOtpJson,
  sanitizeForLog,
  toE164Digits,
  type OtpFetch,
} from './otp-http';

export interface Msg91OtpSenderOptions {
  authKey: string;
  templateId: string;
  apiUrl?: string;
  timeoutMs?: number;
  fetchImpl?: OtpFetch;
}

@Injectable()
export class Msg91OtpSender implements OtpSender {
  private readonly logger = new Logger('Msg91OtpSender');
  private readonly authKey: string;
  private readonly templateId: string;
  private readonly apiUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl?: OtpFetch;

  constructor(options: Msg91OtpSenderOptions) {
    this.authKey = assertNonEmptyConfig(options.authKey, 'MSG91_AUTH_KEY', 'MSG91');
    this.templateId = assertNonEmptyConfig(options.templateId, 'MSG91_TEMPLATE_ID', 'MSG91');
    this.apiUrl = options.apiUrl?.trim() || MSG91_DEFAULT_API_URL;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_OTP_HTTP_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl;
  }

  async sendOtp(message: OtpMessage): Promise<void> {
    const sensitive = [
      this.authKey,
      message.code,
      message.phoneE164,
      message.phoneE164.replace(/^\+/, ''),
    ];
    let status: number | null = null;
    try {
      const mobile = toE164Digits(message.phoneE164);
      const response = await postOtpJson({
        provider: 'MSG91',
        url: this.apiUrl,
        headers: {
          authkey: this.authKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: {
          template_id: this.templateId,
          short_url: '0',
          recipients: [{ mobiles: mobile, OTP: message.code }],
        },
        timeoutMs: this.timeoutMs,
        fetchImpl: this.fetchImpl,
        sensitiveValues: sensitive,
      });
      status = response.status;

      if (!response.ok) {
        throw buildHttpError('MSG91', response, sensitive);
      }
      if (response.invalidJson) {
        throw new OtpDeliveryError('MSG91 OTP provider returned an invalid JSON response.');
      }
      if (isRecord(response.payload)) {
        const payload = response.payload;
        const type = typeof payload.type === 'string' ? payload.type.toLowerCase() : null;
        const statusField =
          typeof payload.status === 'string' ? payload.status.toLowerCase() : null;
        const errors = payload.errors;
        const hasErrors = Array.isArray(errors) ? errors.length > 0 : Boolean(errors);
        const rejected =
          (type !== null && type !== 'success') ||
          hasErrors ||
          payload.success === false ||
          statusField === 'error' ||
          statusField === 'failed' ||
          statusField === 'failure';
        if (rejected) {
          const detail = extractProviderErrorDetail(payload, response.rawText, sensitive);
          throw new OtpDeliveryError(
            `MSG91 OTP provider rejected the request (HTTP ${response.status}): ${detail}`,
          );
        }
      }
      this.logger.log(`OTP accepted by msg91 purpose=${message.purpose}`);
    } catch (error) {
      const safe = sanitizeForLog(error, sensitive);
      this.logger.error(
        `OTP delivery failed via msg91 purpose=${message.purpose}${
          status !== null ? ` status=${status}` : ''
        }: ${safe}`,
      );
      if (error instanceof OtpDeliveryError) throw error;
      throw new OtpDeliveryError(`MSG91 OTP delivery failed: ${safe}`);
    }
  }
}
