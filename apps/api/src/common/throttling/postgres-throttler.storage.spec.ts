import { describe, expect, it, vi } from 'vitest';
import type { Database } from '../../db/db.module';
import { PostgresThrottlerStorage } from './postgres-throttler.storage';

describe('PostgresThrottlerStorage', () => {
  it('returns active hit count and remaining ttl in seconds', async () => {
    const future = new Date(Date.now() + 45_000);
    const execute = vi.fn().mockResolvedValue({
      rows: [{ hit_count: 3, expires_at: future, blocked_until: null }],
    });
    const storage = new PostgresThrottlerStorage({ execute } as unknown as Database);

    const record = await storage.increment('127.0.0.1', 60_000, 10, 0, 'default');
    expect(record.totalHits).toBe(3);
    expect(record.isBlocked).toBe(false);
    expect(record.timeToBlockExpire).toBe(0);
    expect(record.timeToExpire).toBeGreaterThanOrEqual(44);
    expect(record.timeToExpire).toBeLessThanOrEqual(46);
  });

  it('reports blocked state when blocked_until is in the future', async () => {
    const future = new Date(Date.now() + 30_000);
    const blockedUntil = new Date(Date.now() + 120_000);
    const execute = vi.fn().mockResolvedValue({
      rows: [{ hit_count: 11, expires_at: future, blocked_until: blockedUntil }],
    });
    const storage = new PostgresThrottlerStorage({ execute } as unknown as Database);

    const record = await storage.increment('127.0.0.1', 60_000, 10, 120_000, 'default');
    expect(record.totalHits).toBe(11);
    expect(record.isBlocked).toBe(true);
    expect(record.timeToBlockExpire).toBeGreaterThanOrEqual(119);
  });
});
