import { Injectable, Logger } from '@nestjs/common';
import {
  extractProviderErrorDetail,
  isRecord,
  sanitizeForLog,
} from '../otp/otp-http';
import type { EmailOtpMessage, EmailSender } from './email-sender';
import {
  assertEmailConfig,
  DEFAULT_EMAIL_TIMEOUT_MS,
  EmailDeliveryError,
} from './smtp.email-sender';
import { buildEmailOtpTemplate } from './email-template';

export const RESEND_DEFAULT_API_URL = 'https://api.resend.com/emails';

export interface ResendFetchResponse {
  status?: number;
  ok?: boolean;
  text?: () => Promise<string>;
  json?: () => Promise<unknown>;
}

export type ResendFetch = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal: AbortSignal;
  },
) => Promise<ResendFetchResponse>;

export interface ResendEmailSenderOptions {
  apiKey: string;
  from: string;
  timeoutMs?: number;
  brandName?: string;
  apiUrl?: string;
  fetchImpl?: ResendFetch;
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || error.name === 'TimeoutError')
  );
}

@Injectable()
export class ResendEmailSender implements EmailSender {
  private readonly logger = new Logger('ResendEmailSender');
  private readonly apiKey: string;
  private readonly from: string;
  private readonly timeoutMs: number;
  private readonly brandName?: string;
  private readonly apiUrl: string;
  private readonly fetchImpl: ResendFetch;

  constructor(options: ResendEmailSenderOptions) {
    this.apiKey = assertEmailConfig(options.apiKey, 'RESEND_API_KEY', 'Resend');
    this.from = assertEmailConfig(options.from, 'EMAIL_FROM', 'Resend');
    const timeoutMs = options.timeoutMs ?? DEFAULT_EMAIL_TIMEOUT_MS;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new EmailDeliveryError('Email request timeout must be a positive number of milliseconds.');
    }
    this.timeoutMs = timeoutMs;
    this.brandName = options.brandName;
    this.apiUrl = options.apiUrl?.trim() || RESEND_DEFAULT_API_URL;
    this.fetchImpl = options.fetchImpl ?? (fetch as unknown as ResendFetch);
  }

  async sendOtp(message: EmailOtpMessage): Promise<void> {
    const template = buildEmailOtpTemplate({
      purpose: message.purpose,
      code: message.code,
      expiresAt: message.expiresAt,
      brandName: this.brandName,
    });
    const fromAddressMatch = /<([^>]+)>/.exec(this.from);
    const sensitive = [
      this.apiKey,
      message.code,
      message.email,
      message.email.trim().toLowerCase(),
      this.from,
      ...(fromAddressMatch ? [fromAddressMatch[1]] : []),
    ];
    const controller = new AbortController();
    let timedOut = false;
    let status: number | null = null;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);

    try {
      let response: ResendFetchResponse;
      try {
        response = await this.fetchImpl(this.apiUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            from: this.from,
            to: [message.email],
            subject: template.subject,
            html: template.html,
            text: template.text,
          }),
          signal: controller.signal,
        });
      } catch (error) {
        if (timedOut || controller.signal.aborted || isAbortError(error)) {
          throw new EmailDeliveryError(
            `Resend email request timed out after ${this.timeoutMs}ms.`,
          );
        }
        throw new EmailDeliveryError(
          `Resend email request failed: ${sanitizeForLog(error, sensitive)}`,
        );
      }

      let rawText = '';
      let payload: unknown = null;
      let invalidJson = false;
      try {
        if (typeof response.text === 'function') {
          rawText = await response.text();
          if (rawText.trim().length > 0) {
            try {
              payload = JSON.parse(rawText) as unknown;
            } catch {
              invalidJson = true;
            }
          }
        } else if (typeof response.json === 'function') {
          payload = await response.json();
          rawText = payload === null ? '' : JSON.stringify(payload);
        }
      } catch (error) {
        if (timedOut || controller.signal.aborted || isAbortError(error)) {
          throw new EmailDeliveryError(
            `Resend email request timed out after ${this.timeoutMs}ms.`,
          );
        }
        throw new EmailDeliveryError(
          `Resend email response could not be read: ${sanitizeForLog(error, sensitive)}`,
        );
      }

      status = typeof response.status === 'number' ? response.status : 0;
      const ok =
        typeof response.ok === 'boolean' ? response.ok : status >= 200 && status < 300;
      if (!ok) {
        const detail = extractProviderErrorDetail(payload, rawText, sensitive);
        throw new EmailDeliveryError(
          `Resend email provider returned HTTP ${status}: ${detail}`,
        );
      }
      if (invalidJson) {
        throw new EmailDeliveryError('Resend email provider returned an invalid JSON response.');
      }
      if (isRecord(payload) && Boolean(payload.error)) {
        const detail = extractProviderErrorDetail(payload, rawText, sensitive);
        throw new EmailDeliveryError(
          `Resend email provider rejected the request: ${detail}`,
        );
      }
      this.logger.log(`Email OTP accepted by resend purpose=${message.purpose}`);
    } catch (error) {
      const safe = sanitizeForLog(error, sensitive);
      this.logger.error(
        `Email OTP delivery failed via resend purpose=${message.purpose}${
          status !== null ? ` status=${status}` : ''
        }: ${safe}`,
      );
      if (error instanceof EmailDeliveryError) throw error;
      throw new EmailDeliveryError(`Resend email delivery failed: ${safe}`);
    } finally {
      clearTimeout(timer);
    }
  }
}
