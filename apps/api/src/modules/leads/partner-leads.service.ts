import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import {
  ACTIVE_LEAD_STATUSES,
  CONSENT_VERSION,
  type ConsentOtpRequestInput,
  type ConsentOtpResponse,
  type CreateLeadInput,
  type LeadListQueryInput,
} from '@propnexa/shared';
import { AppConfigService } from '../../config/app-config.service';
import { hashBuyerPhone } from '../../common/crypto/token-hash';
import { isPgUniqueViolation } from '../../common/database/pg-error';
import { AppError } from '../../common/errors/app-error';
import type { RequestAuditMeta } from '../../common/http-request-meta';
import type { AuthenticatedUser } from '../../common/types/authenticated-request';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import {
  builderMembers,
  builders,
  buyerConsents,
  commissionMandates,
  leadCommercialTerms,
  leadStatusHistory,
  leads,
  partnerProfiles,
  projects,
} from '../../db/schema';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ConsentOtpService, type ConsumeConsentOtpOutcome } from './consent-otp.service';
import {
  toConsentSummaryDto,
  toLeadBaseDto,
  toLeadCommercialTermsDto,
  toLeadHistoryDto,
  type LeadRow,
} from './lead-mappers';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface PartnerLeadJoinRow {
  lead: LeadRow;
  projectTitle: string;
  projectSlug: string;
  builderBrandName: string;
}

@Injectable()
export class PartnerLeadsService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly config: AppConfigService,
    private readonly consentOtp: ConsentOtpService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  sendConsentOtp(
    user: AuthenticatedUser,
    input: ConsentOtpRequestInput,
    meta: RequestAuditMeta,
  ): Promise<ConsentOtpResponse> {
    return this.consentOtp.sendConsentOtp(user, input, meta);
  }

  async createLead(
    user: AuthenticatedUser,
    input: CreateLeadInput,
    meta: RequestAuditMeta,
  ) {
    const now = new Date();
    const phoneE164 = input.buyerPhone;
    const buyerPhoneHash = hashBuyerPhone(phoneE164, this.config.env.PHONE_HASH_PEPPER);

    type RegistrationOutcome =
      | { ok: true; leadId: string; notificationIds: string[] }
      | { ok: false; otpReason: Extract<ConsumeConsentOtpOutcome, { ok: false }>['reason'] };

    let outcome: RegistrationOutcome;

    try {
      outcome = await this.db.transaction(async (tx): Promise<RegistrationOutcome> => {
        const [partner] = await tx
          .select({ kycStatus: partnerProfiles.kycStatus })
          .from(partnerProfiles)
          .where(eq(partnerProfiles.userId, user.userId))
          .limit(1);
        if (!partner || partner.kycStatus !== 'APPROVED') {
          throw new AppError(
            'PARTNER_KYC_REQUIRED',
            'Partner KYC must be APPROVED to register buyer leads.',
          );
        }

        const [project] = await tx
          .select({
            id: projects.id,
            title: projects.title,
            builderId: projects.builderId,
            builderBrandName: builders.brandName,
          })
          .from(projects)
          .innerJoin(builders, eq(projects.builderId, builders.id))
          .where(and(eq(projects.id, input.projectId), eq(projects.approvalStatus, 'LIVE')))
          .limit(1);
        if (!project) {
          throw new AppError('NOT_FOUND', 'Live project not found.');
        }

        const [mandate] = await tx
          .select()
          .from(commissionMandates)
          .where(
            and(
              eq(commissionMandates.projectId, project.id),
              eq(commissionMandates.route, input.commissionRoute),
              eq(commissionMandates.isActive, true),
              isNull(commissionMandates.effectiveTo),
              lte(commissionMandates.effectiveFrom, now),
            ),
          )
          .orderBy(desc(commissionMandates.versionNumber))
          .limit(1);
        if (!mandate) {
          throw new AppError(
            'MANDATE_NOT_ACTIVE',
            `No active ${input.commissionRoute} mandate exists for this project.`,
          );
        }

        const [existingLead] = await tx
          .select({ id: leads.id })
          .from(leads)
          .where(
            and(
              eq(leads.projectId, project.id),
              eq(leads.buyerPhoneHash, buyerPhoneHash),
              inArray(leads.status, [...ACTIVE_LEAD_STATUSES]),
            ),
          )
          .limit(1);
        if (existingLead) {
          throw new AppError(
            'DUPLICATE_ACTIVE_LEAD',
            'An active lead already exists for this buyer and project.',
            { duplicateFound: true },
          );
        }

        const otp = await this.consentOtp.consumeInTransaction(tx, {
          challengeId: input.consentChallengeId,
          phoneE164,
          projectId: project.id,
          code: input.consentOtpCode,
          actorUserId: user.userId,
          actorRole: user.role,
          meta,
        });
        if (!otp.ok) {
          return { ok: false, otpReason: otp.reason };
        }

        const [sameBuilderLead] = await tx
          .select({ id: leads.id })
          .from(leads)
          .where(
            and(
              eq(leads.builderId, project.builderId),
              eq(leads.buyerPhoneHash, buyerPhoneHash),
              inArray(leads.status, [...ACTIVE_LEAD_STATUSES]),
              sql`${leads.projectId} <> ${project.id}`,
            ),
          )
          .limit(1);

        const slaDueAt = new Date(
          now.getTime() + mandate.builderSlaHours * 60 * 60 * 1000,
        );

        const [lead] = await tx
          .insert(leads)
          .values({
            projectId: project.id,
            builderId: project.builderId,
            partnerUserId: user.userId,
            commissionRoute: input.commissionRoute,
            buyerFullName: input.buyerFullName,
            buyerPhoneE164: phoneE164,
            buyerPhoneHash,
            buyerEmail: input.buyerEmail ?? null,
            buyerNotes: input.buyerNotes ?? null,
            isSameBuilderExistingLead: Boolean(sameBuilderLead),
            status: 'SUBMITTED',
            submittedAt: now,
            slaDueAt,
          })
          .returning();

        await tx.insert(buyerConsents).values({
          leadId: lead.id,
          otpChallengeId: otp.challengeId,
          buyerPhoneHash,
          consentVersion: CONSENT_VERSION,
          purposeTextSnapshot: otp.purposeTextSnapshot,
          noticeLanguage: otp.language,
          verifiedVia: 'OTP_SMS',
          consentedAt: otp.verifiedAt,
          ipAddress: meta.ipAddress,
        });

        await tx.insert(leadCommercialTerms).values({
          leadId: lead.id,
          mandateId: mandate.id,
          mandateVersionNumber: mandate.versionNumber,
          commissionRoute: mandate.route,
          builderCommissionBps: mandate.builderCommissionBps,
          basePlatformRetentionBps: mandate.basePlatformRetentionBps,
          tierDiscountsAllowed: mandate.tierDiscountsAllowed,
          qualifyingEventSnapshot: mandate.qualifyingEvent,
          paymentTimelineDays: mandate.paymentTimelineDays,
          deductionsNoteSnapshot: mandate.deductionsNote,
          leadProtectionDays: mandate.leadProtectionDays,
          builderSlaHours: mandate.builderSlaHours,
          snapshottedAt: now,
        });

        await tx.insert(leadStatusHistory).values({
          leadId: lead.id,
          fromStatus: null,
          toStatus: 'SUBMITTED',
          actorUserId: user.userId,
          actorRole: user.role,
          reason: null,
          metadata: { leadCode: lead.leadCode },
        });

        await this.audit.log(
          {
            actorUserId: user.userId,
            actorRole: user.role,
            action: 'LEAD_SUBMITTED',
            entityType: 'lead',
            entityId: lead.id,
            beforeJson: null,
            afterJson: {
              leadId: lead.id,
              leadCode: lead.leadCode,
              projectId: project.id,
              builderId: project.builderId,
              commissionRoute: lead.commissionRoute,
              status: lead.status,
              mandateId: mandate.id,
              mandateVersionNumber: mandate.versionNumber,
              isSameBuilderExistingLead: lead.isSameBuilderExistingLead,
              slaDueAt: slaDueAt.toISOString(),
            },
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
          },
          tx,
        );

        const recipients = await tx
          .select({ userId: builderMembers.userId })
          .from(builderMembers)
          .where(
            and(
              eq(builderMembers.builderId, project.builderId),
              eq(builderMembers.isActive, true),
            ),
          );

        const notificationIds = await this.notifications.enqueue(
          tx,
          recipients.map((recipient) => ({
            userId: recipient.userId,
            templateKey: 'LEAD_SUBMITTED',
            title: `New lead ${lead.leadCode} awaiting response`,
            body: `${project.title} has a new partner lead that requires action before the SLA deadline.`,
            payload: {
              leadId: lead.id,
              leadCode: lead.leadCode,
              projectId: project.id,
              slaDueAt: slaDueAt.toISOString(),
            },
          })),
        );

        return { ok: true, leadId: lead.id, notificationIds };
      });
    } catch (error) {
      if (isPgUniqueViolation(error, 'uq_active_lead_per_project_buyer')) {
        throw new AppError(
          'DUPLICATE_ACTIVE_LEAD',
          'An active lead already exists for this buyer and project.',
          { duplicateFound: true },
        );
      }
      throw error;
    }

    if (!outcome.ok) {
      throw this.mapConsentOtpError(outcome.otpReason);
    }

    await this.notifications.dispatch(outcome.notificationIds);
    return this.getLeadById(user.userId, outcome.leadId);
  }

  async listLeads(userId: string, query: LeadListQueryInput) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const conditions: SQL[] = [eq(leads.partnerUserId, userId)];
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
      .orderBy(desc(leads.submittedAt))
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
    const termsByLead = new Map(termsRows.map((row) => [row.leadId, row]));

    return {
      data: rows.map((row) => ({
        ...toLeadBaseDto(row.lead),
        projectTitle: row.projectTitle,
        projectSlug: row.projectSlug,
        builderBrandName: row.builderBrandName,
        commercialTerms: toLeadCommercialTermsDto(termsByLead.get(row.lead.id)),
      })),
      meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) },
    };
  }

  async getLeadById(userId: string, leadId: string) {
    if (!UUID_REGEX.test(leadId)) {
      throw new AppError('NOT_FOUND', 'Lead not found.');
    }
    const joined = await this.loadJoinedLead(leadId);
    if (!joined) throw new AppError('NOT_FOUND', 'Lead not found.');
    if (joined.lead.partnerUserId !== userId) {
      throw new AppError('CROSS_TENANT_FORBIDDEN', 'This lead belongs to another partner.');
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

  private async loadJoinedLead(leadId: string): Promise<PartnerLeadJoinRow | null> {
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

  private mapConsentOtpError(
    reason: Extract<ConsumeConsentOtpOutcome, { ok: false }>['reason'],
  ): AppError {
    if (reason === 'max_attempts') {
      return new AppError(
        'RATE_LIMITED',
        'Maximum buyer consent OTP verification attempts exceeded. Request a new OTP.',
      );
    }
    if (reason === 'expired') {
      return new AppError('CONSENT_OTP_INVALID', 'Buyer consent OTP has expired. Request a new OTP.');
    }
    if (reason === 'missing') {
      return new AppError('CONSENT_OTP_INVALID', 'Buyer consent OTP challenge was not found.');
    }
    return new AppError('CONSENT_OTP_INVALID', 'Invalid buyer consent OTP code.');
  }
}
