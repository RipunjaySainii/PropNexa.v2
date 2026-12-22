import { Injectable, Logger } from '@nestjs/common';
import type { OtpMessage, OtpSender } from './otp-sender';
import {
  assertNonEmptyConfig,
  buildHttpError,
  DEFAULT_OTP_HTTP_TIMEOUT_MS,
  extractProviderErrorDetail,
  isRecord,
  OtpDeliveryError,
  postOtpJson,
  sanitizeForLog,
  toE164Digits,
  WHATSAPP_DEFAULT_API_VERSION,
  WHATSAPP_DEFAULT_TEMPLATE_LANGUAGE,
  type OtpFetch,
} from './otp-http';

export interface WhatsAppOtpSenderOptions {
  accessToken: string;
  phoneNumberId: string;
  templateName: string;
  templateLanguage?: string;
  apiVersion?: string;
  apiUrl?: string;
  timeoutMs?: number;
  fetchImpl?: OtpFetch;
}

@Injectable()
export class WhatsAppOtpSender implements OtpSender {
  private readonly logger = new Logger('WhatsAppOtpSender');
  private readonly accessToken: string;
  private readonly phoneNumberId: string;
  private readonly templateName: string;
  private readonly templateLanguage: string;
  private readonly apiUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl?: OtpFetch;

  constructor(options: WhatsAppOtpSenderOptions) {
    this.accessToken = assertNonEmptyConfig(
      options.accessToken,
      'WHATSAPP_ACCESS_TOKEN',
      'WhatsApp',
    );
    this.phoneNumberId = assertNonEmptyConfig(
      options.phoneNumberId,
      'WHATSAPP_PHONE_NUMBER_ID',
      'WhatsApp',
    );
    this.templateName = assertNonEmptyConfig(
      options.templateName,
      'WHATSAPP_TEMPLATE_NAME',
      'WhatsApp',
    );
    this.templateLanguage =
      options.templateLanguage?.trim() || WHATSAPP_DEFAULT_TEMPLATE_LANGUAGE;
    const apiVersion = options.apiVersion?.trim() || WHATSAPP_DEFAULT_API_VERSION;
    this.apiUrl =
      options.apiUrl?.trim() ||
      `https://graph.facebook.com/${apiVersion}/${this.phoneNumberId}/messages`;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_OTP_HTTP_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl;
  }

  async sendOtp(message: OtpMessage): Promise<void> {
    const sensitive = [
      this.accessToken,
      message.code,
      message.phoneE164,
      message.phoneE164.replace(/^\+/, ''),
    ];
    let status: number | null = null;
    try {
      const recipient = toE164Digits(message.phoneE164);
      const response = await postOtpJson({
        provider: 'WhatsApp',
        url: this.apiUrl,
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: recipient,
          type: 'template',
          template: {
            name: this.templateName,
            language: { code: this.templateLanguage },
            components: [
              {
                type: 'body',
                parameters: [{ type: 'text', text: message.code }],
              },
            ],
          },
        },
        timeoutMs: this.timeoutMs,
        fetchImpl: this.fetchImpl,
        sensitiveValues: sensitive,
      });
      status = response.status;

      if (!response.ok) {
        throw buildHttpError('WhatsApp', response, sensitive);
      }
      if (response.invalidJson) {
        throw new OtpDeliveryError('WhatsApp OTP provider returned an invalid JSON response.');
      }
      if (isRecord(response.payload)) {
        const payload = response.payload;
        const hasError =
          Boolean(payload.error) ||
          payload.success === false ||
          (isRecord(payload.error) && Object.keys(payload.error).length > 0);
        if (hasError) {
          const detail = extractProviderErrorDetail(payload, response.rawText, sensitive);
          throw new OtpDeliveryError(
            `WhatsApp OTP provider rejected the request (HTTP ${response.status}): ${detail}`,
          );
        }
      }
      this.logger.log(`OTP accepted by whatsapp purpose=${message.purpose}`);
    } catch (error) {
      const safe = sanitizeForLog(error, sensitive);
      this.logger.error(
        `OTP delivery failed via whatsapp purpose=${message.purpose}${
          status !== null ? ` status=${status}` : ''
        }: ${safe}`,
      );
      if (error instanceof OtpDeliveryError) throw error;
      throw new OtpDeliveryError(`WhatsApp OTP delivery failed: ${safe}`);
    }
  }
}
