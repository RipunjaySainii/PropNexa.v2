import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { DatabaseLifecycleService } from './db.module';

describe('DatabaseLifecycleService', () => {
  it('closes the pg pool on application shutdown', async () => {
    const pool = { end: vi.fn().mockResolvedValue(undefined) } as unknown as Pool;
    const lifecycle = new DatabaseLifecycleService(pool);
    await lifecycle.onApplicationShutdown();
    expect(pool.end).toHaveBeenCalledTimes(1);
  });
});
