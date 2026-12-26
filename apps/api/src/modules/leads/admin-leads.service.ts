import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import {
  BRAND,
  type AdminLeadListQueryInput,
  type AdminOverrideLeadInput,
} from '@propnexa/shared';
import { AppError } from '../../common/errors/app-error';
import type { RequestAuditMeta } from '../../common/http-request-meta';
import type { AuthenticatedUser } from '../../common/types/authenticated-request';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import {
  builders,
  buyerConsents,
  leadCommercialTerms,
  leadDisputes,
  leadStatusHistory,
  leads,
  projects,
  users,
} from '../../db/schema';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { canTransitionLead } from './lead-state';
import {
  toConsentSummaryDto,
  toLeadBaseDto,
  toLeadCommercialTermsDto,
  toLeadHistoryDto,
  type LeadRow,
} from './lead-mappers';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 24 * 60 * 60 * 1000;

interface AdminLeadJoinRow {
  lead: LeadRow;
  projectTitle: string;
  projectSlug: string;
  builderBrandName: string;
  partnerFullName: string;
  partnerEmail: string | null;
  partnerPhoneE164: string;
}

@Injectable()
export class AdminLeadsService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async listLeads(query: AdminLeadListQueryInput) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const now = new Date();
    const conditions: SQL[] = [];

    if (query.status) conditions.push(eq(leads.status, query.status));
    if (query.route) conditions.push(eq(leads.commissionRoute, query.route));
    if (query.sameBuilder === 'true') conditions.push(eq(leads.isSameBuilderExistingLead, true));
    if (query.sameBuilder === 'false') {
      conditions.push(eq(leads.isSameBuilderExistingLead, false));
    }
    if (query.slaBreached === 'true') {
      conditions.push(eq(leads.status, 'SUBMITTED'));
      conditions.push(sql`${leads.slaDueAt} < ${now}`);
    }
    if (query.slaBreached === 'false') {
      conditions.push(
        sql`NOT (${leads.status} = 'SUBMITTED' AND ${leads.slaDueAt} < ${now})`,
      );
    }
    if (query.search) {
      const pattern = `%${query.search}%`;
      const searchClause = or(
        ilike(leads.leadCode, pattern),
        ilike(leads.buyerFullName, pattern),
        ilike(leads.buyerPhoneE164, pattern),
        ilike(projects.title, pattern),
        ilike(builders.brandName, pattern),
        ilike(users.fullName, pattern),
        ilike(users.email, pattern),
      );
      if (searchClause) conditions.push(searchClause);
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await this.db
      .select({
        lead: leads,
        projectTitle: projects.title,
        projectSlug: projects.slug,
        builderBrandName: builders.brandName,
        partnerFullName: users.fullName,
        partnerEmail: users.email,
        partnerPhoneE164: users.phoneE164,
      })
      .from(leads)
      .innerJoin(projects, eq(leads.projectId, projects.id))
      .innerJoin(builders, eq(leads.builderId, builders.id))
      .innerJoin(users, eq(leads.partnerUserId, users.id))
      .where(whereClause)
      .orderBy(desc(leads.submittedAt))
      .limit(limit)
      .offset((page - 1) * limit);

    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(leads)
      .innerJoin(projects, eq(leads.projectId, projects.id))
      .innerJoin(builders, eq(leads.builderId, builders.id))
      .innerJoin(users, eq(leads.partnerUserId, users.id))
      .where(whereClause);
    const total = Number(countRow?.total ?? 0);

    const leadIds = rows.map((row) => row.lead.id);
    const termsRows =
      leadIds.length > 0
        ? await this.db
            .select()
            .from(leadCommercialTerms)
            .where(inArray(leadCommercialTerms.leadId, leadIds))
        : [];
    const consentRows =
      leadIds.length > 0
        ? await this.db
            .select()
            .from(buyerConsents)
            .where(inArray(buyerConsents.leadId, leadIds))
        : [];
    const termsByLead = new Map(termsRows.map((row) => [row.leadId, row]));
    const consentByLead = new Map(consentRows.map((row) => [row.leadId, row]));

    return {
      data: rows.map((row) => ({
        ...this.mapAdminLead(row),
        slaBreached:
          row.lead.status === 'SUBMITTED' && row.lead.slaDueAt.getTime() < now.getTime(),
        commercialTerms: toLeadCommercialTermsDto(termsByLead.get(row.lead.id)),
        consent: toConsentSummaryDto(consentByLead.get(row.lead.id)),
      })),
      meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) },
    };
  }

  async getLeadById(leadId: string) {
    if (!UUID_REGEX.test(leadId)) {
      throw new AppError('NOT_FOUND', 'Lead not found.');
    }
    const joined = await this.loadJoinedLead(leadId);
    if (!joined) throw new AppError('NOT_FOUND', 'Lead not found.');

    const [terms] = await this.db
      .select()
      .from(leadCommercialTerms)
      .where(eq(leadCommercialTerms.leadId, leadId))
      .limit(1);
    const [consent] = await this.db
      .select()
      .from(buyerConsents)
      .where(eq(buyerConsents.leadId, leadId))
      .limit(1);
    const history = await this.db
      .select()
      .from(leadStatusHistory)
      .where(eq(leadStatusHistory.leadId, leadId))
      .orderBy(asc(leadStatusHistory.createdAt), asc(leadStatusHistory.id));
    const disputes = await this.db
      .select()
      .from(leadDisputes)
      .where(eq(leadDisputes.leadId, leadId))
      .orderBy(desc(leadDisputes.createdAt));

    const now = new Date();
    return {
      ...this.mapAdminLead(joined),
      slaBreached:
        joined.lead.status === 'SUBMITTED' && joined.lead.slaDueAt.getTime() < now.getTime(),
      commercialTerms: toLeadCommercialTermsDto(terms),
      consent: toConsentSummaryDto(consent),
      history: history.map(toLeadHistoryDto),
      disputes: disputes.map((dispute) => ({
        id: dispute.id,
        disputeCode: dispute.disputeCode,
        category: dispute.category,
        status: dispute.status,
        description: dispute.description,
        resolutionNote: dispute.resolutionNote,
        resolvedAt: dispute.resolvedAt?.toISOString() ?? null,
        createdAt: dispute.createdAt.toISOString(),
      })),
    };
  }

  async overrideStatus(
    admin: AuthenticatedUser,
    leadId: string,
    input: AdminOverrideLeadInput,
    meta: RequestAuditMeta,
  ) {
    if (!UUID_REGEX.test(leadId)) {
      throw new AppError('NOT_FOUND', 'Lead not found.');
    }
    const now = new Date();

    const outcome = await this.db.transaction(async (tx) => {
      const [lead] = await tx
        .select()
        .from(leads)
        .where(eq(leads.id, leadId))
        .limit(1)
        .for('update');
      if (!lead) throw new AppError('NOT_FOUND', 'Lead not found.');
      if (lead.status === input.status || !canTransitionLead(lead.status, input.status)) {
        throw new AppError(
          'INVALID_STATE_TRANSITION',
          `Lead cannot transition from ${lead.status} to ${input.status}.`,
          { currentStatus: lead.status, targetStatus: input.status },
        );
      }

      const patch: Partial<typeof leads.$inferInsert> = { status: input.status };

      if (input.status === 'ACCEPTED') {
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
      } else if (input.status === 'REJECTED') {
        patch.builderRespondedAt = lead.builderRespondedAt ?? now;
        patch.builderRejectionReason = input.reason;
        patch.protectionExpiresAt = null;
        patch.closedAt = now;
      } else if (input.status === 'EXPIRED' || input.status === 'CANCELLED') {
        patch.closedAt = now;
      } else if (input.status === 'DISPUTED') {
        patch.closedAt = null;
      } else {
        patch.closedAt = null;
      }

      const [updated] = await tx
        .update(leads)
        .set(patch)
        .where(eq(leads.id, lead.id))
        .returning();

      await tx.insert(leadStatusHistory).values({
        leadId: lead.id,
        fromStatus: lead.status,
        toStatus: input.status,
        actorUserId: admin.userId,
        actorRole: admin.role,
        reason: input.reason,
        metadata: { leadCode: lead.leadCode, adminOverride: true },
      });

      await this.audit.log(
        {
          actorUserId: admin.userId,
          actorRole: admin.role,
          action: 'LEAD_ADMIN_OVERRIDE',
          entityType: 'lead',
          entityId: lead.id,
          beforeJson: { status: lead.status },
          afterJson: {
            leadId: lead.id,
            leadCode: lead.leadCode,
            status: updated.status,
            reason: input.reason,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
        },
        tx,
      );

      const notificationIds = await this.notifications.enqueue(tx, [
        {
          userId: lead.partnerUserId,
          templateKey: 'LEAD_STATUS_OVERRIDDEN',
          title: `Lead ${lead.leadCode} status updated by ${BRAND.name}`,
          body: `${BRAND.name} operations changed lead ${lead.leadCode} from ${lead.status} to ${input.status}. Reason: ${input.reason}`,
          payload: {
            leadId: lead.id,
            leadCode: lead.leadCode,
            status: input.status,
            previousStatus: lead.status,
          },
        },
      ]);

      return { leadId: lead.id, notificationIds };
    });

    await this.notifications.dispatch(outcome.notificationIds);
    return this.getLeadById(outcome.leadId);
  }

  private mapAdminLead(row: AdminLeadJoinRow) {
    return {
      ...toLeadBaseDto(row.lead),
      projectTitle: row.projectTitle,
      projectSlug: row.projectSlug,
      builderBrandName: row.builderBrandName,
      partnerFullName: row.partnerFullName,
      partnerEmail: row.partnerEmail,
      partnerPhoneE164: row.partnerPhoneE164,
    };
  }

  private async loadJoinedLead(leadId: string): Promise<AdminLeadJoinRow | null> {
    const [row] = await this.db
      .select({
        lead: leads,
        projectTitle: projects.title,
        projectSlug: projects.slug,
        builderBrandName: builders.brandName,
        partnerFullName: users.fullName,
        partnerEmail: users.email,
        partnerPhoneE164: users.phoneE164,
      })
      .from(leads)
      .innerJoin(projects, eq(leads.projectId, projects.id))
      .innerJoin(builders, eq(leads.builderId, builders.id))
      .innerJoin(users, eq(leads.partnerUserId, users.id))
      .where(eq(leads.id, leadId))
      .limit(1);
    return row ?? null;
  }
}
