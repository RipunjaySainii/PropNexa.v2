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
import type {
  LeadListQueryInput,
  LeadMilestoneInput,
  RejectLeadInput,
} from '@propnexa/shared';
import { AppError } from '../../common/errors/app-error';
import type { RequestAuditMeta } from '../../common/http-request-meta';
import type { AuthenticatedUser } from '../../common/types/authenticated-request';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import {
  bookings,
  builderMembers,
  builders,
  buyerConsents,
  leadCommercialTerms,
  leadStatusHistory,
  leads,
  projects,
  users,
} from '../../db/schema';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  canTransitionLead,
  nextMilestoneStatus,
} from './lead-state';
import {
  toConsentSummaryDto,
  toLeadBaseDto,
  toLeadCommercialTermsDto,
  toLeadHistoryDto,
  type LeadRow,
} from './lead-mappers';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 24 * 60 * 60 * 1000;

interface BuilderLeadJoinRow {
  lead: LeadRow;
  projectTitle: string;
  projectSlug: string;
  builderBrandName: string;
}

@Injectable()
export class BuilderLeadsService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private async requireBuilderIds(userId: string): Promise<string[]> {
    const rows = await this.db
      .select({ builderId: builderMembers.builderId })
      .from(builderMembers)
      .where(and(eq(builderMembers.userId, userId), eq(builderMembers.isActive, true)));
    if (rows.length === 0) {
      throw new AppError(
        'FORBIDDEN_ROLE',
        'No active builder membership is associated with this account.',
      );
    }
    return [...new Set(rows.map((row) => row.builderId))];
  }

  async listLeads(userId: string, query: LeadListQueryInput) {
    const builderIds = await this.requireBuilderIds(userId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const conditions: SQL[] = [inArray(leads.builderId, builderIds)];
    if (query.status) conditions.push(eq(leads.status, query.status));
    if (query.search) {
      const pattern = `%${query.search}%`;
      const searchClause = or(
        ilike(leads.leadCode, pattern),
        ilike(leads.buyerFullName, pattern),
        ilike(leads.buyerPhoneE164, pattern),
        ilike(projects.title, pattern),
      );
      if (searchClause) conditions.push(searchClause);
    }
    const whereClause = and(...conditions);

    const rows = await this.db
      .select({
        lead: leads,
        projectTitle: projects.title,
        projectSlug: projects.slug,
        builderBrandName: builders.brandName,
      })
      .from(leads)
      .innerJoin(projects, eq(leads.projectId, projects.id))
      .innerJoin(builders, eq(leads.builderId, builders.id))
      .where(whereClause)
      .orderBy(asc(leads.slaDueAt), desc(leads.submittedAt))
      .limit(limit)
      .offset((page - 1) * limit);

    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(leads)
      .innerJoin(projects, eq(leads.projectId, projects.id))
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
        ...toLeadBaseDto(row.lead),
        projectTitle: row.projectTitle,
        projectSlug: row.projectSlug,
        builderBrandName: row.builderBrandName,
        commercialTerms: toLeadCommercialTermsDto(termsByLead.get(row.lead.id)),
        consent: toConsentSummaryDto(consentByLead.get(row.lead.id)),
      })),
      meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) },
    };
  }

  async getLeadById(userId: string, leadId: string) {
    if (!UUID_REGEX.test(leadId)) {
      throw new AppError('NOT_FOUND', 'Lead not found.');
    }
    const builderIds = await this.requireBuilderIds(userId);
    const joined = await this.loadJoinedLead(leadId);
    if (!joined) throw new AppError('NOT_FOUND', 'Lead not found.');
    if (!builderIds.includes(joined.lead.builderId)) {
      throw new AppError('CROSS_TENANT_FORBIDDEN', 'This lead belongs to another builder.');
    }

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

    return {
      ...toLeadBaseDto(joined.lead),
      projectTitle: joined.projectTitle,
      projectSlug: joined.projectSlug,
      builderBrandName: joined.builderBrandName,
      commercialTerms: toLeadCommercialTermsDto(terms),
      consent: toConsentSummaryDto(consent),
      history: history.map(toLeadHistoryDto),
    };
  }

  async acceptLead(user: AuthenticatedUser, leadId: string, meta: RequestAuditMeta) {
    return this.applyBuilderTransition({
      user,
      leadId,
      target: 'ACCEPTED',
      action: 'LEAD_ACCEPTED',
      templateKey: 'LEAD_ACCEPTED',
      meta,
    });
  }

  async rejectLead(
    user: AuthenticatedUser,
    leadId: string,
    input: RejectLeadInput,
    meta: RequestAuditMeta,
  ) {
    return this.applyBuilderTransition({
      user,
      leadId,
      target: 'REJECTED',
      reason: input.reason,
      action: 'LEAD_REJECTED',
      templateKey: 'LEAD_REJECTED',
      meta,
    });
  }

  async moveMilestone(
    user: AuthenticatedUser,
    leadId: string,
    input: LeadMilestoneInput,
    meta: RequestAuditMeta,
  ) {
    return this.applyBuilderTransition({
      user,
      leadId,
      target: input.status,
      action: 'LEAD_MILESTONE_UPDATED',
      templateKey: 'LEAD_MILESTONE_UPDATED',
      meta,
      requireMilestoneChain: true,
    });
  }

  async getDashboard(userId: string) {
    const builderIds = await this.requireBuilderIds(userId);
    const now = new Date();

    const statusRows = await this.db
      .select({ status: leads.status, count: sql<number>`count(*)::int` })
      .from(leads)
      .where(inArray(leads.builderId, builderIds))
      .groupBy(leads.status);
    const counts = new Map<string, number>(
      statusRows.map((row) => [row.status, Number(row.count)]),
    );

    const [pendingRow] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(leads)
      .where(
        and(
          inArray(leads.builderId, builderIds),
          eq(leads.status, 'SUBMITTED'),
          sql`${leads.slaDueAt} < ${now}`,
        ),
      );

    const pendingLeads = await this.db
      .select({
        id: leads.id,
        leadCode: leads.leadCode,
        projectTitle: projects.title,
        buyerFullName: leads.buyerFullName,
        slaDueAt: leads.slaDueAt,
        status: leads.status,
      })
      .from(leads)
      .innerJoin(projects, eq(leads.projectId, projects.id))
      .where(and(inArray(leads.builderId, builderIds), eq(leads.status, 'SUBMITTED')))
      .orderBy(asc(leads.slaDueAt))
      .limit(25);

    const [siteVisitRow] = await this.db
      .select({ count: sql<number>`count(distinct ${leadStatusHistory.leadId})::int` })
      .from(leadStatusHistory)
      .innerJoin(leads, eq(leadStatusHistory.leadId, leads.id))
      .where(
        and(
          inArray(leads.builderId, builderIds),
          eq(leadStatusHistory.toStatus, 'SITE_VISIT'),
        ),
      );

    const [bookingsRow] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(bookings)
      .where(
        and(
          inArray(bookings.builderId, builderIds),
          eq(bookings.status, 'SUBMITTED'),
        ),
      );

    const projectAnalyticsRows = await this.db
      .select({
        projectId: projects.id,
        projectTitle: projects.title,
        projectSlug: projects.slug,
        approvalStatus: projects.approvalStatus,
        totalLeads: sql<number>`count(${leads.id})::int`,
        acceptedLeads: sql<number>`count(${leads.id}) filter (where ${leads.status} in ('ACCEPTED', 'SITE_VISIT', 'NEGOTIATION', 'BOOKED'))::int`,
        bookedLeads: sql<number>`count(${leads.id}) filter (where ${leads.status} = 'BOOKED')::int`,
        rejectedOrExpiredLeads: sql<number>`count(${leads.id}) filter (where ${leads.status} in ('REJECTED', 'EXPIRED'))::int`,
      })
      .from(projects)
      .leftJoin(leads, eq(leads.projectId, projects.id))
      .where(inArray(projects.builderId, builderIds))
      .groupBy(projects.id, projects.title, projects.slug, projects.approvalStatus)
      .orderBy(desc(sql`count(${leads.id})`), asc(projects.title));

    const partnerPerformanceRows = await this.db
      .select({
        partnerUserId: leads.partnerUserId,
        partnerName: users.fullName,
        totalLeads: sql<number>`count(*)::int`,
        acceptedLeads: sql<number>`count(*) filter (where ${leads.status} in ('ACCEPTED', 'SITE_VISIT', 'NEGOTIATION', 'BOOKED'))::int`,
        bookedLeads: sql<number>`count(*) filter (where ${leads.status} = 'BOOKED')::int`,
      })
      .from(leads)
      .innerJoin(users, eq(leads.partnerUserId, users.id))
      .where(inArray(leads.builderId, builderIds))
      .groupBy(leads.partnerUserId, users.fullName)
      .orderBy(
        desc(sql`count(*) filter (where ${leads.status} = 'BOOKED')`),
        desc(sql`count(*)`),
        asc(users.fullName),
      )
      .limit(20);

    return {
      generatedAt: now.toISOString(),
      metrics: {
        pendingSlaLeads: counts.get('SUBMITTED') ?? 0,
        overdueSlaLeads: Number(pendingRow?.count ?? 0),
        acceptedLeads: counts.get('ACCEPTED') ?? 0,
        siteVisitLeads: counts.get('SITE_VISIT') ?? 0,
        negotiationLeads: counts.get('NEGOTIATION') ?? 0,
        totalSiteVisits: Number(siteVisitRow?.count ?? 0),
        bookingsAwaitingVerification: Number(bookingsRow?.count ?? 0),
      },
      slaAlerts: pendingLeads.map((row) => {
        const diffMs = row.slaDueAt.getTime() - now.getTime();
        return {
          leadId: row.id,
          leadCode: row.leadCode,
          projectTitle: row.projectTitle,
          buyerFullName: row.buyerFullName,
          slaDueAt: row.slaDueAt.toISOString(),
          overdue: diffMs < 0,
          minutesRemaining: Math.floor(diffMs / 60000),
        };
      }),
      projectAnalytics: projectAnalyticsRows.map((row) => {
        const total = Number(row.totalLeads ?? 0);
        const booked = Number(row.bookedLeads ?? 0);
        return {
          projectId: row.projectId,
          projectTitle: row.projectTitle,
          projectSlug: row.projectSlug,
          approvalStatus: row.approvalStatus,
          totalLeads: total,
          acceptedLeads: Number(row.acceptedLeads ?? 0),
          bookedLeads: booked,
          rejectedOrExpiredLeads: Number(row.rejectedOrExpiredLeads ?? 0),
          conversionRateBps: total > 0 ? Math.round((booked * 10000) / total) : 0,
        };
      }),
      partnerPerformance: partnerPerformanceRows.map((row) => {
        const total = Number(row.totalLeads ?? 0);
        const booked = Number(row.bookedLeads ?? 0);
        return {
          partnerUserId: row.partnerUserId,
          partnerName: row.partnerName,
          totalLeads: total,
          acceptedLeads: Number(row.acceptedLeads ?? 0),
          bookedLeads: booked,
          conversionRateBps: total > 0 ? Math.round((booked * 10000) / total) : 0,
        };
      }),
    };
  }

  private async applyBuilderTransition(params: {
    user: AuthenticatedUser;
    leadId: string;
    target: 'ACCEPTED' | 'REJECTED' | 'SITE_VISIT' | 'NEGOTIATION';
    reason?: string;
    action: string;
    templateKey: string;
    meta: RequestAuditMeta;
    requireMilestoneChain?: boolean;
  }) {
    if (!UUID_REGEX.test(params.leadId)) {
      throw new AppError('NOT_FOUND', 'Lead not found.');
    }
    const builderIds = await this.requireBuilderIds(params.user.userId);
    const now = new Date();

    const outcome = await this.db.transaction(async (tx) => {
      const [lead] = await tx
        .select()
        .from(leads)
        .where(eq(leads.id, params.leadId))
        .limit(1)
        .for('update');
      if (!lead) throw new AppError('NOT_FOUND', 'Lead not found.');
      if (!builderIds.includes(lead.builderId)) {
        throw new AppError('CROSS_TENANT_FORBIDDEN', 'This lead belongs to another builder.');
      }

      if (params.requireMilestoneChain) {
        const expected = nextMilestoneStatus(lead.status);
        if (expected !== params.target) {
          throw new AppError(
            'INVALID_STATE_TRANSITION',
            `Lead cannot move from ${lead.status} to ${params.target}.`,
            { currentStatus: lead.status, targetStatus: params.target },
          );
        }
      } else if (!canTransitionLead(lead.status, params.target)) {
        throw new AppError(
          'INVALID_STATE_TRANSITION',
          `Lead cannot transition from ${lead.status} to ${params.target}.`,
          { currentStatus: lead.status, targetStatus: params.target },
        );
      }

      const patch: Partial<typeof leads.$inferInsert> = { status: params.target };

      if (params.target === 'ACCEPTED') {
        const [terms] = await tx
          .select({ leadProtectionDays: leadCommercialTerms.leadProtectionDays })
          .from(leadCommercialTerms)
          .where(eq(leadCommercialTerms.leadId, lead.id))
          .limit(1);
        if (!terms) {
          throw new AppError('NOT_FOUND', 'Lead commercial snapshot not found.');
        }
        patch.builderRespondedAt = now;
        patch.protectionExpiresAt = new Date(
          now.getTime() + terms.leadProtectionDays * DAY_MS,
        );
        patch.closedAt = null;
      } else if (params.target === 'REJECTED') {
        patch.builderRespondedAt = now;
        patch.builderRejectionReason = params.reason ?? 'Rejected by builder';
        patch.protectionExpiresAt = null;
        patch.closedAt = now;
      }

      const [updated] = await tx
        .update(leads)
        .set(patch)
        .where(eq(leads.id, lead.id))
        .returning();

      await tx.insert(leadStatusHistory).values({
        leadId: lead.id,
        fromStatus: lead.status,
        toStatus: params.target,
        actorUserId: params.user.userId,
        actorRole: params.user.role,
        reason:
          params.target === 'REJECTED'
            ? patch.builderRejectionReason ?? params.reason ?? null
            : null,
        metadata: {
          leadCode: lead.leadCode,
          ...(params.requireMilestoneChain ? { milestone: true } : {}),
        },
      });

      await this.audit.log(
        {
          actorUserId: params.user.userId,
          actorRole: params.user.role,
          action: params.action,
          entityType: 'lead',
          entityId: lead.id,
          beforeJson: { status: lead.status },
          afterJson: {
            leadId: lead.id,
            leadCode: lead.leadCode,
            status: updated.status,
            ...(params.reason ? { reason: params.reason } : {}),
            ...(updated.protectionExpiresAt
              ? { protectionExpiresAt: updated.protectionExpiresAt.toISOString() }
              : {}),
          },
          requestId: params.meta.requestId,
          ipAddress: params.meta.ipAddress,
        },
        tx,
      );

      const notificationIds = await this.notifications.enqueue(tx, [
        {
          userId: lead.partnerUserId,
          templateKey: params.templateKey,
          title: `Lead ${lead.leadCode} updated to ${params.target}`,
          body:
            params.target === 'REJECTED'
              ? `Builder rejected lead ${lead.leadCode}: ${patch.builderRejectionReason}`
              : `Builder moved lead ${lead.leadCode} to ${params.target}.`,
          payload: {
            leadId: lead.id,
            leadCode: lead.leadCode,
            projectId: lead.projectId,
            status: params.target,
          },
        },
      ]);

      return { leadId: lead.id, notificationIds };
    });

    await this.notifications.dispatch(outcome.notificationIds);
    return this.getLeadById(params.user.userId, outcome.leadId);
  }

  private async loadJoinedLead(leadId: string): Promise<BuilderLeadJoinRow | null> {
    const [row] = await this.db
      .select({
        lead: leads,
        projectTitle: projects.title,
        projectSlug: projects.slug,
        builderBrandName: builders.brandName,
      })
      .from(leads)
      .innerJoin(projects, eq(leads.projectId, projects.id))
      .innerJoin(builders, eq(leads.builderId, builders.id))
      .where(eq(leads.id, leadId))
      .limit(1);
    return row ?? null;
  }
}
