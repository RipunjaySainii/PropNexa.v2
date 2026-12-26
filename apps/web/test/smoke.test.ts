import { describe, expect, it, vi } from 'vitest';
import {
  formatBps,
  formatInrFromPaise,
  paiseFromRupeeInput,
  signedPaiseFromRupeeInput,
} from '../src/lib/format';
import { ApiError, apiRequest, setAccessToken } from '../src/lib/api-client';

describe('Web formatting helpers', () => {
  it('formats Indian INR paise accurately using BigInt without float drift', () => {
    expect(formatInrFromPaise('1000000000')).toBe('₹1,00,00,000');
    expect(formatInrFromPaise('-1575050')).toBe('-₹15,750.50');
    expect(formatInrFromPaise(null)).toBe('—');
  });

  it('formats basis points and parses signed rupee inputs safely', () => {
    expect(formatBps(750)).toBe('7.50%');
    expect(formatBps(350)).toBe('3.50%');
    expect(paiseFromRupeeInput('1,00,000')).toBe('10000000');
    expect(signedPaiseFromRupeeInput('-15,750.25')).toBe('-1575025');
  });
});

describe('Web API client smoke checks', () => {
  it('attaches Bearer token and maps API error envelopes into ApiError', async () => {
    setAccessToken('test-token-123');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'FORBIDDEN_ROLE',
            message: 'Access denied',
            details: {},
            requestId: 'req_123',
          },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await expect(apiRequest('/admin/ping')).rejects.toBeInstanceOf(ApiError);
    const [, init] = fetchSpy.mock.calls[0]!;
    const headers = init?.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer test-token-123');
    setAccessToken(null);
    fetchSpy.mockRestore();
  });
});
