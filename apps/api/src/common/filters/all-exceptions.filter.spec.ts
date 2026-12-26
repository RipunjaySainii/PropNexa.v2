import type { ArgumentsHost } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AllExceptionsFilter } from './all-exceptions.filter';

function createHost(method = 'GET', url = '/api/v1/test') {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const setHeader = vi.fn();
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ method, url, requestId: 'req_test_1234' }),
      getResponse: () => ({ headersSent: false, setHeader, status }),
    }),
  } as unknown as ArgumentsHost;
  return { host, status, json, setHeader };
}

describe('AllExceptionsFilter', () => {
  it('returns standard error envelope and triggers webhook on 500', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 200 }));
    const filter = new AllExceptionsFilter('https://hooks.example.com/alerts');
    const { host, status, json, setHeader } = createHost('POST', '/api/v1/leads?token=abc');

    filter.catch(new Error('Database connection lost'), host);

    expect(setHeader).toHaveBeenCalledWith('X-Request-Id', 'req_test_1234');
    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
        details: {},
        requestId: 'req_test_1234',
      },
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0]!;
    const body = JSON.parse(String(init?.body));
    expect(body.path).toBe('/api/v1/leads');
    expect(body.requestId).toBe('req_test_1234');
    fetchSpy.mockRestore();
  });
});
