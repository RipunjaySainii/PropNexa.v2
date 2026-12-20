import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type {
  AuditLogListQueryInput,
  BuilderReviewInput,
  MediaReviewInput,
  PartnerReviewInput,
  ProjectReviewInput,
} from '@propnexa/shared';
import { AppError } from '../../common/errors/app-error';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import {
  auditLogs,
  bookings,
  builders,
  cities,
  commissionMandates,
  complianceDocuments,
  leadDisputes,
  leads,
  partnerProfiles,
  projectMedia,
  projects,
  propertyCategories,
  states,
  users,
} from '../../db/schema';

type VerificationStatus =
  | 'NOT_SUBMITTED'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'NEEDS_REUPLOAD'
  | 'EXPIRED'
  | 'SUSPENDED';
import type { AuthenticatedUser } from '../../common/types/authenticated-request';
import type { RequestAuditMeta } from '../../common/http-request-meta';
import { AuditService } from '../audit/audit.service';
import { assertReraGate } from '../projects/rera-gate';

type ProjectRow = typeof projects.$inferSelect;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class AdminService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------------------
  // Partner KYC queue
  // ---------------------------------------------------------------------------
  async listPartners(query: { status?: VerificationStatus; page?: number; limit?: number }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = query.status ? eq(partnerProfiles.kycStatus, query.status) : undefined;

    const rows = await this.db
      .select({
        userId: partnerProfiles.userId,
        fullName: users.fullName,
        email: users.email,
        phoneE164: users.phoneE164,
        role: users.role,
        status: users.status,
        partnerKind: partnerProfiles.partnerKind,
        yearsExperience: partnerProfiles.yearsExperience,
        primaryCityId: partnerProfiles.primaryCityId,
        reraAgentNumber: partnerProfiles.reraAgentNumber,
        reraStateCode: partnerProfiles.reraStateCode,
        reraValidUntil: partnerProfiles.reraValidUntil,
        panLast4: partnerProfiles.panLast4,
        kycStatus: partnerProfiles.kycStatus,
        kycRejectionReason: partnerProfiles.kycRejectionReason,
        kycReviewedAt: partnerProfiles.kycReviewedAt,
        currentTierCache: partnerProfiles.currentTierCache,
        hasPayoutBankDetails: sql<boolean>`(${partnerProfiles.payoutBankDetailsEncrypted} IS NOT NULL)`,
        payoutAccountHolder: partnerProfiles.payoutAccountHolder,
        payoutAccountLast4: partnerProfiles.payoutAccountLast4,
        payoutIfsc: partnerProfiles.payoutIfsc,
        createdAt: partnerProfiles.createdAt,
        updatedAt: partnerProfiles.updatedAt,
      })
      .from(partnerProfiles)
      .innerJoin(users, eq(partnerProfiles.userId, users.id))
      .where(where)
      .orderBy(desc(partnerProfiles.updatedAt))
      .limit(limit)
      .offset((page - 1) * limit);

    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(partnerProfiles)
      .where(where);
    const total = Number(countRow?.total ?? 0);

    const docs = await this.loadDocumentsForOwners(
      'USER',
      rows.map((row) => row.userId),
    );

    return {
      data: rows.map((row) => ({
        ...row,
        kycReviewedAt: row.kycReviewedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        documents: docs.get(row.userId) ?? [],
      })),
      meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) },
    };
  }

  async reviewPartner(
    admin: AuthenticatedUser,
    partnerUserId: string,
    input: PartnerReviewInput,
    meta: RequestAuditMeta,
  ) {
    if (!UUID_REGEX.test(partnerUserId)) {
      throw new AppError('NOT_FOUND', 'Partner not found.');
    }
    const [profile] = await this.db
      .select()
      .from(partnerProfiles)
      .where(eq(partnerProfiles.userId, partnerUserId))
      .limit(1);
    if (!profile) throw new AppError('NOT_FOUND', 'Partner not found.');

    const allowedFrom: Record<PartnerReviewInput['decision'], VerificationStatus[]> = {
      APPROVE: ['PENDING_REVIEW', 'NEEDS_REUPLOAD', 'NOT_SUBMITTED'],
      REJECT: ['PENDING_REVIEW', 'NEEDS_REUPLOAD'],
      NEEDS_REUPLOAD: ['PENDING_REVIEW'],
      SUSPEND: ['APPROVED', 'PENDING_REVIEW'],
    };
    if (!allowedFrom[input.decision].includes(profile.kycStatus)) {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        `Cannot apply ${input.decision} to a partner with KYC status ${profile.kycStatus}.`,
      );
    }

    const nextStatus: VerificationStatus =
      input.decision === 'APPROVE'
        ? 'APPROVED'
        : input.decision === 'REJECT'
          ? 'REJECTED'
          : input.decision === 'NEEDS_REUPLOAD'
            ? 'NEEDS_REUPLOAD'
            : 'SUSPENDED';
    const reason =
      input.decision === 'APPROVE'
        ? null
        : input.reason?.trim() ||
          (input.decision === 'SUSPEND' ? 'Suspended by admin.' : 'Action required by admin.');
    const now = new Date();

    await this.db.transaction(async (tx) => {
      await tx
        .update(partnerProfiles)
        .set({
          kycStatus: nextStatus,
          kycReviewedByUserId: admin.userId,
          kycReviewedAt: now,
          kycRejectionReason: reason,
          updatedAt: now,
        })
        .where(eq(partnerProfiles.userId, partnerUserId));

      const docStatus: VerificationStatus | null =
        input.decision === 'APPROVE'
          ? 'APPROVED'
          : input.decision === 'NEEDS_REUPLOAD'
            ? 'NEEDS_REUPLOAD'
            : input.decision === 'REJECT'
              ? 'REJECTED'
              : null;
      if (docStatus) {
        await tx
          .update(complianceDocuments)
          .set({
            verificationStatus: docStatus,
            verifiedByUserId: admin.userId,
            verifiedAt: now,
            rejectionReason: reason,
            updatedAt: now,
          })
          .where(
            and(
              eq(complianceDocuments.ownerType, 'USER'),
              eq(complianceDocuments.ownerId, partnerUserId),
              eq(complianceDocuments.verificationStatus, 'PENDING_REVIEW'),
            ),
          );
      }

      await this.audit.log(
        {
          actorUserId: admin.userId,
          actorRole: admin.role,
          action: 'PARTNER_KYC_REVIEWED',
          entityType: 'partner_profile',
          entityId: partnerUserId,
          beforeJson: { kycStatus: profile.kycStatus },
          afterJson: { kycStatus: nextStatus, decision: input.decision },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
    });

    const [user] = await this.db
      .select({
        fullName: users.fullName,
        email: users.email,
        phoneE164: users.phoneE164,
      })
      .from(users)
      .where(eq(users.id, partnerUserId))
      .limit(1);

    return {
      userId: partnerUserId,
      fullName: user?.fullName ?? null,
      email: user?.email ?? null,
      phoneE164: user?.phoneE164 ?? null,
      partnerKind: profile.partnerKind,
      kycStatus: nextStatus,
      kycRejectionReason: reason,
    };
  }

  // ---------------------------------------------------------------------------
  // Builder verification queue
  // ---------------------------------------------------------------------------
  async listBuilders(query: {
    status?: VerificationStatus;
    page?: number;
    limit?: number;
  }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = query.status ? eq(builders.verificationStatus, query.status) : undefined;

    const rows = await this.db
      .select({
        id: builders.id,
        legalName: builders.legalName,
        brandName: builders.brandName,
        cinOrLlpin: builders.cinOrLlpin,
        gstin: builders.gstin,
        authorizedSignatoryName: builders.authorizedSignatoryName,
        authorizedSignatoryEmail: builders.authorizedSignatoryEmail,
        registeredAddress: builders.registeredAddress,
        hqCityId: builders.hqCityId,
        verificationStatus: builders.verificationStatus,
        rejectionReason: builders.rejectionReason,
        verifiedAt: builders.verifiedAt,
        createdAt: builders.createdAt,
        updatedAt: builders.updatedAt,
      })
      .from(builders)
      .where(where)
      .orderBy(desc(builders.updatedAt))
      .limit(limit)
      .offset((page - 1) * limit);

    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(builders)
      .where(where);
    const total = Number(countRow?.total ?? 0);

    const docs = await this.loadDocumentsForOwners(
      'BUILDER',
      rows.map((row) => row.id),
    );

    return {
      data: rows.map((row) => ({
        ...row,
        verifiedAt: row.verifiedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        documents: docs.get(row.id) ?? [],
      })),
      meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) },
    };
  }

  async reviewBuilder(
    admin: AuthenticatedUser,
    builderId: string,
    input: BuilderReviewInput,
    meta: RequestAuditMeta,
  ) {
    if (!UUID_REGEX.test(builderId)) throw new AppError('NOT_FOUND', 'Builder not found.');
    const [builder] = await this.db
      .select()
      .from(builders)
      .where(eq(builders.id, builderId))
      .limit(1);
    if (!builder) throw new AppError('NOT_FOUND', 'Builder not found.');

    const allowedFrom: Record<BuilderReviewInput['decision'], VerificationStatus[]> = {
      APPROVE: ['PENDING_REVIEW'],
      REJECT: ['PENDING_REVIEW'],
      SUSPEND: ['APPROVED', 'PENDING_REVIEW'],
    };
    if (!allowedFrom[input.decision].includes(builder.verificationStatus)) {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        `Cannot apply ${input.decision} to a builder with status ${builder.verificationStatus}.`,
      );
    }

    const nextStatus: VerificationStatus =
      input.decision === 'APPROVE'
        ? 'APPROVED'
        : input.decision === 'REJECT'
          ? 'REJECTED'
          : 'SUSPENDED';
    const reason =
      input.decision === 'APPROVE'
        ? null
        : input.reason?.trim() ||
          (input.decision === 'SUSPEND' ? 'Suspended by admin.' : 'Rejected by admin.');
    const now = new Date();

    await this.db.transaction(async (tx) => {
      await tx
        .update(builders)
        .set({
          verificationStatus: nextStatus,
          verifiedByUserId: input.decision === 'APPROVE' ? admin.userId : builder.verifiedByUserId,
          verifiedAt: input.decision === 'APPROVE' ? now : builder.verifiedAt,
          rejectionReason: reason,
          updatedAt: now,
        })
        .where(eq(builders.id, builderId));

      const docStatus: VerificationStatus | null =
        input.decision === 'APPROVE'
          ? 'APPROVED'
          : input.decision === 'REJECT'
            ? 'REJECTED'
            : null;
      if (docStatus) {
        await tx
          .update(complianceDocuments)
          .set({
            verificationStatus: docStatus,
            verifiedByUserId: admin.userId,
            verifiedAt: now,
            rejectionReason: reason,
            updatedAt: now,
          })
          .where(
            and(
              eq(complianceDocuments.ownerType, 'BUILDER'),
              eq(complianceDocuments.ownerId, builderId),
              eq(complianceDocuments.verificationStatus, 'PENDING_REVIEW'),
            ),
          );
      }

      await this.audit.log(
        {
          actorUserId: admin.userId,
          actorRole: admin.role,
          action: 'BUILDER_REVIEWED',
          entityType: 'builder',
          entityId: builderId,
          beforeJson: { verificationStatus: builder.verificationStatus },
          afterJson: { verificationStatus: nextStatus, decision: input.decision },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
    });

    return {
      id: builderId,
      brandName: builder.brandName,
      verificationStatus: nextStatus,
      rejectionReason: reason,
    };
  }

  // ---------------------------------------------------------------------------
  // Project approval queue
  // ---------------------------------------------------------------------------
  async listProjects(query: {
    status?: ProjectRow['approvalStatus'];
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const conditions: SQL[] = [];
    if (query.status) conditions.push(eq(projects.approvalStatus, query.status));
    if (query.search) {
      const pattern = `%${query.search.replace(/[%_]/g, (character) => `\\${character}`)}%`;
      conditions.push(
        or(
          ilike(projects.title, pattern),
          ilike(projects.locality, pattern),
          ilike(builders.brandName, pattern),
        )!,
      );
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await this.db
      .select({
        id: projects.id,
        slug: projects.slug,
        title: projects.title,
        approvalStatus: projects.approvalStatus,
        isFeatured: projects.isFeatured,
        featuredUntil: projects.featuredUntil,
        builderId: builders.id,
        builderBrandName: builders.brandName,
        city: cities.name,
        state: states.name,
        stateCode: states.code,
        locality: projects.locality,
        possessionStatus: projects.possessionStatus,
        expectedPossessionDate: projects.expectedPossessionDate,
        priceMinPaise: projects.priceMinPaise,
        priceMaxPaise: projects.priceMaxPaise,
        isReraExempt: projects.isReraExempt,
        reraExemptionReason: projects.reraExemptionReason,
        reraRegistrationNumber: projects.reraRegistrationNumber,
        reraShortCode: projects.reraShortCode,
        reraAuthorityName: projects.reraAuthorityName,
        reraPortalUrl: projects.reraPortalUrl,
        reraValidUntil: projects.reraValidUntil,
        rejectionReason: projects.rejectionReason,
        submittedAt: projects.submittedAt,
        approvedAt: projects.approvedAt,
        inventoryUpdatedAt: projects.inventoryUpdatedAt,
        createdAt: projects.createdAt,
        updatedAt: projects.updatedAt,
      })
      .from(projects)
      .innerJoin(builders, eq(projects.builderId, builders.id))
      .innerJoin(cities, eq(projects.cityId, cities.id))
      .innerJoin(states, eq(cities.stateCode, states.code))
      .where(where)
      .orderBy(desc(projects.updatedAt))
      .limit(limit)
      .offset((page - 1) * limit);

    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(projects)
      .innerJoin(builders, eq(projects.builderId, builders.id))
      .where(where);
    const total = Number(countRow?.total ?? 0);

    const projectIds = rows.map((row) => row.id);
    const mediaRows =
      projectIds.length > 0
        ? await this.db
            .select()
            .from(projectMedia)
            .where(inArray(projectMedia.projectId, projectIds))
            .orderBy(asc(projectMedia.sortOrder), asc(projectMedia.createdAt))
        : [];
    const mandateRows =
      projectIds.length > 0
        ? await this.db
            .select()
            .from(commissionMandates)
            .where(inArray(commissionMandates.projectId, projectIds))
            .orderBy(desc(commissionMandates.versionNumber))
        : [];

    return {
      data: rows.map((row) => ({
        ...row,
        featuredUntil: row.featuredUntil?.toISOString() ?? null,
        submittedAt: row.submittedAt?.toISOString() ?? null,
        approvedAt: row.approvedAt?.toISOString() ?? null,
        inventoryUpdatedAt: row.inventoryUpdatedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        priceMinPaise: row.priceMinPaise.toString(),
        priceMaxPaise: row.priceMaxPaise.toString(),
        media: mediaRows
          .filter((media) => media.projectId === row.id)
          .map((media) => ({
            id: media.id,
            mediaType: media.mediaType,
            title: media.title,
            isPublic: media.isPublic,
            isApproved: media.isApproved,
            sortOrder: media.sortOrder,
            createdAt: media.createdAt.toISOString(),
          })),
        mandates: mandateRows
          .filter((mandate) => mandate.projectId === row.id)
          .map((mandate) => ({
            id: mandate.id,
            route: mandate.route,
            versionNumber: mandate.versionNumber,
            isActive: mandate.isActive,
            builderCommissionBps: mandate.builderCommissionBps,
            basePlatformRetentionBps: mandate.basePlatformRetentionBps,
            tierDiscountsAllowed: mandate.tierDiscountsAllowed,
            effectiveFrom: mandate.effectiveFrom.toISOString(),
            effectiveTo: mandate.effectiveTo?.toISOString() ?? null,
          })),
      })),
      meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) },
    };
  }

  async reviewProject(
    admin: AuthenticatedUser,
    projectId: string,
    input: ProjectReviewInput,
    meta: RequestAuditMeta,
  ) {
    if (!UUID_REGEX.test(projectId)) throw new AppError('NOT_FOUND', 'Project not found.');

    const approveIds = [...new Set(input.approvePublicMediaIds ?? [])];
    const rejectIds = [...new Set(input.rejectPublicMediaIds ?? [])];
    const overlap = approveIds.filter((id) => rejectIds.includes(id));
    if (overlap.length > 0) {
      throw new AppError(
        'VALIDATION_ERROR',
        'A media item cannot be both approved and rejected in the same request.',
      );
    }

    const result = await this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM projects WHERE id = ${projectId}::uuid FOR UPDATE`);
      const [project] = await tx
        .select()
        .from(projects)
        .where(eq(projects.id, projectId))
        .limit(1);
      if (!project) throw new AppError('NOT_FOUND', 'Project not found.');

      const now = new Date();
      const patch: Partial<typeof projects.$inferInsert> = {};
      let mediaApproved = 0;
      let mediaRejected = 0;

      const targetStatus: ProjectRow['approvalStatus'] =
        input.decision === 'APPROVE'
          ? 'LIVE'
          : input.decision === 'REJECT'
            ? 'REJECTED'
            : input.decision === 'PAUSE'
              ? 'PAUSED'
              : input.decision === 'RESUME'
                ? 'LIVE'
                : 'ARCHIVED';

      const allowedFrom: Record<ProjectReviewInput['decision'], ProjectRow['approvalStatus'][]> = {
        APPROVE: ['PENDING_REVIEW'],
        REJECT: ['PENDING_REVIEW'],
        PAUSE: ['LIVE'],
        RESUME: ['PAUSED'],
        ARCHIVE: ['LIVE', 'PAUSED', 'REJECTED'],
      };
      if (!allowedFrom[input.decision].includes(project.approvalStatus)) {
        throw new AppError(
          'INVALID_STATE_TRANSITION',
          `Cannot apply ${input.decision} to a project with status ${project.approvalStatus}.`,
        );
      }

      if (
        input.decision === 'APPROVE' ||
        input.decision === 'RESUME'
      ) {
        assertReraGate(project);
      }

      patch.approvalStatus = targetStatus;
      if (input.decision === 'APPROVE') {
        patch.approvedByUserId = admin.userId;
        patch.approvedAt = now;
        patch.rejectionReason = null;
      } else if (input.decision === 'REJECT') {
        patch.rejectionReason = input.reason?.trim() || 'Rejected by admin.';
      } else if (input.decision === 'ARCHIVE') {
        patch.rejectionReason = input.reason?.trim() || project.rejectionReason;
      }

      if (input.isFeatured !== undefined) patch.isFeatured = input.isFeatured;
      if (input.featuredUntil !== undefined) {
        patch.featuredUntil = input.featuredUntil ? new Date(input.featuredUntil) : null;
      }

      const mediaIds = [...approveIds, ...rejectIds];
      if (mediaIds.length > 0) {
        const mediaRows = await tx
          .select({ id: projectMedia.id, projectId: projectMedia.projectId })
          .from(projectMedia)
          .where(inArray(projectMedia.id, mediaIds));
        const mediaById = new Map(mediaRows.map((row) => [row.id, row]));
        for (const id of mediaIds) {
          const media = mediaById.get(id);
          if (!media || media.projectId !== projectId) {
            throw new AppError(
              'VALIDATION_ERROR',
              'One or more referenced media items do not belong to this project.',
            );
          }
        }
        if (approveIds.length > 0) {
          await tx
            .update(projectMedia)
            .set({ isApproved: true, isPublic: true })
            .where(inArray(projectMedia.id, approveIds));
          mediaApproved = approveIds.length;
        }
        if (rejectIds.length > 0) {
          await tx
            .update(projectMedia)
            .set({ isApproved: false })
            .where(inArray(projectMedia.id, rejectIds));
          mediaRejected = rejectIds.length;
        }
      }

      if (input.decision === 'APPROVE') {
        // Pick a primary public image only from explicitly approved media.
        const approvedImages = await tx
          .select({ storageKey: projectMedia.storageKey })
          .from(projectMedia)
          .where(
            and(
              eq(projectMedia.projectId, projectId),
              eq(projectMedia.mediaType, 'IMAGE'),
              eq(projectMedia.isPublic, true),
              eq(projectMedia.isApproved, true),
            ),
          )
          .orderBy(asc(projectMedia.sortOrder), asc(projectMedia.createdAt));
        const approvedKeys = new Set(approvedImages.map((row) => row.storageKey));
        if (
          approvedImages.length > 0 &&
          (!project.primaryImageStorageKey || !approvedKeys.has(project.primaryImageStorageKey))
        ) {
          patch.primaryImageStorageKey = approvedImages[0].storageKey;
        }
      }

      const [updated] = await tx
        .update(projects)
        .set({ ...patch, updatedAt: now })
        .where(eq(projects.id, projectId))
        .returning();

      await this.audit.log(
        {
          actorUserId: admin.userId,
          actorRole: admin.role,
          action: 'PROJECT_REVIEWED',
          entityType: 'project',
          entityId: projectId,
          beforeJson: {
            approvalStatus: project.approvalStatus,
            isFeatured: project.isFeatured,
            featuredUntil: project.featuredUntil?.toISOString() ?? null,
          },
          afterJson: {
            approvalStatus: updated.approvalStatus,
            isFeatured: updated.isFeatured,
            featuredUntil: updated.featuredUntil?.toISOString() ?? null,
            decision: input.decision,
            mediaApproved,
            mediaRejected,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
        },
        tx,
      );

      return updated;
    });

    return this.getProjectAdminDetail(result.id);
  }

  async reviewMedia(
    admin: AuthenticatedUser,
    projectId: string,
    mediaId: string,
    input: MediaReviewInput,
    meta: RequestAuditMeta,
  ) {
    if (!UUID_REGEX.test(projectId) || !UUID_REGEX.test(mediaId)) {
      throw new AppError('NOT_FOUND', 'Project media not found.');
    }

    return this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM projects WHERE id = ${projectId}::uuid FOR UPDATE`);
      const [project] = await tx
        .select()
        .from(projects)
        .where(eq(projects.id, projectId))
        .limit(1);
      if (!project) throw new AppError('NOT_FOUND', 'Project not found.');

      const [media] = await tx
        .select()
        .from(projectMedia)
        .where(eq(projectMedia.id, mediaId))
        .limit(1);
      if (!media || media.projectId !== projectId) {
        throw new AppError('NOT_FOUND', 'Project media not found.');
      }

      const approve = input.decision === 'APPROVE';
      const [updated] = await tx
        .update(projectMedia)
        .set({
          isApproved: approve,
          ...(approve ? { isPublic: true } : {}),
        })
        .where(eq(projectMedia.id, mediaId))
        .returning();

      const now = new Date();
      if (updated.mediaType === 'IMAGE') {
        if (approve && !project.primaryImageStorageKey) {
          await tx
            .update(projects)
            .set({ primaryImageStorageKey: media.storageKey, updatedAt: now })
            .where(eq(projects.id, projectId));
        } else if (!approve && project.primaryImageStorageKey === media.storageKey) {
          await tx
            .update(projects)
            .set({ primaryImageStorageKey: null, updatedAt: now })
            .where(eq(projects.id, projectId));
        }
      }

      await this.audit.log(
        {
          actorUserId: admin.userId,
          actorRole: admin.role,
          action: 'PROJECT_MEDIA_REVIEWED',
          entityType: 'project_media',
          entityId: mediaId,
          beforeJson: { isApproved: media.isApproved, isPublic: media.isPublic },
          afterJson: { isApproved: updated.isApproved, isPublic: updated.isPublic },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
        },
        tx,
      );

      return {
        id: updated.id,
        projectId: updated.projectId,
        mediaType: updated.mediaType,
        title: updated.title,
        isPublic: updated.isPublic,
        isApproved: updated.isApproved,
        sortOrder: updated.sortOrder,
        createdAt: updated.createdAt.toISOString(),
      };
    });
  }

  private async getProjectAdminDetail(projectId: string) {
    const [project] = await this.db
      .select({
        id: projects.id,
        slug: projects.slug,
        title: projects.title,
        description: projects.description,
        approvalStatus: projects.approvalStatus,
        isFeatured: projects.isFeatured,
        featuredUntil: projects.featuredUntil,
        builderId: builders.id,
        builderBrandName: builders.brandName,
        city: cities.name,
        state: states.name,
        category: propertyCategories.name,
        locality: projects.locality,
        possessionStatus: projects.possessionStatus,
        expectedPossessionDate: projects.expectedPossessionDate,
        priceMinPaise: projects.priceMinPaise,
        priceMaxPaise: projects.priceMaxPaise,
        isReraExempt: projects.isReraExempt,
        reraExemptionReason: projects.reraExemptionReason,
        reraRegistrationNumber: projects.reraRegistrationNumber,
        reraShortCode: projects.reraShortCode,
        reraAuthorityName: projects.reraAuthorityName,
        reraPortalUrl: projects.reraPortalUrl,
        reraValidUntil: projects.reraValidUntil,
        rejectionReason: projects.rejectionReason,
        submittedAt: projects.submittedAt,
        approvedAt: projects.approvedAt,
        inventoryUpdatedAt: projects.inventoryUpdatedAt,
        createdAt: projects.createdAt,
        updatedAt: projects.updatedAt,
      })
      .from(projects)
      .innerJoin(builders, eq(projects.builderId, builders.id))
      .innerJoin(cities, eq(projects.cityId, cities.id))
      .innerJoin(states, eq(cities.stateCode, states.code))
      .innerJoin(propertyCategories, eq(projects.categoryId, propertyCategories.id))
      .where(eq(projects.id, projectId))
      .limit(1);
    if (!project) throw new AppError('NOT_FOUND', 'Project not found.');

    const media = await this.db
      .select()
      .from(projectMedia)
      .where(eq(projectMedia.projectId, projectId))
      .orderBy(asc(projectMedia.sortOrder), asc(projectMedia.createdAt));
    const mandates = await this.db
      .select()
      .from(commissionMandates)
      .where(eq(commissionMandates.projectId, projectId))
      .orderBy(desc(commissionMandates.versionNumber));

    return {
      ...project,
      featuredUntil: project.featuredUntil?.toISOString() ?? null,
      submittedAt: project.submittedAt?.toISOString() ?? null,
      approvedAt: project.approvedAt?.toISOString() ?? null,
      inventoryUpdatedAt: project.inventoryUpdatedAt?.toISOString() ?? null,
      createdAt: project.createdAt.toISOString(),
      updatedAt: project.updatedAt.toISOString(),
      priceMinPaise: project.priceMinPaise.toString(),
      priceMaxPaise: project.priceMaxPaise.toString(),
      media: media.map((item) => ({
        id: item.id,
        mediaType: item.mediaType,
        title: item.title,
        isPublic: item.isPublic,
        isApproved: item.isApproved,
        sortOrder: item.sortOrder,
        createdAt: item.createdAt.toISOString(),
      })),
      mandates: mandates.map((mandate) => ({
        id: mandate.id,
        route: mandate.route,
        versionNumber: mandate.versionNumber,
        isActive: mandate.isActive,
        builderCommissionBps: mandate.builderCommissionBps,
        basePlatformRetentionBps: mandate.basePlatformRetentionBps,
        tierDiscountsAllowed: mandate.tierDiscountsAllowed,
        qualifyingEvent: mandate.qualifyingEvent,
        paymentTimelineDays: mandate.paymentTimelineDays,
        leadProtectionDays: mandate.leadProtectionDays,
        builderSlaHours: mandate.builderSlaHours,
        effectiveFrom: mandate.effectiveFrom.toISOString(),
        effectiveTo: mandate.effectiveTo?.toISOString() ?? null,
      })),
    };
  }

  // ---------------------------------------------------------------------------
  // Compliance expiring soon (<= 30 days)
  // ---------------------------------------------------------------------------
  async getExpiringCompliance() {
    const now = new Date();
    const cutoffDate = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const documents = await this.db
      .select({
        id: complianceDocuments.id,
        ownerType: complianceDocuments.ownerType,
        ownerId: complianceDocuments.ownerId,
        docType: complianceDocuments.docType,
        stateCode: complianceDocuments.stateCode,
        docNumber: complianceDocuments.docNumber,
        originalFilename: complianceDocuments.originalFilename,
        expiresOn: complianceDocuments.expiresOn,
        verificationStatus: complianceDocuments.verificationStatus,
        createdAt: complianceDocuments.createdAt,
      })
      .from(complianceDocuments)
      .where(
        and(
          isNotNull(complianceDocuments.expiresOn),
          lte(complianceDocuments.expiresOn, cutoffDate),
        ),
      )
      .orderBy(asc(complianceDocuments.expiresOn));

    const projectReras = await this.db
      .select({
        id: projects.id,
        slug: projects.slug,
        title: projects.title,
        approvalStatus: projects.approvalStatus,
        builderBrandName: builders.brandName,
        reraRegistrationNumber: projects.reraRegistrationNumber,
        reraAuthorityName: projects.reraAuthorityName,
        reraValidUntil: projects.reraValidUntil,
      })
      .from(projects)
      .innerJoin(builders, eq(projects.builderId, builders.id))
      .where(
        and(
          eq(projects.isReraExempt, false),
          isNotNull(projects.reraValidUntil),
          lte(projects.reraValidUntil, cutoffDate),
          gte(
            sql`CASE WHEN ${projects.approvalStatus} IN ('LIVE', 'PAUSED') THEN 1 ELSE 0 END`,
            1,
          ),
        ),
      )
      .orderBy(asc(projects.reraValidUntil));

    return {
      data: documents.map((doc) => ({
        ...doc,
        createdAt: doc.createdAt.toISOString(),
      })),
      projectReras,
      meta: {
        cutoffDate,
        documentCount: documents.length,
        projectReraCount: projectReras.length,
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Admin dashboard
  // ---------------------------------------------------------------------------
  async getDashboard() {
    const now = new Date();
    const cutoffDate = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const [
      pendingKycRows,
      pendingBuilderRows,
      pendingProjectRows,
      slaBreachedRows,
      openDisputeRows,
      awaitingBookingRows,
      expiringDocRows,
      expiringProjectReraRows,
    ] = await Promise.all([
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(partnerProfiles)
        .where(eq(partnerProfiles.kycStatus, 'PENDING_REVIEW')),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(builders)
        .where(eq(builders.verificationStatus, 'PENDING_REVIEW')),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(projects)
        .where(eq(projects.approvalStatus, 'PENDING_REVIEW')),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(leads)
        .where(and(eq(leads.status, 'SUBMITTED'), sql`${leads.slaDueAt} < ${now}`)),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(leadDisputes)
        .where(inArray(leadDisputes.status, ['OPEN', 'UNDER_REVIEW'])),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(bookings)
        .where(eq(bookings.status, 'SUBMITTED')),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(complianceDocuments)
        .where(
          and(
            isNotNull(complianceDocuments.expiresOn),
            lte(complianceDocuments.expiresOn, cutoffDate),
          ),
        ),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(projects)
        .where(
          and(
            eq(projects.isReraExempt, false),
            isNotNull(projects.reraValidUntil),
            lte(projects.reraValidUntil, cutoffDate),
            inArray(projects.approvalStatus, ['LIVE', 'PAUSED']),
          ),
        ),
    ]);

    const pendingBookings = await this.db
      .select({
        id: bookings.id,
        bookingCode: bookings.bookingCode,
        status: bookings.status,
        unitIdentifier: bookings.unitIdentifier,
        saleValuePaise: bookings.saleValuePaise,
        bookingDate: bookings.bookingDate,
        createdAt: bookings.createdAt,
        leadId: bookings.leadId,
        leadCode: leads.leadCode,
        buyerFullName: leads.buyerFullName,
        projectTitle: projects.title,
        builderBrandName: builders.brandName,
        partnerFullName: users.fullName,
        partnerEmail: users.email,
      })
      .from(bookings)
      .innerJoin(leads, eq(bookings.leadId, leads.id))
      .innerJoin(projects, eq(bookings.projectId, projects.id))
      .innerJoin(builders, eq(bookings.builderId, builders.id))
      .innerJoin(users, eq(bookings.partnerUserId, users.id))
      .where(eq(bookings.status, 'SUBMITTED'))
      .orderBy(asc(bookings.createdAt))
      .limit(10);

    const expiringDocs = Number(expiringDocRows[0]?.count ?? 0);
    const expiringProjectReras = Number(expiringProjectReraRows[0]?.count ?? 0);

    return {
      counts: {
        pendingKyc: Number(pendingKycRows[0]?.count ?? 0),
        pendingBuilders: Number(pendingBuilderRows[0]?.count ?? 0),
        pendingProjects: Number(pendingProjectRows[0]?.count ?? 0),
        slaBreachedLeads: Number(slaBreachedRows[0]?.count ?? 0),
        openDisputes: Number(openDisputeRows[0]?.count ?? 0),
        bookingsAwaitingVerification: Number(awaitingBookingRows[0]?.count ?? 0),
        expiringDocs: expiringDocs + expiringProjectReras,
      },
      pendingBookings: pendingBookings.map((row) => ({
        ...row,
        saleValuePaise: row.saleValuePaise.toString(),
        createdAt: row.createdAt.toISOString(),
      })),
      meta: {
        generatedAt: now.toISOString(),
        expiringCutoffDate: cutoffDate,
        expiringComplianceDocs: expiringDocs,
        expiringProjectReras,
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Immutable audit log viewer
  // ---------------------------------------------------------------------------
  async listAuditLogs(query: AuditLogListQueryInput) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const conditions: SQL[] = [];
    if (query.actorUserId) conditions.push(eq(auditLogs.actorUserId, query.actorUserId));
    if (query.action) conditions.push(ilike(auditLogs.action, `%${query.action}%`));
    if (query.entityType) {
      conditions.push(ilike(auditLogs.entityType, `%${query.entityType}%`));
    }
    if (query.entityId) conditions.push(eq(auditLogs.entityId, query.entityId));
    if (query.dateFrom) {
      conditions.push(sql`${auditLogs.createdAt} >= (${query.dateFrom}::date)::timestamptz`);
    }
    if (query.dateTo) {
      conditions.push(
        sql`${auditLogs.createdAt} < ((${query.dateTo}::date) + interval '1 day')::timestamptz`,
      );
    }
    if (query.search) {
      const pattern = `%${query.search.replace(/[%_]/g, (character) => `\\${character}`)}%`;
      const clause = or(
        ilike(auditLogs.action, pattern),
        ilike(auditLogs.entityType, pattern),
        ilike(auditLogs.entityId, pattern),
        ilike(auditLogs.requestId, pattern),
        ilike(users.fullName, pattern),
        ilike(users.email, pattern),
      );
      if (clause) conditions.push(clause);
    }
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await this.db
      .select({
        log: auditLogs,
        actorFullName: users.fullName,
        actorEmail: users.email,
      })
      .from(auditLogs)
      .leftJoin(users, eq(auditLogs.actorUserId, users.id))
      .where(whereClause)
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(limit)
      .offset((page - 1) * limit);

    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(auditLogs)
      .leftJoin(users, eq(auditLogs.actorUserId, users.id))
      .where(whereClause);
    const total = Number(countRow?.total ?? 0);

    return {
      data: rows.map((row) => ({
        id: row.log.id.toString(),
        actorUserId: row.log.actorUserId,
        actorRole: row.log.actorRole,
        actorFullName: row.actorFullName,
        actorEmail: row.actorEmail,
        action: row.log.action,
        entityType: row.log.entityType,
        entityId: row.log.entityId,
        beforeJson: row.log.beforeJson,
        afterJson: row.log.afterJson,
        requestId: row.log.requestId,
        ipAddress: row.log.ipAddress,
        createdAt: row.log.createdAt.toISOString(),
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  private async loadDocumentsForOwners(
    ownerType: 'USER' | 'BUILDER',
    ownerIds: string[],
  ) {
    const grouped = new Map<
      string,
      Array<{
        id: string;
        docType: string;
        docNumber: string | null;
        stateCode: string | null;
        originalFilename: string;
        mimeType: string;
        sizeBytes: string;
        expiresOn: string | null;
        verificationStatus: VerificationStatus;
        createdAt: string;
      }>
    >();
    if (ownerIds.length === 0) return grouped;

    const docs = await this.db
      .select({
        id: complianceDocuments.id,
        ownerId: complianceDocuments.ownerId,
        docType: complianceDocuments.docType,
        docNumber: complianceDocuments.docNumber,
        stateCode: complianceDocuments.stateCode,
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
          eq(complianceDocuments.ownerType, ownerType),
          inArray(complianceDocuments.ownerId, ownerIds),
        ),
      )
      .orderBy(desc(complianceDocuments.createdAt));

    for (const doc of docs) {
      const list = grouped.get(doc.ownerId) ?? [];
      list.push({
        id: doc.id,
        docType: doc.docType,
        docNumber: doc.docNumber,
        stateCode: doc.stateCode,
        originalFilename: doc.originalFilename,
        mimeType: doc.mimeType,
        sizeBytes: doc.sizeBytes.toString(),
        expiresOn: doc.expiresOn,
        verificationStatus: doc.verificationStatus,
        createdAt: doc.createdAt.toISOString(),
      });
      grouped.set(doc.ownerId, list);
    }
    return grouped;
  }
}
