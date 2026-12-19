import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type {
  DisputeCreateInput,
  DisputeListQueryInput,
  DisputeResolveInput,
} from '@propnexa/shared';
import { AppError } from '../../common/errors/app-error';
import type { RequestAuditMeta } from '../../common/http-request-meta';
import type { AuthenticatedUser } from '../../common/types/authenticated-request';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import {
  builderMembers,
  builders,
  leadCommercialTerms,
  leadDisputes,
  leadStatusHistory,
  leads,
  projects,
  users,
} from '../../db/schema';
import type { LeadRow } from '../leads/lead-mappers';
import { AuditService } from '../audit/audit.service';
import { FilesService } from '../files/files.service';
import { NotificationsService } from '../notifications/notifications.service';
import { canTransitionLead } from '../leads/lead-state';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 24 * 60 * 60 * 1000;
const DISPUTABLE_ACTIVE_STATUSES = new Set(['SUBMITTED', 'ACCEPTED', 'SITE_VISIT', 'NEGOTIATION']);

@Injectable()
export class DisputesService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly filesService: FilesService,
  ) {}

  async createForPartner(
    user: AuthenticatedUser,
    input: DisputeCreateInput,
    meta: RequestAuditMeta,
  ) {
    if (!UUID_REGEX.test(input.leadId)) {
      throw new AppError('NOT_FOUND', 'Lead not found.');
    }

    const [lead] = await this.db.select().from(leads).where(eq(leads.id, input.leadId)).limit(1);
    if (!lead) throw new AppError('NOT_FOUND', 'Lead not found.');
    if (lead.partnerUserId !== user.userId) {
      throw new AppError('CROSS_TENANT_FORBIDDEN', 'This lead belongs to another partner.');
    }

    if (input.competingLeadId) {
      if (input.competingLeadId === lead.id) {
        throw new AppError('VALIDATION_ERROR', 'Competing lead must be a different lead.');
      }
      const [competing] = await this.db
        .select({ id: leads.id, projectId: leads.projectId })
        .from(leads)
        .where(eq(leads.id, input.competingLeadId))
        .limit(1);
      if (!competing || competing.projectId !== lead.projectId) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Competing lead must exist on the same project.',
        );
      }
    }

    for (const storageKey of input.evidenceStorageKeys) {
      await this.filesService.assertOwnedStorageKey(storageKey, user.userId);
    }

    const outcome = await this.db.transaction(async (tx) => {
      const [lockedLead] = await tx
        .select()
        .from(leads)
        .where(eq(leads.id, lead.id))
        .limit(1)
        .for('update');
      if (!lockedLead) throw new AppError('NOT_FOUND', 'Lead not found.');

      const [openDispute] = await tx
        .select({ id: leadDisputes.id })
        .from(leadDisputes)
        .where(
          and(
            eq(leadDisputes.leadId, lockedLead.id),
            inArray(leadDisputes.status, ['OPEN', 'UNDER_REVIEW']),
          ),
        )
        .limit(1);
      if (openDispute) {
        throw new AppError(
          'INVALID_STATE_TRANSITION',
          'An open dispute already exists for this lead.',
        );
      }

      const now = new Date();
      const moveLeadToDisputed = DISPUTABLE_ACTIVE_STATUSES.has(lockedLead.status);

      const [dispute] = await tx
        .insert(leadDisputes)
        .values({
          leadId: lockedLead.id,
          raisedByUserId: user.userId,
          competingLeadId: input.competingLeadId ?? null,
          category: input.category,
          description: input.description,
          evidenceStorageKeys: input.evidenceStorageKeys,
          status: 'OPEN',
        })
        .returning();

      if (moveLeadToDisputed) {
        await tx
          .update(leads)
          .set({ status: 'DISPUTED', closedAt: null })
          .where(eq(leads.id, lockedLead.id));
        await tx.insert(leadStatusHistory).values({
          leadId: lockedLead.id,
          fromStatus: lockedLead.status,
          toStatus: 'DISPUTED',
          actorUserId: user.userId,
          actorRole: user.role,
          reason: 'Dispute opened',
          metadata: {
            disputeId: dispute.id,
            disputeCode: dispute.disputeCode,
            category: dispute.category,
            previousStatus: lockedLead.status,
          },
        });
      }

      await this.audit.log(
        {
          actorUserId: user.userId,
          actorRole: user.role,
          action: 'DISPUTE_OPENED',
          entityType: 'lead_dispute',
          entityId: dispute.id,
          beforeJson: { leadStatus: lockedLead.status },
          afterJson: {
            disputeId: dispute.id,
            disputeCode: dispute.disputeCode,
            leadId: lockedLead.id,
            category: dispute.category,
            status: dispute.status,
            leadStatus: moveLeadToDisputed ? 'DISPUTED' : lockedLead.status,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
        },
        tx,
      );

      let notificationIds: string[] = [];
      if (moveLeadToDisputed) {
        const recipients = await tx
          .select({ userId: builderMembers.userId })
          .from(builderMembers)
          .where(
            and(
              eq(builderMembers.builderId, lockedLead.builderId),
              eq(builderMembers.isActive, true),
            ),
          );
        notificationIds = await this.notifications.enqueue(
          tx,
          recipients.map((recipient) => ({
            userId: recipient.userId,
            templateKey: 'DISPUTE_OPENED',
            title: `Dispute opened on lead ${lockedLead.leadCode}`,
            body: `A partner opened a ${dispute.category} dispute for lead ${lockedLead.leadCode}.`,
            payload: {
              disputeId: dispute.id,
              disputeCode: dispute.disputeCode,
              leadId: lockedLead.id,
              category: dispute.category,
            },
          })),
        );
      }

      return { disputeId: dispute.id, notificationIds };
    });

    await this.notifications.dispatch(outcome.notificationIds);
    return this.getJoinedDispute(outcome.disputeId);
  }

  async listForPartner(userId: string, query: DisputeListQueryInput) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const conditions: SQL[] = [eq(leadDisputes.raisedByUserId, userId)];
    if (query.status) conditions.push(eq(leadDisputes.status, query.status));
    if (query.category) conditions.push(eq(leadDisputes.category, query.category));
    const whereClause = and(...conditions);

    const rows = await this.loadJoinedDisputes({
      whereClause,
      limit,
      offset: (page - 1) * limit,
    });
    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(leadDisputes)
      .where(whereClause);
    const total = Number(countRow?.total ?? 0);

    return {
      data: rows.map((row) => this.mapJoinedDispute(row)),
      meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) },
    };
  }

  async listAdmin(query: DisputeListQueryInput) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const conditions: SQL[] = [];
    if (query.status) conditions.push(eq(leadDisputes.status, query.status));
    if (query.category) conditions.push(eq(leadDisputes.category, query.category));
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await this.loadJoinedDisputes({
      whereClause,
      limit,
      offset: (page - 1) * limit,
    });
    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(leadDisputes)
      .where(whereClause);
    const total = Number(countRow?.total ?? 0);

    return {
      data: rows.map((row) => this.mapJoinedDispute(row)),
      meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) },
    };
  }

  async resolveAdmin(
    admin: AuthenticatedUser,
    disputeId: string,
    input: DisputeResolveInput,
    meta: RequestAuditMeta,
  ) {
    if (!UUID_REGEX.test(disputeId)) {
      throw new AppError('NOT_FOUND', 'Dispute not found.');
    }
    const now = new Date();

    const outcome = await this.db.transaction(async (tx) => {
      const [dispute] = await tx
        .select()
        .from(leadDisputes)
        .where(eq(leadDisputes.id, disputeId))
        .limit(1)
        .for('update');
      if (!dispute) throw new AppError('NOT_FOUND', 'Dispute not found.');
      if (dispute.status !== 'OPEN' && dispute.status !== 'UNDER_REVIEW') {
        throw new AppError(
          'INVALID_STATE_TRANSITION',
          `Dispute with status ${dispute.status} cannot be resolved again.`,
        );
      }

      const [lead] = await tx
        .select()
        .from(leads)
        .where(eq(leads.id, dispute.leadId))
        .limit(1)
        .for('update');
      if (!lead) throw new AppError('NOT_FOUND', 'Lead not found.');

      let resultingLeadStatus: LeadRow['status'] = lead.status;
      let leadChanged = false;

      if (input.leadStatus && input.leadStatus !== lead.status) {
        if (!canTransitionLead(lead.status, input.leadStatus)) {
          throw new AppError(
            'INVALID_STATE_TRANSITION',
            `Lead cannot transition from ${lead.status} to ${input.leadStatus}.`,
            { currentStatus: lead.status, targetStatus: input.leadStatus },
          );
        }
        const patch: Partial<typeof leads.$inferInsert> = { status: input.leadStatus };
        if (input.leadStatus === 'ACCEPTED') {
          const [terms] = await tx
            .select({ leadProtectionDays: leadCommercialTerms.leadProtectionDays })
            .from(leadCommercialTerms)
            .where(eq(leadCommercialTerms.leadId, lead.id))
            .limit(1);
          const respondedAt = lead.builderRespondedAt ?? now;
          patch.builderRespondedAt = respondedAt;
          patch.protectionExpiresAt =
            lead.protectionExpiresAt ??
            (terms
              ? new Date(respondedAt.getTime() + terms.leadProtectionDays * DAY_MS)
              : null);
          patch.closedAt = null;
        } else if (input.leadStatus === 'REJECTED') {
          patch.builderRespondedAt = lead.builderRespondedAt ?? now;
          patch.builderRejectionReason = input.resolutionNote;
          patch.protectionExpiresAt = null;
          patch.closedAt = now;
        } else if (input.leadStatus === 'EXPIRED' || input.leadStatus === 'CANCELLED') {
          patch.closedAt = now;
        } else {
          patch.closedAt = null;
        }

        const [updatedLead] = await tx
          .update(leads)
          .set(patch)
          .where(eq(leads.id, lead.id))
          .returning();
        resultingLeadStatus = updatedLead.status;
        leadChanged = true;

        await tx.insert(leadStatusHistory).values({
          leadId: lead.id,
          fromStatus: lead.status,
          toStatus: input.leadStatus,
          actorUserId: admin.userId,
          actorRole: admin.role,
          reason: input.resolutionNote,
          metadata: {
            disputeId: dispute.id,
            disputeCode: dispute.disputeCode,
            resolutionStatus: input.status,
          },
        });

        await this.audit.log(
          {
            actorUserId: admin.userId,
            actorRole: admin.role,
            action: 'LEAD_STATUS_CHANGED_BY_DISPUTE',
            entityType: 'lead',
            entityId: lead.id,
            beforeJson: { status: lead.status },
            afterJson: {
              status: input.leadStatus,
              disputeId: dispute.id,
              disputeCode: dispute.disputeCode,
              resolutionNote: input.resolutionNote,
            },
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
          },
          tx,
        );
      } else if (lead.status === 'DISPUTED' && !input.leadStatus) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Select the resulting lead status when resolving a disputed lead.',
        );
      }

      const [updatedDispute] = await tx
        .update(leadDisputes)
        .set({
          status: input.status,
          assignedAdminId: admin.userId,
          resolutionNote: input.resolutionNote,
          resolvedAt: now,
        })
        .where(eq(leadDisputes.id, dispute.id))
        .returning();

      await this.audit.log(
        {
          actorUserId: admin.userId,
          actorRole: admin.role,
          action: 'DISPUTE_RESOLVED',
          entityType: 'lead_dispute',
          entityId: dispute.id,
          beforeJson: { status: dispute.status, leadStatus: lead.status },
          afterJson: {
            status: updatedDispute.status,
            resolutionNote: input.resolutionNote,
            leadStatus: resultingLeadStatus,
            leadChanged,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
        },
        tx,
      );

      const recipientIds = new Set<string>([dispute.raisedByUserId]);
      if (leadChanged) recipientIds.add(lead.partnerUserId);
      const notificationIds = await this.notifications.enqueue(
        tx,
        [...recipientIds].map((userId) => ({
          userId,
          templateKey: 'DISPUTE_RESOLVED',
          title: `Dispute ${dispute.disputeCode} resolved`,
          body: `Dispute ${dispute.disputeCode} is now ${input.status}. Resolution: ${input.resolutionNote}`,
          payload: {
            disputeId: dispute.id,
            disputeCode: dispute.disputeCode,
            status: input.status,
            leadId: lead.id,
            leadStatus: resultingLeadStatus,
          },
        })),
      );

      return { disputeId: dispute.id, notificationIds };
    });

    await this.notifications.dispatch(outcome.notificationIds);
    return this.getJoinedDispute(outcome.disputeId);
  }

  private async getJoinedDispute(disputeId: string) {
    const rows = await this.loadJoinedDisputes({
      whereClause: eq(leadDisputes.id, disputeId),
      limit: 1,
      offset: 0,
    });
    if (!rows[0]) throw new AppError('NOT_FOUND', 'Dispute not found.');
    return this.mapJoinedDispute(rows[0]);
  }

  private async loadJoinedDisputes(params: {
    whereClause: SQL | undefined;
    limit: number;
    offset: number;
  }) {
    return this.db
      .select({
        dispute: leadDisputes,
        leadCode: leads.leadCode,
        leadStatus: leads.status,
        leadBuyerName: leads.buyerFullName,
        leadBuyerPhoneE164: leads.buyerPhoneE164,
        projectId: leads.projectId,
        projectTitle: projects.title,
        builderId: leads.builderId,
        builderBrandName: builders.brandName,
        raisedByFullName: users.fullName,
        raisedByEmail: users.email,
        raisedByPhoneE164: users.phoneE164,
      })
      .from(leadDisputes)
      .innerJoin(leads, eq(leadDisputes.leadId, leads.id))
      .innerJoin(projects, eq(leads.projectId, projects.id))
      .innerJoin(builders, eq(leads.builderId, builders.id))
      .innerJoin(users, eq(leadDisputes.raisedByUserId, users.id))
      .where(params.whereClause)
      .orderBy(asc(leadDisputes.status), desc(leadDisputes.createdAt))
      .limit(params.limit)
      .offset(params.offset);
  }

  private mapJoinedDispute(row: Awaited<ReturnType<DisputesService['loadJoinedDisputes']>>[number]) {
    return {
      id: row.dispute.id,
      disputeCode: row.dispute.disputeCode,
      leadId: row.dispute.leadId,
      leadCode: row.leadCode,
      leadStatus: row.leadStatus,
      leadBuyerName: row.leadBuyerName,
      leadBuyerPhoneE164: row.leadBuyerPhoneE164,
      competingLeadId: row.dispute.competingLeadId,
      projectId: row.projectId,
      projectTitle: row.projectTitle,
      builderId: row.builderId,
      builderBrandName: row.builderBrandName,
      raisedByUserId: row.dispute.raisedByUserId,
      raisedByFullName: row.raisedByFullName,
      raisedByEmail: row.raisedByEmail,
      raisedByPhoneE164: row.raisedByPhoneE164,
      category: row.dispute.category,
      description: row.dispute.description,
      evidenceStorageKeys: row.dispute.evidenceStorageKeys,
      status: row.dispute.status,
      assignedAdminId: row.dispute.assignedAdminId,
      resolutionNote: row.dispute.resolutionNote,
      resolvedAt: row.dispute.resolvedAt?.toISOString() ?? null,
      createdAt: row.dispute.createdAt.toISOString(),
      updatedAt: row.dispute.updatedAt.toISOString(),
    };
  }
}
