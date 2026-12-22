import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OtpMessage } from './otp-sender';
import { type OtpFetch, type OtpFetchResponse } from './otp-http';
import { WhatsAppOtpSender } from './whatsapp.otp-sender';

const PHONE = '+919876543210';
const CODE = '654321';
const ACCESS_TOKEN = 'whatsapp-secret-token';
const MESSAGE: OtpMessage = {
  phoneE164: PHONE,
  purpose: 'SIGNUP',
  code: CODE,
  expiresAt: new Date('2026-01-01T00:00:00.000Z'),
};

function jsonResponse(body: unknown, status = 200): OtpFetchResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  };
}

describe('WhatsAppOtpSender', () => {
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logSpy = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    errorSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('posts a template message to the WhatsApp Cloud API without logging PII or secrets', async () => {
    const fetchMock = vi.fn(
      async () => jsonResponse({ messages: [{ id: 'wamid.123' }] }, 200),
    );
    const sender = new WhatsAppOtpSender({
      accessToken: ACCESS_TOKEN,
      phoneNumberId: '1234567890',
      templateName: 'otp_template',
      templateLanguage: 'en',
      fetchImpl: fetchMock as unknown as OtpFetch,
    });

    await expect(sender.sendOtp(MESSAGE)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      { method: string; headers: Record<string, string>; body: string; signal: AbortSignal },
    ];
    expect(url).toBe('https://graph.facebook.com/v20.0/1234567890/messages');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init.body)).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '919876543210',
      type: 'template',
      template: {
        name: 'otp_template',
        language: { code: 'en' },
        components: [
          {
            type: 'body',
            parameters: [{ type: 'text', text: CODE }],
          },
        ],
      },
    });

    const logs = [...logSpy.mock.calls, ...errorSpy.mock.calls].flat().join(' ');
    expect(logs).not.toContain(PHONE);
    expect(logs).not.toContain('9876543210');
    expect(logs).not.toContain(CODE);
    expect(logs).not.toContain(ACCESS_TOKEN);
  });

  it('throws a redacted error on non-2xx responses', async () => {
    const fetchMock = vi.fn(
      async () =>
        jsonResponse(
          {
            error: {
              message: `Invalid token ${ACCESS_TOKEN} sending ${CODE} to ${PHONE}`,
              type: 'OAuthException',
              code: 190,
            },
          },
          401,
        ),
    );
    const sender = new WhatsAppOtpSender({
      accessToken: ACCESS_TOKEN,
      phoneNumberId: '1234567890',
      templateName: 'otp_template',
      fetchImpl: fetchMock as unknown as OtpFetch,
    });

    let caught: Error | null = null;
    try {
      await sender.sendOtp(MESSAGE);
    } catch (error) {
      caught = error as Error;
    }
    expect(caught?.message).toContain('HTTP 401');
    expect(caught?.message).toContain('[REDACTED]');
    expect(caught?.message).not.toContain(PHONE);
    expect(caught?.message).not.toContain(CODE);
    expect(caught?.message).not.toContain(ACCESS_TOKEN);

    const logs = [...logSpy.mock.calls, ...errorSpy.mock.calls].flat().join(' ');
    expect(logs).not.toContain(PHONE);
    expect(logs).not.toContain(CODE);
    expect(logs).not.toContain(ACCESS_TOKEN);
  });

  it('treats HTTP 200 provider error payloads as failures', async () => {
    const fetchMock = vi.fn(
      async () =>
        jsonResponse({ error: { message: 'Template does not exist', code: 132001 } }, 200),
    );
    const sender = new WhatsAppOtpSender({
      accessToken: ACCESS_TOKEN,
      phoneNumberId: '1234567890',
      templateName: 'otp_template',
      fetchImpl: fetchMock as unknown as OtpFetch,
    });

    await expect(sender.sendOtp(MESSAGE)).rejects.toThrow(
      /WhatsApp OTP provider rejected the request.*Template does not exist/,
    );
  });

  it('aborts requests that exceed the configured timeout', async () => {
    const fetchImpl: OtpFetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () =>
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
        );
      });
    const sender = new WhatsAppOtpSender({
      accessToken: ACCESS_TOKEN,
      phoneNumberId: '1234567890',
      templateName: 'otp_template',
      timeoutMs: 10,
      fetchImpl,
    });

    await expect(sender.sendOtp(MESSAGE)).rejects.toThrow(/timed out after 10ms/);
  });

  it('requires access token, phone number id and template name', () => {
    expect(
      () =>
        new WhatsAppOtpSender({
          accessToken: '',
          phoneNumberId: 'phone-id',
          templateName: 'template',
        }),
    ).toThrow(/WHATSAPP_ACCESS_TOKEN/);
    expect(
      () =>
        new WhatsAppOtpSender({
          accessToken: 'token',
          phoneNumberId: '',
          templateName: 'template',
        }),
    ).toThrow(/WHATSAPP_PHONE_NUMBER_ID/);
    expect(
      () =>
        new WhatsAppOtpSender({
          accessToken: 'token',
          phoneNumberId: 'phone-id',
          templateName: '',
        }),
    ).toThrow(/WHATSAPP_TEMPLATE_NAME/);
  });
});
