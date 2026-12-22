export const DEFAULT_OTP_HTTP_TIMEOUT_MS = 10_000;
export const MSG91_DEFAULT_API_URL = 'https://control.msg91.com/api/v5/flow/';
export const FAST2SMS_DEFAULT_API_URL = 'https://www.fast2sms.com/dev/bulkV2';
export const WHATSAPP_DEFAULT_API_VERSION = 'v20.0';
export const WHATSAPP_DEFAULT_TEMPLATE_LANGUAGE = 'en_US';

export interface OtpFetchResponse {
  status?: number;
  ok?: boolean;
  text?: () => Promise<string>;
  json?: () => Promise<unknown>;
}

export type OtpFetch = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal: AbortSignal;
  },
) => Promise<OtpFetchResponse>;

export class OtpDeliveryError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'OtpDeliveryError';
  }
}

export function assertNonEmptyConfig(
  value: string | undefined,
  envName: string,
  provider: string,
): string {
  const trimmed = value?.trim();
  if (!trimmed) {
    throw new OtpDeliveryError(`${provider} OTP sender requires ${envName}.`);
  }
  return trimmed;
}

export function toE164Digits(phoneE164: string): string {
  const trimmed = phoneE164.trim();
  if (!/^\+[1-9]\d{7,14}$/.test(trimmed)) {
    throw new OtpDeliveryError('Invalid E.164 phone number for OTP delivery.');
  }
  return trimmed.slice(1);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function sanitizeForLog(
  value: unknown,
  sensitiveValues: readonly string[],
  maxLength = 240,
): string {
  let text: string;
  if (value instanceof Error) {
    text = value.message;
  } else if (typeof value === 'string') {
    text = value;
  } else {
    try {
      text = JSON.stringify(value) ?? String(value);
    } catch {
      text = String(value);
    }
  }

  const secrets = [...new Set(sensitiveValues.filter((secret) => secret.length > 0))].sort(
    (a, b) => b.length - a.length,
  );
  for (const secret of secrets) {
    text = text.split(secret).join('[REDACTED]');
  }
  text = text.replace(/\s+/g, ' ').trim();
  if (text.length > maxLength) {
    text = `${text.slice(0, maxLength)}...`;
  }
  return text;
}

const SAFE_DETAIL_KEYS = [
  'message',
  'error',
  'error_description',
  'description',
  'detail',
  'reason',
  'errors',
  'code',
  'type',
] as const;

function collectDetailStrings(value: unknown, out: string[], depth = 0): void {
  if (depth > 4 || out.length >= 6) return;
  if (typeof value === 'string' || typeof value === 'number') {
    const text = String(value).trim();
    if (text) out.push(text);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectDetailStrings(item, out, depth + 1);
    return;
  }
  if (!isRecord(value)) return;
  for (const key of SAFE_DETAIL_KEYS) {
    if (key in value) collectDetailStrings(value[key], out, depth + 1);
  }
}

export function extractProviderErrorDetail(
  payload: unknown,
  rawText: string,
  sensitiveValues: readonly string[],
): string {
  const pieces: string[] = [];
  collectDetailStrings(payload, pieces);
  if (pieces.length > 0) {
    return sanitizeForLog(pieces.join('; '), sensitiveValues);
  }
  if (rawText.trim().length > 0) {
    return sanitizeForLog(rawText, sensitiveValues);
  }
  return 'no error details';
}

export interface OtpHttpResponse {
  status: number;
  ok: boolean;
  payload: unknown;
  rawText: string;
  invalidJson: boolean;
}

export interface OtpHttpRequest {
  provider: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
  timeoutMs?: number;
  fetchImpl?: OtpFetch;
  sensitiveValues?: readonly string[];
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || error.name === 'TimeoutError')
  );
}

export async function postOtpJson(request: OtpHttpRequest): Promise<OtpHttpResponse> {
  const timeoutMs = request.timeoutMs ?? DEFAULT_OTP_HTTP_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new OtpDeliveryError(
      `${request.provider} OTP request timeout must be a positive number of milliseconds.`,
    );
  }
  const sensitive = request.sensitiveValues ?? [];
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const fetchFn: OtpFetch = request.fetchImpl ?? fetch;

  try {
    let response: OtpFetchResponse;
    try {
      response = await fetchFn(request.url, {
        method: 'POST',
        headers: request.headers,
        body: JSON.stringify(request.body),
        signal: controller.signal,
      });
    } catch (error) {
      if (timedOut || controller.signal.aborted || isAbortError(error)) {
        throw new OtpDeliveryError(
          `${request.provider} OTP request timed out after ${timeoutMs}ms.`,
        );
      }
      throw new OtpDeliveryError(
        `${request.provider} OTP request failed: ${sanitizeForLog(error, sensitive)}`,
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
        payload = (await response.json()) as unknown;
        rawText = payload === null ? '' : JSON.stringify(payload);
      }
    } catch (error) {
      if (timedOut || controller.signal.aborted || isAbortError(error)) {
        throw new OtpDeliveryError(
          `${request.provider} OTP request timed out after ${timeoutMs}ms.`,
        );
      }
      throw new OtpDeliveryError(
        `${request.provider} OTP response could not be read: ${sanitizeForLog(error, sensitive)}`,
      );
    }

    const status = typeof response.status === 'number' ? response.status : 0;
    const ok =
      typeof response.ok === 'boolean' ? response.ok : status >= 200 && status < 300;
    return { status, ok, payload, rawText, invalidJson };
  } finally {
    clearTimeout(timer);
  }
}

export function buildHttpError(
  provider: string,
  response: OtpHttpResponse,
  sensitiveValues: readonly string[],
): OtpDeliveryError {
  const detail = extractProviderErrorDetail(response.payload, response.rawText, sensitiveValues);
  return new OtpDeliveryError(
    `${provider} OTP provider returned HTTP ${response.status}: ${detail}`,
  );
}
