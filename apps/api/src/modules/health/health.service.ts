import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';

export interface HealthStatus {
  status: 'ok' | 'degraded';
  uptimeSeconds: number;
  database: {
    status: 'up' | 'down';
    latencyMs?: number;
  };
  timestamp: string;
}

const DB_PING_TIMEOUT_MS = 2000;

@Injectable()
export class HealthService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async check(): Promise<HealthStatus> {
    const startedAt = performance.now();
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.pool.query('SELECT 1'),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('Database health check timed out')), DB_PING_TIMEOUT_MS);
          timer.unref?.();
        }),
      ]);
      const latencyMs = Math.max(0, Math.round(performance.now() - startedAt));
      return {
        status: 'ok',
        uptimeSeconds: Math.floor(process.uptime()),
        database: { status: 'up', latencyMs },
        timestamp: new Date().toISOString(),
      };
    } catch {
      return {
        status: 'degraded',
        uptimeSeconds: Math.floor(process.uptime()),
        database: { status: 'down' },
        timestamp: new Date().toISOString(),
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
