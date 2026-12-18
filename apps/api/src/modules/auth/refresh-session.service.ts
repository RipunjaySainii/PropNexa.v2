import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { UserRole } from '@propnexa/shared';
import { isAdminRole } from '@propnexa/shared';
import { AppConfigService } from '../../config/app-config.service';
import { AppError } from '../../common/errors/app-error';
import {
  generateOpaqueToken,
  hashRefreshToken,
} from '../../common/crypto/token-hash';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import { refreshSessions, users, type UserRow } from '../../db/schema';
import { TokenService } from './token.service';

export interface SessionMeta {
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

@Injectable()
export class RefreshSessionService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly config: AppConfigService,
    private readonly tokenService: TokenService,
  ) {}

  async createForUser(
    user: UserRow,
    mfaVerified: boolean,
    meta: SessionMeta = {},
  ): Promise<{ accessToken: string; refreshToken: string; sessionId: string }> {
    const sessionId = crypto.randomUUID();
    const refreshToken = generateOpaqueToken();
    const tokenHash = hashRefreshToken(refreshToken, this.config.env.JWT_REFRESH_SECRET);
    const expiresAt = new Date(Date.now() + this.config.refreshTtlMs);

    await this.db.insert(refreshSessions).values({
      id: sessionId,
      userId: user.id,
      tokenHash,
      userAgent: meta.userAgent ?? null,
      ipAddress: meta.ipAddress ?? null,
      expiresAt,
    });

    const accessToken = await this.tokenService.signAccessToken({
      userId: user.id,
      role: user.role as UserRole,
      sessionId,
      mfaVerified,
    });
    return { accessToken, refreshToken, sessionId };
  }

  async rotate(
    rawRefreshToken: string | undefined,
    meta: SessionMeta = {},
  ): Promise<{ accessToken: string; refreshToken: string; user: UserRow }> {
    if (!rawRefreshToken || rawRefreshToken.length < 20 || rawRefreshToken.length > 512) {
      throw new AppError('UNAUTHORIZED', 'Invalid or expired refresh token.');
    }
    const oldHash = hashRefreshToken(rawRefreshToken, this.config.env.JWT_REFRESH_SECRET);
    const now = new Date();

    return this.db.transaction(async (tx) => {
      const [session] = await tx
        .select()
        .from(refreshSessions)
        .where(eq(refreshSessions.tokenHash, oldHash))
        .limit(1)
        .for('update');

      if (!session || session.revokedAt !== null || session.expiresAt.getTime() <= now.getTime()) {
        throw new AppError('UNAUTHORIZED', 'Invalid or expired refresh token.');
      }

      const [user] = await tx
        .select()
        .from(users)
        .where(eq(users.id, session.userId))
        .limit(1);
      if (!user || user.status !== 'ACTIVE') {
        throw new AppError('UNAUTHORIZED', 'Invalid or expired refresh token.');
      }

      await tx
        .update(refreshSessions)
        .set({ revokedAt: now })
        .where(and(eq(refreshSessions.id, session.id), isNull(refreshSessions.revokedAt)));

      const newSessionId = crypto.randomUUID();
      const newRefreshToken = generateOpaqueToken();
      const newHash = hashRefreshToken(newRefreshToken, this.config.env.JWT_REFRESH_SECRET);
      await tx.insert(refreshSessions).values({
        id: newSessionId,
        userId: user.id,
        tokenHash: newHash,
        userAgent: meta.userAgent ?? session.userAgent ?? null,
        ipAddress: meta.ipAddress ?? session.ipAddress ?? null,
        expiresAt: new Date(now.getTime() + this.config.refreshTtlMs),
      });

      if (isAdminRole(user.role) && !user.totpEnabled) {
        throw new AppError('MFA_REQUIRED', 'Complete TOTP enrollment to continue.');
      }
      const accessToken = await this.tokenService.signAccessToken({
        userId: user.id,
        role: user.role as UserRole,
        sessionId: newSessionId,
        mfaVerified: true,
      });

      return { accessToken, refreshToken: newRefreshToken, user };
    });
  }

  async revokeByRawToken(rawRefreshToken: string | undefined): Promise<{ userId: string | null }> {
    if (!rawRefreshToken || rawRefreshToken.length < 20) return { userId: null };
    const tokenHash = hashRefreshToken(rawRefreshToken, this.config.env.JWT_REFRESH_SECRET);
    const [session] = await this.db
      .select({ id: refreshSessions.id, userId: refreshSessions.userId })
      .from(refreshSessions)
      .where(eq(refreshSessions.tokenHash, tokenHash))
      .limit(1);
    if (!session) return { userId: null };
    await this.db
      .update(refreshSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshSessions.id, session.id), isNull(refreshSessions.revokedAt)));
    return { userId: session.userId };
  }

  async countActiveForUser(userId: string): Promise<number> {
    const [row] = await this.db
      .select({ value: sql<number>`count(*)::int` })
      .from(refreshSessions)
      .where(
        and(
          eq(refreshSessions.userId, userId),
          isNull(refreshSessions.revokedAt),
          sql`${refreshSessions.expiresAt} > NOW()`,
        ),
      );
    return Number(row?.value ?? 0);
  }
}
