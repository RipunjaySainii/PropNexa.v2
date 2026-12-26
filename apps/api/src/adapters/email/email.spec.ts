import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfigService } from '../../config/app-config.service';
import { ConsoleEmailSender } from './console.email-sender';
import { buildEmailOtpTemplate } from './email-template';
import { createEmailSender } from './email.module';
import type { EmailOtpMessage } from './email-sender';
import { ResendEmailSender, type ResendFetch } from './resend.email-sender';
import { EmailDeliveryError, SmtpEmailSender } from './smtp.email-sender';

const { createTransportMock } = vi.hoisted(() => ({
  createTransportMock: vi.fn(),
}));

vi.mock('nodemailer', () => ({
  default: { createTransport: createTransportMock },
}));

const EMAIL = 'partner.one@example.com';
const CODE = '654321';
const SMTP_PASS = 'smtp-super-secret-password';
const SMTP_USER = 'smtp-user@dealkarta.com';
const EMAIL_FROM = 'DealKarta <otp@dealkarta.com>';
const RESEND_KEY = 're_super_secret_api_key';
const MESSAGE: EmailOtpMessage = {
  email: EMAIL,
  purpose: 'SIGNUP',
  code: CODE,
  expiresAt: new Date('2026-01-01T00:10:00.000Z'),
};

function fakeConfig(overrides: Record<string, unknown> = {}): AppConfigService {
  return {
    env: {
      EMAIL_DRIVER: 'console',
      NODE_ENV: 'production',
      ALLOW_CONSOLE_OTP: false,
      EMAIL_TIMEOUT_MS: 10_000,
      SMTP_HOST: 'smtp.zoho.in',
      SMTP_PORT: 465,
      SMTP_SECURE: true,
      SMTP_USER,
      SMTP_PASS,
      EMAIL_FROM,
      RESEND_API_KEY: RESEND_KEY,
      ...overrides,
    },
    brandName: 'DealKarta',
  } as unknown as AppConfigService;
}

describe('Email OTP template', () => {
  it('renders code, purpose, expiry minutes, ignore notice, and no external images', () => {
    const template = buildEmailOtpTemplate({
      purpose: 'LOGIN',
      code: CODE,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      brandName: 'DealKarta',
    });
    expect(template.subject).toContain('DealKarta');
    expect(template.text).toContain(CODE);
    expect(template.text).toContain('expires in 10 minutes');
    expect(template.text).toContain('If you did not request this code');
    expect(template.html).toContain(CODE);
    expect(template.html).toContain('expires in 10 minutes');
    expect(template.html).toContain('If you did not request this code');
    expect(template.html).toContain('tabular-nums');
    expect(template.html).not.toMatch(/<img\b/i);
    expect(template.html).not.toMatch(/https?:\/\//i);
  });
});

describe('ConsoleEmailSender', () => {
  it('logs the development OTP format with purpose, email, code, and expiry', async () => {
    const logSpy = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    try {
      await new ConsoleEmailSender().sendOtp(MESSAGE);
      const logs = logSpy.mock.calls.flat().join(' ');
      expect(logs).toContain('[DEV EMAIL OTP]');
      expect(logs).toContain('purpose=SIGNUP');
      expect(logs).toContain(`email=${EMAIL}`);
      expect(logs).toContain(`code=${CODE}`);
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe('SmtpEmailSender', () => {
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    createTransportMock.mockReset();
    logSpy = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    errorSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends through mocked nodemailer with timeouts and never logs the OTP, email, or password', async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: 'smtp-1' });
    createTransportMock.mockReturnValue({ sendMail });
    const sender = new SmtpEmailSender({
      host: 'smtp.zoho.in',
      port: 465,
      secure: true,
      user: SMTP_USER,
      pass: SMTP_PASS,
      from: EMAIL_FROM,
      timeoutMs: 5_000,
      brandName: 'DealKarta',
    });

    await expect(sender.sendOtp(MESSAGE)).resolves.toBeUndefined();
    expect(createTransportMock).toHaveBeenCalledWith({
      host: 'smtp.zoho.in',
      port: 465,
      secure: true,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
      connectionTimeout: 5_000,
      greetingTimeout: 5_000,
      socketTimeout: 5_000,
    });
    expect(sendMail).toHaveBeenCalledTimes(1);
    const mail = sendMail.mock.calls[0]?.[0] as {
      from: string;
      to: string;
      subject: string;
      text: string;
      html: string;
    };
    expect(mail.from).toBe(EMAIL_FROM);
    expect(mail.to).toBe(EMAIL);
    expect(mail.subject).toContain('DealKarta');
    expect(mail.text).toContain(CODE);
    expect(mail.html).toContain(CODE);

    const logs = [...logSpy.mock.calls, ...errorSpy.mock.calls].flat().join(' ');
    expect(logs).not.toContain(CODE);
    expect(logs).not.toContain(EMAIL);
    expect(logs).not.toContain(SMTP_PASS);
    expect(logs).not.toContain(SMTP_USER);
  });

  it('redacts secrets, OTP, and emails from thrown and logged SMTP errors', async () => {
    const sendMail = vi
      .fn()
      .mockRejectedValue(
        new Error(
          `535 auth failed for ${SMTP_USER} password=${SMTP_PASS} to=${EMAIL} code=${CODE}`,
        ),
      );
    createTransportMock.mockReturnValue({ sendMail });
    const sender = new SmtpEmailSender({
      host: 'smtp.zoho.in',
      port: 587,
      secure: false,
      user: SMTP_USER,
      pass: SMTP_PASS,
      from: EMAIL_FROM,
    });

    let caught: Error | null = null;
    try {
      await sender.sendOtp(MESSAGE);
    } catch (error) {
      caught = error as Error;
    }
    expect(caught).toBeInstanceOf(EmailDeliveryError);
    expect(caught?.message).toContain('535 auth failed');
    expect(caught?.message).toContain('[REDACTED]');
    expect(caught?.message).not.toContain(CODE);
    expect(caught?.message).not.toContain(EMAIL);
    expect(caught?.message).not.toContain(SMTP_PASS);
    expect(caught?.message).not.toContain(SMTP_USER);

    const logs = [...logSpy.mock.calls, ...errorSpy.mock.calls].flat().join(' ');
    expect(logs).toContain('Email OTP delivery failed via smtp');
    expect(logs).not.toContain(CODE);
    expect(logs).not.toContain(EMAIL);
    expect(logs).not.toContain(SMTP_PASS);
    expect(logs).not.toContain(SMTP_USER);
  });

  it('validates required SMTP configuration', () => {
    expect(
      () =>
        new SmtpEmailSender({
          host: '',
          port: 465,
          user: SMTP_USER,
          pass: SMTP_PASS,
          from: EMAIL_FROM,
        }),
    ).toThrow(/SMTP_HOST/);
    expect(
      () =>
        new SmtpEmailSender({
          host: 'smtp.zoho.in',
          port: 465,
          user: '',
          pass: SMTP_PASS,
          from: EMAIL_FROM,
        }),
    ).toThrow(/SMTP_USER/);
    expect(
      () =>
        new SmtpEmailSender({
          host: 'smtp.zoho.in',
          port: 465,
          user: SMTP_USER,
          pass: '',
          from: EMAIL_FROM,
        }),
    ).toThrow(/SMTP_PASS/);
    expect(
      () =>
        new SmtpEmailSender({
          host: 'smtp.zoho.in',
          port: 465,
          user: SMTP_USER,
          pass: SMTP_PASS,
          from: '',
        }),
    ).toThrow(/EMAIL_FROM/);
  });
});

describe('ResendEmailSender', () => {
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logSpy = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    errorSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('posts to Resend with abort timeout and clears the timer, without logging secrets or OTP', async () => {
    const clearTimeoutSpy = vi.spyOn(global, 'clearTimeout');
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ id: 'email_123' }),
    }));
    const sender = new ResendEmailSender({
      apiKey: RESEND_KEY,
      from: EMAIL_FROM,
      timeoutMs: 5_000,
      brandName: 'DealKarta',
      fetchImpl: fetchMock as unknown as ResendFetch,
    });

    await expect(sender.sendOtp(MESSAGE)).resolves.toBeUndefined();
    expect(clearTimeoutSpy).toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      {
        method: string;
        headers: Record<string, string>;
        body: string;
        signal: AbortSignal;
      },
    ];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe(`Bearer ${RESEND_KEY}`);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const body = JSON.parse(init.body) as {
      from: string;
      to: string[];
      subject: string;
      html: string;
      text: string;
    };
    expect(body.from).toBe(EMAIL_FROM);
    expect(body.to).toEqual([EMAIL]);
    expect(body.text).toContain(CODE);
    expect(body.html).toContain(CODE);

    const logs = [...logSpy.mock.calls, ...errorSpy.mock.calls].flat().join(' ');
    expect(logs).not.toContain(CODE);
    expect(logs).not.toContain(EMAIL);
    expect(logs).not.toContain(RESEND_KEY);
  });

  it('aborts requests that exceed the configured timeout and clears the timer', async () => {
    const clearTimeoutSpy = vi.spyOn(global, 'clearTimeout');
    const fetchImpl: ResendFetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () =>
          reject(Object.assign(new Error(`aborted ${EMAIL} ${CODE}`), { name: 'AbortError' })),
        );
      });
    const sender = new ResendEmailSender({
      apiKey: RESEND_KEY,
      from: EMAIL_FROM,
      timeoutMs: 10,
      fetchImpl,
    });

    let caught: Error | null = null;
    try {
      await sender.sendOtp(MESSAGE);
    } catch (error) {
      caught = error as Error;
    }
    expect(caught).toBeInstanceOf(EmailDeliveryError);
    expect(caught?.message).toMatch(/timed out after 10ms/);
    expect(caught?.message).not.toContain(CODE);
    expect(caught?.message).not.toContain(EMAIL);
    expect(caught?.message).not.toContain(RESEND_KEY);
    expect(clearTimeoutSpy).toHaveBeenCalled();

    const logs = [...logSpy.mock.calls, ...errorSpy.mock.calls].flat().join(' ');
    expect(logs).not.toContain(CODE);
    expect(logs).not.toContain(EMAIL);
    expect(logs).not.toContain(RESEND_KEY);
  });

  it('redacts secrets, OTP, and emails from provider error responses and logs', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 401,
      text: async () =>
        JSON.stringify({
          message: `Invalid API key ${RESEND_KEY} for ${EMAIL}`,
          errors: [{ message: `OTP ${CODE} rejected` }],
        }),
    }));
    const sender = new ResendEmailSender({
      apiKey: RESEND_KEY,
      from: EMAIL_FROM,
      fetchImpl: fetchMock as unknown as ResendFetch,
    });

    let caught: Error | null = null;
    try {
      await sender.sendOtp(MESSAGE);
    } catch (error) {
      caught = error as Error;
    }
    expect(caught).toBeInstanceOf(EmailDeliveryError);
    expect(caught?.message).toContain('HTTP 401');
    expect(caught?.message).toContain('[REDACTED]');
    expect(caught?.message).not.toContain(RESEND_KEY);
    expect(caught?.message).not.toContain(CODE);
    expect(caught?.message).not.toContain(EMAIL);

    const logs = [...logSpy.mock.calls, ...errorSpy.mock.calls].flat().join(' ');
    expect(logs).toContain('Email OTP delivery failed via resend');
    expect(logs).not.toContain(RESEND_KEY);
    expect(logs).not.toContain(CODE);
    expect(logs).not.toContain(EMAIL);
  });

  it('rejects timeout configuration errors and missing credentials', () => {
    expect(
      () => new ResendEmailSender({ apiKey: '', from: EMAIL_FROM }),
    ).toThrow(/RESEND_API_KEY/);
    expect(
      () => new ResendEmailSender({ apiKey: RESEND_KEY, from: '' }),
    ).toThrow(/EMAIL_FROM/);
    expect(
      () => new ResendEmailSender({ apiKey: RESEND_KEY, from: EMAIL_FROM, timeoutMs: 0 }),
    ).toThrow(/timeout/);
  });
});

describe('createEmailSender', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects EMAIL_DRIVER=console in production without ALLOW_CONSOLE_OTP=true', () => {
    expect(() =>
      createEmailSender(fakeConfig({ NODE_ENV: 'production', ALLOW_CONSOLE_OTP: false })),
    ).toThrow(/EMAIL_DRIVER=console is not allowed/);
  });

  it('allows production console email only with a loud SECURITY WARNING override', () => {
    const warnSpy = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const sender = createEmailSender(
      fakeConfig({ NODE_ENV: 'production', ALLOW_CONSOLE_OTP: true }),
    );
    expect(sender).toBeInstanceOf(ConsoleEmailSender);
    const warnings = warnSpy.mock.calls.flat().join(' ');
    expect(warnings).toContain('SECURITY WARNING');
    expect(warnings).toContain('EMAIL_DRIVER=console');
  });

  it('creates console, SMTP, and Resend senders in non-production', () => {
    expect(
      createEmailSender(fakeConfig({ NODE_ENV: 'development', ALLOW_CONSOLE_OTP: false })),
    ).toBeInstanceOf(ConsoleEmailSender);

    createTransportMock.mockReturnValue({ sendMail: vi.fn() });
    expect(
      createEmailSender(
        fakeConfig({
          NODE_ENV: 'development',
          EMAIL_DRIVER: 'smtp',
          SMTP_HOST: 'smtp.zoho.in',
          SMTP_PORT: 587,
          SMTP_SECURE: false,
          SMTP_USER,
          SMTP_PASS,
          EMAIL_FROM,
        }),
      ),
    ).toBeInstanceOf(SmtpEmailSender);

    expect(
      createEmailSender(
        fakeConfig({
          NODE_ENV: 'development',
          EMAIL_DRIVER: 'resend',
          RESEND_API_KEY: RESEND_KEY,
          EMAIL_FROM,
        }),
      ),
    ).toBeInstanceOf(ResendEmailSender);
  });
});
