import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import { DRIZZLE_DB, type Database, type DbExecutor } from '../../db/db.module';
import { notifications } from '../../db/schema';

export interface NotificationInput {
  userId: string;
  templateKey: string;
  title: string;
  body: string;
  payload?: Record<string, unknown>;
}

export interface NotificationDto {
  id: string;
  channel: string;
  templateKey: string;
  title: string;
  body: string;
  payload: Record<string, unknown>;
  status: string;
  sentAt: string | null;
  readAt: string | null;
  createdAt: string;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger('ConsoleNotificationSender');

  constructor(@Inject(DRIZZLE_DB) private readonly db: Database) {}

  /** Queue in-app notifications inside the caller's business transaction. */
  async enqueue(
    executor: DbExecutor,
    inputs: NotificationInput[],
  ): Promise<string[]> {
    if (inputs.length === 0) return [];
    const rows = await executor
      .insert(notifications)
      .values(
        inputs.map((input) => ({
          userId: input.userId,
          channel: 'IN_APP' as const,
          templateKey: input.templateKey,
          title: input.title,
          body: input.body,
          payload: input.payload ?? {},
          status: 'QUEUED' as const,
        })),
      )
      .returning({ id: notifications.id });
    return rows.map((row) => row.id);
  }

  /**
   * Local console delivery stub. In-app rows are already visible to users;
   * this marks queued notification rows as sent and logs the development stub.
   */
  async dispatch(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    let queued: Array<{
      id: string;
      userId: string;
      templateKey: string;
      title: string;
    }> = [];
    try {
      queued = await this.db
        .select({
          id: notifications.id,
          userId: notifications.userId,
          templateKey: notifications.templateKey,
          title: notifications.title,
        })
        .from(notifications)
        .where(and(inArray(notifications.id, ids), eq(notifications.status, 'QUEUED')));
    } catch (error) {
      this.logger.warn(`Notification dispatch lookup failed: ${String(error)}`);
      return;
    }

    const now = new Date();
    for (const row of queued) {
      try {
        this.logger.log(
          `[DEV NOTIFICATION] userId=${row.userId} template=${row.templateKey} title=${row.title}`,
        );
        await this.db
          .update(notifications)
          .set({ status: 'SENT', sentAt: now })
          .where(eq(notifications.id, row.id));
      } catch (error) {
        this.logger.warn(`Notification dispatch failed for ${row.id}: ${String(error)}`);
        try {
          await this.db
            .update(notifications)
            .set({ status: 'FAILED' })
            .where(eq(notifications.id, row.id));
        } catch {
          // Notification delivery must never break the business operation.
        }
      }
    }
  }

  async listForUser(
    userId: string,
    query: { page?: number; limit?: number } = {},
  ): Promise<{
    data: NotificationDto[];
    unreadCount: number;
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const rows = await this.db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt))
      .limit(limit)
      .offset((page - 1) * limit);

    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(notifications)
      .where(eq(notifications.userId, userId));
    const [unreadRow] = await this.db
      .select({ unread: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));

    const total = Number(countRow?.total ?? 0);
    return {
      data: rows.map((row) => this.toDto(row)),
      unreadCount: Number(unreadRow?.unread ?? 0),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async markRead(userId: string, notificationId: string) {
    const [updated] = await this.db
      .update(notifications)
      .set({ readAt: new Date(), status: 'READ' })
      .where(
        and(eq(notifications.id, notificationId), eq(notifications.userId, userId)),
      )
      .returning();
    if (!updated) {
      throw new AppError('NOT_FOUND', 'Notification not found.');
    }
    return this.toDto(updated);
  }

  private toDto(row: typeof notifications.$inferSelect): NotificationDto {
    return {
      id: row.id,
      channel: row.channel,
      templateKey: row.templateKey,
      title: row.title,
      body: row.body,
      payload: row.payload,
      status: row.status,
      sentAt: row.sentAt?.toISOString() ?? null,
      readAt: row.readAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
