import type { ApiErrorEnvelope, AuthTokenResponse, ErrorCode } from '@propnexa/shared';

const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1'
).replace(/\/+$/, '');

let inMemoryAccessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode | 'NETWORK_ERROR';
  readonly details: Record<string, unknown>;
  readonly requestId: string | null;

  constructor(
    status: number,
    code: ErrorCode | 'NETWORK_ERROR',
    message: string,
    details: Record<string, unknown> = {},
    requestId: string | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  skipAuth?: boolean;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const { body, skipAuth = false, headers, ...rest } = options;
  const finalHeaders = new Headers(headers);
  finalHeaders.set('Accept', 'application/json');
  if (body !== undefined) {
    finalHeaders.set('Content-Type', 'application/json');
  }
  if (!skipAuth && inMemoryAccessToken && !finalHeaders.has('Authorization')) {
    finalHeaders.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...rest,
      headers: finalHeaders,
      credentials: 'include',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Unable to reach the PropNexa API. Confirm the server is running and try again.',
    );
  }

  const contentType = response.headers.get('content-type') ?? '';
  const payload: unknown = contentType.includes('application/json')
    ? await response.json().catch(() => null)
    : null;

  if (!response.ok) {
    const envelope = payload as Partial<ApiErrorEnvelope> | null;
    const error = envelope?.error;
    throw new ApiError(
      response.status,
      error?.code ?? 'INTERNAL_ERROR',
      error?.message ?? `Request failed with status ${response.status}.`,
      error?.details ?? {},
      error?.requestId ?? response.headers.get('x-request-id'),
    );
  }

  return payload as T;
}

let bootstrapInFlight: Promise<AuthTokenResponse | null> | null = null;

async function requestSessionRefresh(): Promise<AuthTokenResponse | null> {
  try {
    const session = await apiRequest<AuthTokenResponse>('/auth/refresh', {
      method: 'POST',
      skipAuth: true,
    });
    setAccessToken(session.accessToken);
    return session;
  } catch {
    setAccessToken(null);
    return null;
  }
}

/**
 * Restores the session from the HttpOnly refresh cookie exactly once even
 * under React StrictMode double effects (refresh tokens rotate on use).
 */
export function bootstrapSession(): Promise<AuthTokenResponse | null> {
  if (!bootstrapInFlight) {
    bootstrapInFlight = requestSessionRefresh().finally(() => {
      bootstrapInFlight = null;
    });
  }
  return bootstrapInFlight;
}

export async function refreshSession(): Promise<AuthTokenResponse | null> {
  return requestSessionRefresh();
}
