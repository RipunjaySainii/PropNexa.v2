import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OtpMessage } from './otp-sender';
import { type OtpFetch, type OtpFetchResponse } from './otp-http';
import { Msg91OtpSender } from './msg91.otp-sender';

const PHONE = '+919876543210';
const CODE = '654321';
const AUTH_KEY = 'msg91-secret-key';
const MESSAGE: OtpMessage = {
  phoneE164: PHONE,
  purpose: 'LOGIN',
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

describe('Msg91OtpSender', () => {
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logSpy = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    errorSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('posts the template payload to the MSG91 Flow API without logging PII or secrets', async () => {
    const fetchMock = vi.fn(
      async () => jsonResponse({ message: 'Request processed successfully', type: 'success' }),
    );
    const sender = new Msg91OtpSender({
      authKey: AUTH_KEY,
      templateId: 'otp-template',
      fetchImpl: fetchMock as unknown as OtpFetch,
    });

    await expect(sender.sendOtp(MESSAGE)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      { method: string; headers: Record<string, string>; body: string; signal: AbortSignal },
    ];
    expect(url).toBe('https://control.msg91.com/api/v5/flow/');
    expect(init.method).toBe('POST');
    expect(init.headers.authkey).toBe(AUTH_KEY);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init.body)).toEqual({
      template_id: 'otp-template',
      short_url: '0',
      recipients: [{ mobiles: '919876543210', OTP: CODE }],
    });

    const logs = [...logSpy.mock.calls, ...errorSpy.mock.calls].flat().join(' ');
    expect(logs).not.toContain(PHONE);
    expect(logs).not.toContain('9876543210');
    expect(logs).not.toContain(CODE);
    expect(logs).not.toContain(AUTH_KEY);
  });

  it('throws a redacted error on non-2xx responses', async () => {
    const fetchMock = vi.fn(
      async () =>
        jsonResponse(
          {
            type: 'error',
            message: `Invalid authkey ${AUTH_KEY} for ${PHONE}`,
            errors: [{ message: `OTP ${CODE} rejected` }],
          },
          401,
        ),
    );
    const sender = new Msg91OtpSender({
      authKey: AUTH_KEY,
      templateId: 'otp-template',
      fetchImpl: fetchMock as unknown as OtpFetch,
    });

    let caught: Error | null = null;
    try {
      await sender.sendOtp(MESSAGE);
    } catch (error) {
      caught = error as Error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(caught?.message).toContain('HTTP 401');
    expect(caught?.message).toContain('[REDACTED]');
    expect(caught?.message).not.toContain(PHONE);
    expect(caught?.message).not.toContain('9876543210');
    expect(caught?.message).not.toContain(CODE);
    expect(caught?.message).not.toContain(AUTH_KEY);

    const logs = [...logSpy.mock.calls, ...errorSpy.mock.calls].flat().join(' ');
    expect(logs).toContain('HTTP 401');
    expect(logs).not.toContain(PHONE);
    expect(logs).not.toContain(CODE);
    expect(logs).not.toContain(AUTH_KEY);
  });

  it('treats HTTP 200 provider error payloads as failures', async () => {
    const fetchMock = vi.fn(
      async () => jsonResponse({ type: 'error', message: 'Template is disabled' }),
    );
    const sender = new Msg91OtpSender({
      authKey: AUTH_KEY,
      templateId: 'otp-template',
      fetchImpl: fetchMock as unknown as OtpFetch,
    });

    await expect(sender.sendOtp(MESSAGE)).rejects.toThrow(
      /MSG91 OTP provider rejected the request.*Template is disabled/,
    );
  });

  it('aborts requests that exceed the configured timeout', async () => {
    const fetchImpl: OtpFetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () =>
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
        );
      });
    const sender = new Msg91OtpSender({
      authKey: AUTH_KEY,
      templateId: 'otp-template',
      timeoutMs: 10,
      fetchImpl,
    });

    await expect(sender.sendOtp(MESSAGE)).rejects.toThrow(/timed out after 10ms/);
  });

  it('requires auth key and template id', () => {
    expect(() => new Msg91OtpSender({ authKey: '', templateId: 'template' })).toThrow(
      /MSG91_AUTH_KEY/,
    );
    expect(() => new Msg91OtpSender({ authKey: 'key', templateId: ' ' })).toThrow(
      /MSG91_TEMPLATE_ID/,
    );
  });
});
