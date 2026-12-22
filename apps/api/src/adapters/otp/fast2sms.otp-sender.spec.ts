import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OtpMessage } from './otp-sender';
import { type OtpFetch, type OtpFetchResponse } from './otp-http';
import { Fast2SmsOtpSender } from './fast2sms.otp-sender';

const PHONE = '+919876543210';
const CODE = '654321';
const API_KEY = 'fast2sms-secret-key';
const MESSAGE: OtpMessage = {
  phoneE164: PHONE,
  purpose: 'BUYER_CONSENT',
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

describe('Fast2SmsOtpSender', () => {
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logSpy = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    errorSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('posts the OTP route payload without logging PII or secrets', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ return: true, message: ['sent'] }));
    const sender = new Fast2SmsOtpSender({
      apiKey: API_KEY,
      fetchImpl: fetchMock as unknown as OtpFetch,
    });

    await expect(sender.sendOtp(MESSAGE)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      { method: string; headers: Record<string, string>; body: string; signal: AbortSignal },
    ];
    expect(url).toBe('https://www.fast2sms.com/dev/bulkV2');
    expect(init.method).toBe('POST');
    expect(init.headers.authorization).toBe(API_KEY);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init.body)).toEqual({
      route: 'otp',
      variables_values: CODE,
      numbers: '9876543210',
      flash: 0,
    });

    const logs = [...logSpy.mock.calls, ...errorSpy.mock.calls].flat().join(' ');
    expect(logs).not.toContain(PHONE);
    expect(logs).not.toContain('9876543210');
    expect(logs).not.toContain(CODE);
    expect(logs).not.toContain(API_KEY);
  });

  it('throws a redacted error on non-2xx responses', async () => {
    const fetchMock = vi.fn(
      async () =>
        jsonResponse(
          { return: false, message: [`Invalid key ${API_KEY} for ${PHONE} (${CODE})`] },
          401,
        ),
    );
    const sender = new Fast2SmsOtpSender({
      apiKey: API_KEY,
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
    expect(caught?.message).not.toContain(API_KEY);

    const logs = [...logSpy.mock.calls, ...errorSpy.mock.calls].flat().join(' ');
    expect(logs).not.toContain(PHONE);
    expect(logs).not.toContain(CODE);
    expect(logs).not.toContain(API_KEY);
  });

  it('treats HTTP 200 provider error payloads as failures', async () => {
    const fetchMock = vi.fn(
      async () => jsonResponse({ return: false, message: ['Invalid number'] }),
    );
    const sender = new Fast2SmsOtpSender({
      apiKey: API_KEY,
      fetchImpl: fetchMock as unknown as OtpFetch,
    });

    await expect(sender.sendOtp(MESSAGE)).rejects.toThrow(
      /Fast2SMS OTP provider rejected the request.*Invalid number/,
    );
  });

  it('aborts requests that exceed the configured timeout', async () => {
    const fetchImpl: OtpFetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () =>
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
        );
      });
    const sender = new Fast2SmsOtpSender({
      apiKey: API_KEY,
      timeoutMs: 10,
      fetchImpl,
    });

    await expect(sender.sendOtp(MESSAGE)).rejects.toThrow(/timed out after 10ms/);
  });

  it('requires an API key', () => {
    expect(() => new Fast2SmsOtpSender({ apiKey: '' })).toThrow(/FAST2SMS_API_KEY/);
  });
});
