import { Injectable, Logger } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { sanitizeForLog } from '../otp/otp-http';
import type { EmailOtpMessage, EmailSender } from './email-sender';
import { buildEmailOtpTemplate } from './email-template';

export const DEFAULT_EMAIL_TIMEOUT_MS = 10_000;

export interface SmtpTransportConfig {
  host: string;
  port: number;
  secure: boolean;
  auth: {
    user: string;
    pass: string;
  };
  connectionTimeout: number;
  greetingTimeout: number;
  socketTimeout: number;
}

export interface SmtpMailMessage {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface SmtpTransporter {
  sendMail(message: SmtpMailMessage): Promise<unknown>;
}

export type SmtpTransportFactory = (config: SmtpTransportConfig) => SmtpTransporter;

export interface SmtpEmailSenderOptions {
  host: string;
  port: number;
  secure?: boolean;
  user: string;
  pass: string;
  from: string;
  timeoutMs?: number;
  brandName?: string;
  createTransport?: SmtpTransportFactory;
}

export class EmailDeliveryError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'EmailDeliveryError';
  }
}

export function assertEmailConfig(
  value: string | undefined,
  envName: string,
  provider: string,
): string {
  const trimmed = value?.trim();
  if (!trimmed) {
    throw new EmailDeliveryError(`${provider} email sender requires ${envName}.`);
  }
  return trimmed;
}

function assertEmailTimeout(value: number | undefined): number {
  const timeoutMs = value ?? DEFAULT_EMAIL_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new EmailDeliveryError('Email request timeout must be a positive number of milliseconds.');
  }
  return timeoutMs;
}

@Injectable()
export class SmtpEmailSender implements EmailSender {
  private readonly logger = new Logger('SmtpEmailSender');
  private readonly host: string;
  private readonly port: number;
  private readonly secure: boolean;
  private readonly user: string;
  private readonly pass: string;
  private readonly from: string;
  private readonly timeoutMs: number;
  private readonly brandName?: string;
  private readonly transporter: SmtpTransporter;

  constructor(options: SmtpEmailSenderOptions) {
    this.host = assertEmailConfig(options.host, 'SMTP_HOST', 'SMTP');
    this.port = options.port;
    if (!Number.isInteger(this.port) || this.port <= 0 || this.port > 65535) {
      throw new EmailDeliveryError('SMTP email sender requires a valid SMTP_PORT.');
    }
    this.secure = options.secure ?? this.port === 465;
    this.user = assertEmailConfig(options.user, 'SMTP_USER', 'SMTP');
    this.pass = assertEmailConfig(options.pass, 'SMTP_PASS', 'SMTP');
    this.from = assertEmailConfig(options.from, 'EMAIL_FROM', 'SMTP');
    this.timeoutMs = assertEmailTimeout(options.timeoutMs);
    this.brandName = options.brandName;
    const factory: SmtpTransportFactory =
      options.createTransport ??
      ((config) => nodemailer.createTransport(config) as unknown as SmtpTransporter);
    this.transporter = factory({
      host: this.host,
      port: this.port,
      secure: this.secure,
      auth: { user: this.user, pass: this.pass },
      connectionTimeout: this.timeoutMs,
      greetingTimeout: this.timeoutMs,
      socketTimeout: this.timeoutMs,
    });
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
      this.pass,
      this.user,
      message.code,
      message.email,
      message.email.trim().toLowerCase(),
      this.from,
      ...(fromAddressMatch ? [fromAddressMatch[1]] : []),
    ];
    try {
      await this.transporter.sendMail({
        from: this.from,
        to: message.email,
        subject: template.subject,
        text: template.text,
        html: template.html,
      });
      this.logger.log(`Email OTP accepted by smtp purpose=${message.purpose}`);
    } catch (error) {
      const safe = sanitizeForLog(error, sensitive);
      this.logger.error(
        `Email OTP delivery failed via smtp purpose=${message.purpose}: ${safe}`,
      );
      throw new EmailDeliveryError(`SMTP email delivery failed: ${safe}`);
    }
  }
}
