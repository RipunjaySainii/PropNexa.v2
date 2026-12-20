import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { HealthService } from './health.service';

describe('HealthService', () => {
  it('reports ok with database latency when SELECT 1 succeeds', async () => {
    const pool = { query: vi.fn().mockResolvedValue({ rows: [{ '?column?': 1 }] }) } as unknown as Pool;
    const service = new HealthService(pool);
    const result = await service.check();
    expect(result.status).toBe('ok');
    expect(result.database.status).toBe('up');
    expect(result.database.latencyMs).toBeGreaterThanOrEqual(0);
    expect(result.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(new Date(result.timestamp).toString()).not.toBe('Invalid Date');
    expect(pool.query).toHaveBeenCalledWith('SELECT 1');
  });

  it('reports degraded without leaking internal details when the DB ping fails', async () => {
    const pool = {
      query: vi.fn().mockRejectedValue(new Error('connection refused: secret-host')),
    } as unknown as Pool;
    const service = new HealthService(pool);
    const result = await service.check();
    expect(result.status).toBe('degraded');
    expect(result.database).toEqual({ status: 'down' });
    expect(JSON.stringify(result)).not.toContain('secret-host');
  });
});
