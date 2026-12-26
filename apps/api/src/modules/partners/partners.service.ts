import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import {
  mulBps,
  nextTierProgress,
  resolvePartnerTier,
  TIER_PLATFORM_RETENTION_BPS,
  type PartnerProfilePatchInput,
  type PartnerKycSubmitInput,
} from '@propnexa/shared';
import { AppError } from '../../common/errors/app-error';
import { encryptField } from '../../common/crypto/aes-gcm';
import { AppConfigService } from '../../config/app-config.service';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import {
  bookings,
  builders,
  cities,
  commissionMandates,
  complianceDocuments,
  leads,
  partnerCommissionSummaryView,
  partnerProfiles,
  partnerSavedProjects,
  partnerTiersConfig,
  projects,
  propertyCategories,
  states,
  users,
} from '../../db/schema';
import { AuditService } from '../audit/audit.service';
import type { RequestAuditMeta } from '../../common/http-request-meta';

const REQUIRED_KYC_DOC_TYPES = ['PAN_CARD', 'GOVERNMENT_ID'] as const;

@Injectable()
export class PartnersService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly config: AppConfigService,
    private readonly audit: AuditService,
  ) {}

  async requireApprovedPartner(userId: string): Promise<void> {
    const [profile] = await this.db
      .select({ kycStatus: partnerProfiles.kycStatus })
      .from(partnerProfiles)
      .where(eq(partnerProfiles.userId, userId))
      .limit(1);
    if (!profile || profile.kycStatus !== 'APPROVED') {
      throw new AppError(
        'PARTNER_KYC_REQUIRED',
        'Partner KYC must be APPROVED to access commercial project terms.',
      );
    }
  }

  async getTierForPartner(userId: string) {
    const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const [countRow] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(bookings)
      .where(
        and(
          eq(bookings.partnerUserId, userId),
          eq(bookings.status, 'VERIFIED'),
          gte(bookings.verifiedAt, cutoff),
        ),
      );
    const rollingVerifiedBookings = Number(countRow?.count ?? 0);

    const tiers = await this.db
      .select({
        tierCode: partnerTiersConfig.tierCode,
        minVerifiedBookings90d: partnerTiersConfig.minVerifiedBookings90d,
        platformRetentionBps: partnerTiersConfig.platformRetentionBps,
      })
      .from(partnerTiersConfig)
      .where(and(eq(partnerTiersConfig.isActive, true), isNull(partnerTiersConfig.effectiveTo)))
      .orderBy(desc(partnerTiersConfig.minVerifiedBookings90d));

    const tier =
      tiers.find((candidate) => rollingVerifiedBookings >= candidate.minVerifiedBookings90d) ??
      null;

    return {
      tier: tier?.tierCode ?? 'STANDARD',
      retentionBps: tier?.platformRetentionBps ?? 1000,
      rollingVerifiedBookings,
    };
  }

  async getDashboard(userId: string) {
    const [profile] = await this.db
      .select({
        kycStatus: partnerProfiles.kycStatus,
        currentTierCache: partnerProfiles.currentTierCache,
      })
      .from(partnerProfiles)
      .where(eq(partnerProfiles.userId, userId))
      .limit(1);
    if (!profile) throw new AppError('NOT_FOUND', 'Partner profile not found.');

    const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);

    const [leadStatusRows, bookingRows, rollingRows, summaryRows] = await Promise.all([
      this.db
        .select({ status: leads.status, count: sql<number>`count(*)::int` })
        .from(leads)
        .where(eq(leads.partnerUserId, userId))
        .groupBy(leads.status),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(bookings)
        .where(eq(bookings.partnerUserId, userId)),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(bookings)
        .where(
          and(
            eq(bookings.partnerUserId, userId),
            eq(bookings.status, 'VERIFIED'),
            gte(bookings.verifiedAt, cutoff),
          ),
        ),
      this.db
        .select()
        .from(partnerCommissionSummaryView)
        .where(eq(partnerCommissionSummaryView.partnerUserId, userId))
        .limit(1),
    ]);

    const countByStatus = new Map(
      leadStatusRows.map((row) => [row.status, Number(row.count ?? 0)]),
    );
    const submittedLeads = countByStatus.get('SUBMITTED') ?? 0;
    const acceptedLeads = countByStatus.get('ACCEPTED') ?? 0;
    const siteVisitLeads = countByStatus.get('SITE_VISIT') ?? 0;
    const negotiationLeads = countByStatus.get('NEGOTIATION') ?? 0;
    const bookedLeads = countByStatus.get('BOOKED') ?? 0;
    const totalLeads = leadStatusRows.reduce((sum, row) => sum + Number(row.count ?? 0), 0);
    const activeLeads =
      submittedLeads + acceptedLeads + siteVisitLeads + negotiationLeads + bookedLeads;

    const rollingVerifiedBookings = Number(rollingRows[0]?.count ?? 0);
    const tierProgress = nextTierProgress(rollingVerifiedBookings);
    const currentTier = resolvePartnerTier(rollingVerifiedBookings);
    const progressPercent =
      tierProgress.nextTierThreshold === null
        ? 100
        : Math.min(
            100,
            Math.round((rollingVerifiedBookings / tierProgress.nextTierThreshold) * 100),
          );

    const summary = summaryRows[0];
    const ledgerSummary = {
      partnerUserId: userId,
      estimatedRawPaise: summary?.estimatedRawPaise ?? '0',
      underVerificationPaise: summary?.underVerificationPaise ?? '0',
      approvedPaise: summary?.approvedPaise ?? '0',
      receivedFromBuilderPaise: summary?.receivedFromBuilderPaise ?? '0',
      adjustmentsReversalsPaise: summary?.adjustmentsReversalsPaise ?? '0',
      taxDeductionsPaise: summary?.taxDeductionsPaise ?? '0',
      paidOutPaise: summary?.paidOutPaise ?? '0',
      netOpenBalancePaise: summary?.netOpenBalancePaise ?? '0',
    };

    return {
      kpis: {
        activeLeads,
        submittedLeads,
        acceptedLeads,
        siteVisitLeads,
        negotiationLeads,
        bookedLeads,
        totalLeads,
        totalBookings: Number(bookingRows[0]?.count ?? 0),
        rollingVerifiedBookings,
      },
      tier: {
        currentTier,
        currentRetentionBps: TIER_PLATFORM_RETENTION_BPS[currentTier],
        cachedTier: profile.currentTierCache,
        nextTier: tierProgress.nextTier,
        nextTierRetentionBps:
          tierProgress.nextTier === null
            ? null
            : TIER_PLATFORM_RETENTION_BPS[tierProgress.nextTier],
        bookingsToNextTier: tierProgress.bookingsToNextTier,
        nextTierThreshold: tierProgress.nextTierThreshold,
        windowDays: tierProgress.windowDays,
        rollingVerifiedBookings,
        progressPercent,
      },
      ledgerSummary,
      kycStatus: profile.kycStatus,
    };
  }

  async getProfile(userId: string) {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw new AppError('NOT_FOUND', 'Partner account not found.');
    const [profile] = await this.db
      .select()
      .from(partnerProfiles)
      .where(eq(partnerProfiles.userId, userId))
      .limit(1);
    if (!profile) throw new AppError('NOT_FOUND', 'Partner profile not found.');

    const docs = await this.db
      .select({
        id: complianceDocuments.id,
        ownerType: complianceDocuments.ownerType,
        ownerId: complianceDocuments.ownerId,
        docType: complianceDocuments.docType,
        stateCode: complianceDocuments.stateCode,
        docNumber: complianceDocuments.docNumber,
        originalFilename: complianceDocuments.originalFilename,
        mimeType: complianceDocuments.mimeType,
        sizeBytes: complianceDocuments.sizeBytes,
        expiresOn: complianceDocuments.expiresOn,
        verificationStatus: complianceDocuments.verificationStatus,
        createdAt: complianceDocuments.createdAt,
      })
      .from(complianceDocuments)
      .where(
        and(
          eq(complianceDocuments.ownerType, 'USER'),
          eq(complianceDocuments.ownerId, userId),
        ),
      )
      .orderBy(desc(complianceDocuments.createdAt));

    const tier = await this.getTierForPartner(userId);

    return {
      userId: user.id,
      fullName: user.fullName,
      email: user.email,
      phoneE164: user.phoneE164,
      partnerKind: profile.partnerKind,
      yearsExperience: profile.yearsExperience,
      primaryCityId: profile.primaryCityId,
      reraAgentNumber: profile.reraAgentNumber,
      reraStateCode: profile.reraStateCode,
      reraValidUntil: profile.reraValidUntil,
      panLast4: profile.panLast4,
      kycStatus: profile.kycStatus,
      kycRejectionReason: profile.kycRejectionReason,
      payoutAccountHolder: profile.payoutAccountHolder,
      payoutAccountLast4: profile.payoutAccountLast4,
      payoutIfsc: profile.payoutIfsc,
      hasPayoutBankDetails: Boolean(profile.payoutBankDetailsEncrypted),
      currentTierCache: profile.currentTierCache,
      computedTier: tier.tier,
      computedRetentionBps: tier.retentionBps,
      rollingVerifiedBookings: tier.rollingVerifiedBookings,
      requiredKycDocTypes: [...REQUIRED_KYC_DOC_TYPES],
      documents: docs.map((doc) => ({
        ...doc,
        sizeBytes: doc.sizeBytes.toString(),
        createdAt: doc.createdAt.toISOString(),
      })),
    };
  }

  async updateProfile(
    userId: string,
    input: PartnerProfilePatchInput,
    meta: RequestAuditMeta,
  ) {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw new AppError('NOT_FOUND', 'Partner account not found.');
    const [profile] = await this.db
      .select()
      .from(partnerProfiles)
      .where(eq(partnerProfiles.userId, userId))
      .limit(1);
    if (!profile) throw new AppError('NOT_FOUND', 'Partner profile not found.');

    if (input.primaryCityId) {
      const [city] = await this.db
        .select({ id: cities.id })
        .from(cities)
        .where(and(eq(cities.id, input.primaryCityId), eq(cities.isActive, true)))
        .limit(1);
      if (!city) throw new AppError('VALIDATION_ERROR', 'Select a valid active city.');
    }
    if (input.reraStateCode) {
      const [state] = await this.db
        .select({ code: states.code })
        .from(states)
        .where(and(eq(states.code, input.reraStateCode), eq(states.isActive, true)))
        .limit(1);
      if (!state) throw new AppError('VALIDATION_ERROR', 'Select a valid state for RERA.');
    }

    const userPatch: Partial<typeof users.$inferInsert> = {};
    if (input.fullName !== undefined) userPatch.fullName = input.fullName;
    if (input.email !== undefined) userPatch.email = input.email;

    const profilePatch: Partial<typeof partnerProfiles.$inferInsert> = {};
    if (input.yearsExperience !== undefined) profilePatch.yearsExperience = input.yearsExperience;
    if (input.primaryCityId !== undefined) profilePatch.primaryCityId = input.primaryCityId;
    if (input.reraAgentNumber !== undefined) profilePatch.reraAgentNumber = input.reraAgentNumber;
    if (input.reraStateCode !== undefined) profilePatch.reraStateCode = input.reraStateCode;
    if (input.reraValidUntil !== undefined) profilePatch.reraValidUntil = input.reraValidUntil ?? null;
    if (input.payoutAccountHolder !== undefined) {
      profilePatch.payoutAccountHolder = input.payoutAccountHolder;
    }
    if (input.payoutIfsc !== undefined) {
      profilePatch.payoutIfsc = input.payoutIfsc ? input.payoutIfsc.toUpperCase() : null;
    }
    if (input.payoutAccountNumber !== undefined) {
      if (input.payoutAccountNumber === null) {
        profilePatch.payoutBankDetailsEncrypted = null;
        profilePatch.payoutAccountLast4 = null;
      } else {
        profilePatch.payoutBankDetailsEncrypted = encryptField(
          input.payoutAccountNumber,
          this.config.env.FIELD_ENCRYPTION_KEY,
        );
        profilePatch.payoutAccountLast4 = input.payoutAccountNumber.slice(-4);
      }
    }

    try {
      await this.db.transaction(async (tx) => {
        if (Object.keys(userPatch).length > 0) {
          await tx
            .update(users)
            .set({ ...userPatch, updatedAt: new Date() })
            .where(eq(users.id, userId));
        }
        if (Object.keys(profilePatch).length > 0) {
          await tx
            .update(partnerProfiles)
            .set({ ...profilePatch, updatedAt: new Date() })
            .where(eq(partnerProfiles.userId, userId));
        }
      });
    } catch (error) {
      const pgCode =
        (error as { code?: string; cause?: { code?: string } })?.code ??
        (error as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === '23505') {
        throw new AppError('VALIDATION_ERROR', 'Email is already registered to another account.');
      }
      throw error;
    }

    await this.audit.log({
      actorUserId: userId,
      actorRole: user.role,
      action: 'PARTNER_PROFILE_UPDATED',
      entityType: 'partner_profile',
      entityId: userId,
      afterJson: { fields: Object.keys({ ...userPatch, ...profilePatch }) },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });

    return this.getProfile(userId);
  }

  async submitKyc(
    userId: string,
    input: PartnerKycSubmitInput,
    meta: RequestAuditMeta,
  ) {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw new AppError('NOT_FOUND', 'Partner account not found.');
    const [profile] = await this.db
      .select()
      .from(partnerProfiles)
      .where(eq(partnerProfiles.userId, userId))
      .limit(1);
    if (!profile) throw new AppError('NOT_FOUND', 'Partner profile not found.');

    if (profile.kycStatus !== 'NOT_SUBMITTED' && profile.kycStatus !== 'NEEDS_REUPLOAD') {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        'KYC can only be submitted from NOT_SUBMITTED or NEEDS_REUPLOAD.',
      );
    }

    const docs = await this.db
      .select({
        id: complianceDocuments.id,
        docType: complianceDocuments.docType,
      })
      .from(complianceDocuments)
      .where(
        and(
          eq(complianceDocuments.ownerType, 'USER'),
          eq(complianceDocuments.ownerId, userId),
          inArray(complianceDocuments.docType, [...REQUIRED_KYC_DOC_TYPES]),
        ),
      );
    const attachedTypes = new Set(docs.map((doc) => doc.docType));
    const missingDocTypes = REQUIRED_KYC_DOC_TYPES.filter((type) => !attachedTypes.has(type));
    if (missingDocTypes.length > 0) {
      throw new AppError('VALIDATION_ERROR', 'Required KYC documents are not attached.', {
        missingDocTypes,
      });
    }
    if (input.documents && input.documents.length > 0) {
      const ownedDocIds = new Set(docs.map((doc) => doc.id));
      const invalid = input.documents.filter((docId) => !ownedDocIds.has(docId));
      if (invalid.length > 0) {
        throw new AppError('VALIDATION_ERROR', 'One or more referenced KYC documents are invalid.', {
          invalidDocumentIds: invalid,
        });
      }
    }

    await this.db
      .update(partnerProfiles)
      .set({
        kycStatus: 'PENDING_REVIEW',
        kycRejectionReason: null,
        updatedAt: new Date(),
      })
      .where(eq(partnerProfiles.userId, userId));

    await this.audit.log({
      actorUserId: userId,
      actorRole: user.role,
      action: 'PARTNER_KYC_SUBMITTED',
      entityType: 'partner_profile',
      entityId: userId,
      beforeJson: { kycStatus: profile.kycStatus },
      afterJson: { kycStatus: 'PENDING_REVIEW' },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });

    return this.getProfile(userId);
  }

  async getProjects(userId: string) {
    await this.requireApprovedPartner(userId);
    const tier = await this.getTierForPartner(userId);

    const rows = await this.db
      .select({
        id: projects.id,
        slug: projects.slug,
        title: projects.title,
        description: projects.description,
        builderBrandName: builders.brandName,
        city: cities.name,
        state: states.name,
        stateCode: states.code,
        category: propertyCategories.name,
        locality: projects.locality,
        possessionStatus: projects.possessionStatus,
        expectedPossessionDate: projects.expectedPossessionDate,
        priceMinPaise: projects.priceMinPaise,
        priceMaxPaise: projects.priceMaxPaise,
        reraRegistrationNumber: projects.reraRegistrationNumber,
        reraShortCode: projects.reraShortCode,
        reraAuthorityName: projects.reraAuthorityName,
        reraPortalUrl: projects.reraPortalUrl,
        reraValidUntil: projects.reraValidUntil,
        isReraExempt: projects.isReraExempt,
        inventoryUpdatedAt: projects.inventoryUpdatedAt,
      })
      .from(projects)
      .innerJoin(builders, eq(projects.builderId, builders.id))
      .innerJoin(cities, eq(projects.cityId, cities.id))
      .innerJoin(states, eq(cities.stateCode, states.code))
      .innerJoin(propertyCategories, eq(projects.categoryId, propertyCategories.id))
      .where(eq(projects.approvalStatus, 'LIVE'))
      .orderBy(asc(projects.title));

    if (rows.length === 0) return { data: [], partnerTier: tier };

    const mandates = await this.db
      .select()
      .from(commissionMandates)
      .where(
        and(
          inArray(
            commissionMandates.projectId,
            rows.map((row) => row.id),
          ),
          eq(commissionMandates.isActive, true),
          isNull(commissionMandates.effectiveTo),
        ),
      )
      .orderBy(asc(commissionMandates.route), desc(commissionMandates.versionNumber));

    const savedRows = await this.db
      .select({ projectId: partnerSavedProjects.projectId })
      .from(partnerSavedProjects)
      .where(
        and(
          eq(partnerSavedProjects.partnerUserId, userId),
          inArray(
            partnerSavedProjects.projectId,
            rows.map((row) => row.id),
          ),
        ),
      );
    const savedSet = new Set(savedRows.map((row) => row.projectId));

    return {
      data: rows.map((row) => ({
        ...this.toProjectDto(row),
        isSaved: savedSet.has(row.id),
        commissionMandates: mandates
          .filter((mandate) => mandate.projectId === row.id)
          .map((mandate) => this.toMandateProjection(mandate, row.priceMinPaise, row.priceMaxPaise, tier)),
      })),
      partnerTier: tier,
    };
  }

  async getProjectById(userId: string, projectId: string) {
    await this.requireApprovedPartner(userId);
    const tier = await this.getTierForPartner(userId);

    const [row] = await this.db
      .select({
        id: projects.id,
        slug: projects.slug,
        title: projects.title,
        description: projects.description,
        builderBrandName: builders.brandName,
        city: cities.name,
        state: states.name,
        stateCode: states.code,
        category: propertyCategories.name,
        locality: projects.locality,
        possessionStatus: projects.possessionStatus,
        expectedPossessionDate: projects.expectedPossessionDate,
        priceMinPaise: projects.priceMinPaise,
        priceMaxPaise: projects.priceMaxPaise,
        reraRegistrationNumber: projects.reraRegistrationNumber,
        reraShortCode: projects.reraShortCode,
        reraAuthorityName: projects.reraAuthorityName,
        reraPortalUrl: projects.reraPortalUrl,
        reraValidUntil: projects.reraValidUntil,
        isReraExempt: projects.isReraExempt,
        inventoryUpdatedAt: projects.inventoryUpdatedAt,
      })
      .from(projects)
      .innerJoin(builders, eq(projects.builderId, builders.id))
      .innerJoin(cities, eq(projects.cityId, cities.id))
      .innerJoin(states, eq(cities.stateCode, states.code))
      .innerJoin(propertyCategories, eq(projects.categoryId, propertyCategories.id))
      .where(and(eq(projects.id, projectId), eq(projects.approvalStatus, 'LIVE')))
      .limit(1);

    if (!row) throw new AppError('NOT_FOUND', 'Live project not found.');

    const mandates = await this.db
      .select()
      .from(commissionMandates)
      .where(
        and(
          eq(commissionMandates.projectId, row.id),
          eq(commissionMandates.isActive, true),
          isNull(commissionMandates.effectiveTo),
        ),
      )
      .orderBy(asc(commissionMandates.route));

    const [savedRow] = await this.db
      .select({ id: partnerSavedProjects.id })
      .from(partnerSavedProjects)
      .where(
        and(
          eq(partnerSavedProjects.partnerUserId, userId),
          eq(partnerSavedProjects.projectId, row.id),
        ),
      )
      .limit(1);

    return {
      ...this.toProjectDto(row),
      isSaved: Boolean(savedRow),
      commissionMandates: mandates.map((mandate) =>
        this.toMandateProjection(mandate, row.priceMinPaise, row.priceMaxPaise, tier),
      ),
      partnerTier: tier,
    };
  }

  async saveProject(userId: string, projectId: string) {
    await this.requireApprovedPartner(userId);
    const [liveProject] = await this.db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.approvalStatus, 'LIVE')))
      .limit(1);
    if (!liveProject) throw new AppError('NOT_FOUND', 'Live project not found.');

    await this.db
      .insert(partnerSavedProjects)
      .values({ partnerUserId: userId, projectId })
      .onConflictDoNothing({
        target: [partnerSavedProjects.partnerUserId, partnerSavedProjects.projectId],
      });

    return { projectId, saved: true };
  }

  async unsaveProject(userId: string, projectId: string) {
    await this.requireApprovedPartner(userId);
    await this.db
      .delete(partnerSavedProjects)
      .where(
        and(
          eq(partnerSavedProjects.partnerUserId, userId),
          eq(partnerSavedProjects.projectId, projectId),
        ),
      );
    return { projectId, saved: false };
  }

  private toProjectDto(row: {
    id: string;
    slug: string;
    title: string;
    description: string;
    builderBrandName: string;
    city: string;
    state: string;
    stateCode: string;
    category: string;
    locality: string;
    possessionStatus: string;
    expectedPossessionDate: string | null;
    priceMinPaise: bigint;
    priceMaxPaise: bigint;
    reraRegistrationNumber: string | null;
    reraShortCode: string | null;
    reraAuthorityName: string | null;
    reraPortalUrl: string | null;
    reraValidUntil: string | null;
    isReraExempt: boolean;
    inventoryUpdatedAt: Date | null;
  }) {
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      description: row.description,
      builderBrandName: row.builderBrandName,
      city: row.city,
      state: row.state,
      stateCode: row.stateCode,
      category: row.category,
      locality: row.locality,
      possessionStatus: row.possessionStatus,
      expectedPossessionDate: row.expectedPossessionDate ?? null,
      priceMinPaise: row.priceMinPaise.toString(),
      priceMaxPaise: row.priceMaxPaise.toString(),
      reraRegistrationNumber: row.reraRegistrationNumber,
      reraShortCode: row.reraShortCode,
      reraAuthorityName: row.reraAuthorityName,
      reraPortalUrl: row.reraPortalUrl,
      reraValidUntil: row.reraValidUntil ?? null,
      isReraExempt: row.isReraExempt,
      inventoryUpdatedAt: row.inventoryUpdatedAt ? row.inventoryUpdatedAt.toISOString() : null,
    };
  }

  private toMandateProjection(
    mandate: typeof commissionMandates.$inferSelect,
    priceMinPaise: bigint,
    priceMaxPaise: bigint,
    tier: { tier: string; retentionBps: number; rollingVerifiedBookings: number },
  ) {
    const appliedRetentionBps =
      mandate.route === 'DIRECT' || !mandate.tierDiscountsAllowed
        ? mandate.basePlatformRetentionBps
        : tier.retentionBps;

    const grossMin = mulBps(priceMinPaise, mandate.builderCommissionBps);
    const grossMax = mulBps(priceMaxPaise, mandate.builderCommissionBps);
    const platformMin = mandate.route === 'DIRECT' ? 0n : mulBps(grossMin, appliedRetentionBps);
    const platformMax = mandate.route === 'DIRECT' ? 0n : mulBps(grossMax, appliedRetentionBps);

    return {
      id: mandate.id,
      projectId: mandate.projectId,
      route: mandate.route,
      versionNumber: mandate.versionNumber,
      builderCommissionBps: mandate.builderCommissionBps,
      basePlatformRetentionBps: mandate.basePlatformRetentionBps,
      tierDiscountsAllowed: mandate.tierDiscountsAllowed,
      qualifyingEvent: mandate.qualifyingEvent,
      paymentTimelineDays: mandate.paymentTimelineDays,
      deductionsNote: mandate.deductionsNote,
      leadProtectionDays: mandate.leadProtectionDays,
      builderSlaHours: mandate.builderSlaHours,
      effectiveFrom: mandate.effectiveFrom.toISOString(),
      appliedRetentionBps,
      tierUsedForProjection: tier.tier,
      projectedGrossCommissionMinPaise: grossMin.toString(),
      projectedGrossCommissionMaxPaise: grossMax.toString(),
      projectedPlatformShareMinPaise: platformMin.toString(),
      projectedPlatformShareMaxPaise: platformMax.toString(),
      projectedPartnerShareMinPaise: (grossMin - platformMin).toString(),
      projectedPartnerShareMaxPaise: (grossMax - platformMax).toString(),
    };
  }
}
