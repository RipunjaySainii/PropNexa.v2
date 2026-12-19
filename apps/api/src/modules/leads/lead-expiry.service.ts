import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, eq, inArray, isNotNull, lt } from 'drizzle-orm';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import { leadStatusHistory, leads } from '../../db/schema';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';

const BATCH_SIZE = 100;

export interface LeadExpiryResult {
  slaExpired: number;
  protectionExpired: number;
}

@Injectable()
export class LeadExpiryService {
  private readonly logger = new Logger(LeadExpiryService.name);

  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async runOnce(): Promise<LeadExpiryResult> {
    const now = new Date();
    const slaExpired = await this.processBatches('SLA_EXPIRED', (tx) =>
      tx
        .select()
        .from(leads)
        .where(and(eq(leads.status, 'SUBMITTED'), lt(leads.slaDueAt, now)))
        .orderBy(asc(leads.slaDueAt))
        .limit(BATCH_SIZE)
        .for('update', { skipLocked: true }),
    );
    const protectionExpired = await this.processBatches('PROTECTION_EXPIRED', (tx) =>
      tx
        .select()
        .from(leads)
        .where(
          and(
            inArray(leads.status, ['ACCEPTED', 'SITE_VISIT', 'NEGOTIATION']),
            isNotNull(leads.protectionExpiresAt),
            lt(leads.protectionExpiresAt, now),
          ),
        )
        .orderBy(asc(leads.protectionExpiresAt))
        .limit(BATCH_SIZE)
        .for('update', { skipLocked: true }),
    );

    this.logger.log(
      `Lead expiry sweep complete: slaExpired=${slaExpired} protectionExpired=${protectionExpired}`,
    );
    return { slaExpired, protectionExpired };
  }

  private async processBatches(
    reason: 'SLA_EXPIRED' | 'PROTECTION_EXPIRED',
    selectBatch: (tx: Parameters<Parameters<Database['transaction']>[0]>[0]) => Promise<
      Array<typeof leads.$inferSelect>
    >,
  ): Promise<number> {
    let total = 0;
    for (;;) {
      const notificationIds: string[] = [];
      const processed = await this.db.transaction(async (tx) => {
        const rows = await selectBatch(tx);
        if (rows.length === 0) return 0;

        const now = new Date();
        for (const lead of rows) {
          await tx
            .update(leads)
            .set({ status: 'EXPIRED', closedAt: now })
            .where(eq(leads.id, lead.id));

          await tx.insert(leadStatusHistory).values({
            leadId: lead.id,
            fromStatus: lead.status,
            toStatus: 'EXPIRED',
            actorUserId: null,
            actorRole: null,
            reason,
            metadata: { leadCode: lead.leadCode, trigger: reason },
          });

          await this.audit.log(
            {
              actorUserId: null,
              actorRole: 'SYSTEM',
              action: 'LEAD_EXPIRED',
              entityType: 'lead',
              entityId: lead.id,
              beforeJson: { status: lead.status },
              afterJson: {
                status: 'EXPIRED',
                reason,
                leadCode: lead.leadCode,
              },
              requestId: null,
              ipAddress: null,
            },
            tx,
          );

          const ids = await this.notifications.enqueue(tx, [
            {
              userId: lead.partnerUserId,
              templateKey: 'LEAD_EXPIRED',
              title:
                reason === 'SLA_EXPIRED'
                  ? `Lead ${lead.leadCode} expired after builder SLA`
                  : `Lead ${lead.leadCode} protection window expired`,
              body:
                reason === 'SLA_EXPIRED'
                  ? `Lead ${lead.leadCode} was not actioned by the builder within the SLA window and has expired.`
                  : `Lead ${lead.leadCode} reached the end of its protection window and has expired.`,
              payload: {
                leadId: lead.id,
                leadCode: lead.leadCode,
                projectId: lead.projectId,
                status: 'EXPIRED',
                reason,
              },
            },
          ]);
          notificationIds.push(...ids);
        }
        return rows.length;
      });

      await this.notifications.dispatch(notificationIds);
      total += processed;
      if (processed < BATCH_SIZE) break;
    }
    return total;
  }
}
