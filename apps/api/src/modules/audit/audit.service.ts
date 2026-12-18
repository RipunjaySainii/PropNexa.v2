import { Inject, Injectable } from '@nestjs/common';
import type { UserRole } from '@propnexa/shared';
import { DRIZZLE_DB, type Database, type DbExecutor } from '../../db/db.module';
import { auditLogs } from '../../db/schema';

export interface AuditInput {
  actorUserId?: string | null;
  actorRole?: string | UserRole | null;
  action: string;
  entityType: string;
  entityId: string;
  beforeJson?: Record<string, unknown> | null;
  afterJson?: Record<string, unknown> | null;
  requestId?: string | null;
  ipAddress?: string | null;
}

@Injectable()
export class AuditService {
  constructor(@Inject(DRIZZLE_DB) private readonly db: Database) {}

  async log(input: AuditInput, executor?: DbExecutor): Promise<void> {
    const db = executor ?? this.db;
    await db.insert(auditLogs).values({
      actorUserId: input.actorUserId ?? null,
      actorRole: input.actorRole ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      beforeJson: input.beforeJson ?? null,
      afterJson: input.afterJson ?? null,
      requestId: input.requestId ?? null,
      ipAddress: input.ipAddress ?? null,
    });
  }
}
