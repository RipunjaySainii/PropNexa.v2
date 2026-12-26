import { Inject, Injectable } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import type { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface';
import { sql } from 'drizzle-orm';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import { rateLimitBuckets } from '../../db/schema';

interface BucketRow {
  hit_count: number;
  expires_at: Date | string;
  blocked_until: Date | string | null;
}

@Injectable()
export class PostgresThrottlerStorage implements ThrottlerStorage {
  constructor(@Inject(DRIZZLE_DB) private readonly db: Database) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const bucketKey = `${throttlerName}:${key}`;
    const ttlMs = Math.max(1000, ttl);
    const blockMs = Math.max(0, blockDuration);
    const now = new Date();
    const nextExpiresAt = new Date(now.getTime() + ttlMs);
    const nextBlockedUntil = blockMs > 0 ? new Date(now.getTime() + blockMs) : null;

    const result = await this.db.execute(sql`
      INSERT INTO ${rateLimitBuckets} (bucket_key, hit_count, expires_at, blocked_until, updated_at)
      VALUES (${bucketKey}, 1, ${nextExpiresAt}, NULL, ${now})
      ON CONFLICT (bucket_key) DO UPDATE SET
        hit_count = CASE
          WHEN ${rateLimitBuckets.expiresAt} <= ${now}
            AND (${rateLimitBuckets.blockedUntil} IS NULL OR ${rateLimitBuckets.blockedUntil} <= ${now})
          THEN 1
          ELSE ${rateLimitBuckets.hitCount} + 1
        END,
        expires_at = CASE
          WHEN ${rateLimitBuckets.expiresAt} <= ${now}
            AND (${rateLimitBuckets.blockedUntil} IS NULL OR ${rateLimitBuckets.blockedUntil} <= ${now})
          THEN ${nextExpiresAt}
          ELSE ${rateLimitBuckets.expiresAt}
        END,
        blocked_until = CASE
          WHEN ${rateLimitBuckets.blockedUntil} IS NOT NULL AND ${rateLimitBuckets.blockedUntil} > ${now}
            THEN ${rateLimitBuckets.blockedUntil}
          WHEN (${rateLimitBuckets.hitCount} + 1) > ${limit} AND ${blockMs} > 0
            THEN ${nextBlockedUntil}
          ELSE NULL
        END,
        updated_at = ${now}
      RETURNING hit_count, expires_at, blocked_until
    `);

    const row = (result.rows[0] ?? {
      hit_count: 1,
      expires_at: nextExpiresAt,
      blocked_until: null,
    }) as unknown as BucketRow;

    const expiresAtMs = new Date(row.expires_at).getTime();
    const blockedUntilMs = row.blocked_until ? new Date(row.blocked_until).getTime() : 0;
    const nowMs = now.getTime();
    const isBlocked = blockedUntilMs > nowMs;
    const timeToExpire = Math.max(0, Math.ceil((expiresAtMs - nowMs) / 1000));
    const timeToBlockExpire = isBlocked
      ? Math.max(0, Math.ceil((blockedUntilMs - nowMs) / 1000))
      : 0;

    return {
      totalHits: Number(row.hit_count),
      timeToExpire,
      isBlocked,
      timeToBlockExpire,
    };
  }
}
