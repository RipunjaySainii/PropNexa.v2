import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type {
  BuilderProfilePatchInput,
  MediaAttachInput,
  ProjectCreateInput,
  ProjectPatchInput,
  UnitCreateInput,
  UnitPatchInput,
} from '@propnexa/shared';
import { isAdminRole } from '@propnexa/shared';
import { AppError } from '../../common/errors/app-error';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import {
  builderMembers,
  builders,
  cities,
  commissionMandates,
  projectMedia,
  projects,
  projectUnits,
  propertyCategories,
  states,
} from '../../db/schema';
import type { RequestAuditMeta } from '../../common/http-request-meta';
import { FilesService } from '../files/files.service';
import { AuditService } from '../audit/audit.service';
import { assertReraGate } from '../projects/rera-gate';
import { slugifyTitle } from '../projects/project-utils';

type ProjectRow = typeof projects.$inferSelect;
type UnitRow = typeof projectUnits.$inferSelect;
type MediaRow = typeof projectMedia.$inferSelect;
type MandateRow = typeof commissionMandates.$inferSelect;

@Injectable()
export class BuildersService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly filesService: FilesService,
    private readonly audit: AuditService,
  ) {}

  private async getActiveMemberships(userId: string) {
    return this.db
      .select({
        builderId: builderMembers.builderId,
        memberRole: builderMembers.memberRole,
      })
      .from(builderMembers)
      .where(and(eq(builderMembers.userId, userId), eq(builderMembers.isActive, true)))
      .orderBy(asc(builderMembers.createdAt));
  }

  private async requireMembership(userId: string) {
    const memberships = await this.getActiveMemberships(userId);
    if (memberships.length === 0) {
      throw new AppError('FORBIDDEN_ROLE', 'No active builder membership is associated with this account.');
    }
    return memberships[0];
  }

  private async isMemberOfBuilder(userId: string, builderId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: builderMembers.id })
      .from(builderMembers)
      .where(
        and(
          eq(builderMembers.userId, userId),
          eq(builderMembers.builderId, builderId),
          eq(builderMembers.isActive, true),
        ),
      )
      .limit(1);
    return Boolean(row);
  }

  private async requireProjectOwnership(
    userId: string,
    projectId: string,
  ): Promise<ProjectRow> {
    const [project] = await this.db
      .select()
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);
    if (!project) throw new AppError('NOT_FOUND', 'Project not found.');
    const allowed = await this.isMemberOfBuilder(userId, project.builderId);
    if (!allowed) {
      throw new AppError('CROSS_TENANT_FORBIDDEN', 'This project belongs to another builder.');
    }
    return project;
  }

  async getProfile(userId: string) {
    const membership = await this.requireMembership(userId);
    const [builder] = await this.db
      .select()
      .from(builders)
      .where(eq(builders.id, membership.builderId))
      .limit(1);
    if (!builder) throw new AppError('NOT_FOUND', 'Builder profile not found.');
    const memberships = await this.getActiveMemberships(userId);

    return {
      id: builder.id,
      legalName: builder.legalName,
      brandName: builder.brandName,
      cinOrLlpin: builder.cinOrLlpin,
      gstin: builder.gstin,
      panLast4: builder.panLast4,
      authorizedSignatoryName: builder.authorizedSignatoryName,
      authorizedSignatoryEmail: builder.authorizedSignatoryEmail,
      registeredAddress: builder.registeredAddress,
      hqCityId: builder.hqCityId,
      verificationStatus: builder.verificationStatus,
      agreementSignedAt: builder.agreementSignedAt?.toISOString() ?? null,
      verifiedAt: builder.verifiedAt?.toISOString() ?? null,
      rejectionReason: builder.rejectionReason,
      membership: membership.memberRole,
      memberships,
    };
  }

  async updateProfile(
    userId: string,
    input: BuilderProfilePatchInput,
    meta: RequestAuditMeta,
  ) {
    const membership = await this.requireMembership(userId);
    const [builder] = await this.db
      .select()
      .from(builders)
      .where(eq(builders.id, membership.builderId))
      .limit(1);
    if (!builder) throw new AppError('NOT_FOUND', 'Builder profile not found.');

    if (input.hqCityId) {
      const [city] = await this.db
        .select({ id: cities.id })
        .from(cities)
        .where(and(eq(cities.id, input.hqCityId), eq(cities.isActive, true)))
        .limit(1);
      if (!city) throw new AppError('VALIDATION_ERROR', 'Select a valid active HQ city.');
    }

    const patch: Partial<typeof builders.$inferInsert> = {};
    const allowedKeys: Array<keyof BuilderProfilePatchInput> = [
      'legalName',
      'brandName',
      'cinOrLlpin',
      'gstin',
      'authorizedSignatoryName',
      'authorizedSignatoryEmail',
      'registeredAddress',
      'hqCityId',
    ];
    for (const key of allowedKeys) {
      if (input[key] !== undefined) {
        (patch as Record<string, unknown>)[key] = input[key];
      }
    }

    if (Object.keys(patch).length > 0) {
      await this.db
        .update(builders)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(builders.id, builder.id));
    }

    await this.audit.log({
      actorUserId: userId,
      actorRole: 'BUILDER_USER',
      action: 'BUILDER_PROFILE_UPDATED',
      entityType: 'builder',
      entityId: builder.id,
      afterJson: { fields: Object.keys(patch) },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });

    return this.getProfile(userId);
  }

  async listProjects(userId: string) {
    const memberships = await this.getActiveMemberships(userId);
    if (memberships.length === 0) return { data: [] };
    const rows = await this.db
      .select()
      .from(projects)
      .where(
        inArray(
          projects.builderId,
          memberships.map((membership) => membership.builderId),
        ),
      )
      .orderBy(desc(projects.createdAt));

    return { data: rows.map((row) => this.toProjectSummary(row)) };
  }

  async getProject(userId: string, projectId: string) {
    const project = await this.requireProjectOwnership(userId, projectId);
    const units = await this.db
      .select()
      .from(projectUnits)
      .where(eq(projectUnits.projectId, project.id))
      .orderBy(asc(projectUnits.unitLabel));
    const media = await this.db
      .select()
      .from(projectMedia)
      .where(eq(projectMedia.projectId, project.id))
      .orderBy(asc(projectMedia.sortOrder), asc(projectMedia.createdAt));

    return {
      ...this.toProjectDetail(project),
      units: units.map((unit) => this.toUnitDto(unit)),
      media: media.map((mediaRow) => this.toMediaDto(mediaRow)),
    };
  }

  async createProject(userId: string, input: ProjectCreateInput, meta: RequestAuditMeta) {
    const membership = await this.requireMembership(userId);
    const city = await this.requireActiveCity(input.cityId);
    const category = await this.requireActiveCategory(input.categoryId);
    const state = await this.requireState(city.stateCode);

    const priceMin = BigInt(input.priceMinPaise);
    const priceMax = BigInt(input.priceMaxPaise);
    if (priceMax < priceMin) {
      throw new AppError('VALIDATION_ERROR', 'Maximum price must be greater than or equal to minimum price.');
    }

    const [created] = await this.db
      .insert(projects)
      .values({
        slug: slugifyTitle(input.title),
        builderId: membership.builderId,
        cityId: city.id,
        categoryId: category.id,
        title: input.title,
        locality: input.locality,
        description: input.description,
        approvalStatus: 'DRAFT',
        possessionStatus: input.possessionStatus,
        expectedPossessionDate: input.expectedPossessionDate ?? null,
        priceMinPaise: priceMin,
        priceMaxPaise: priceMax,
        priceCurrency: 'INR',
        isReraExempt: input.isReraExempt,
        reraExemptionReason: input.reraExemptionReason?.trim() || null,
        reraRegistrationNumber: input.reraRegistrationNumber?.trim() || null,
        reraShortCode: input.reraShortCode?.trim() || null,
        reraAuthorityName: state.reraAuthorityName,
        reraPortalUrl: state.reraPortalUrl,
        reraValidUntil: input.reraValidUntil ?? null,
      })
      .returning();

    await this.audit.log({
      actorUserId: userId,
      actorRole: 'BUILDER_USER',
      action: 'PROJECT_CREATED',
      entityType: 'project',
      entityId: created.id,
      afterJson: {
        builderId: created.builderId,
        approvalStatus: created.approvalStatus,
        title: created.title,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });

    return this.getProject(userId, created.id);
  }

  async updateProject(
    userId: string,
    projectId: string,
    input: ProjectPatchInput,
    meta: RequestAuditMeta,
  ) {
    const existing = await this.requireProjectOwnership(userId, projectId);
    if (existing.approvalStatus === 'ARCHIVED') {
      throw new AppError('INVALID_STATE_TRANSITION', 'Archived projects cannot be edited.');
    }

    const patch: Partial<typeof projects.$inferInsert> = {};
    if (input.cityId !== undefined) {
      const city = await this.requireActiveCity(input.cityId);
      const state = await this.requireState(city.stateCode);
      patch.cityId = city.id;
      patch.reraAuthorityName = state.reraAuthorityName;
      patch.reraPortalUrl = state.reraPortalUrl;
    }
    if (input.categoryId !== undefined) {
      const category = await this.requireActiveCategory(input.categoryId);
      patch.categoryId = category.id;
    }
    if (input.title !== undefined) patch.title = input.title;
    if (input.locality !== undefined) patch.locality = input.locality;
    if (input.description !== undefined) patch.description = input.description;
    if (input.possessionStatus !== undefined) patch.possessionStatus = input.possessionStatus;
    if (input.expectedPossessionDate !== undefined) {
      patch.expectedPossessionDate = input.expectedPossessionDate ?? null;
    }
    if (input.priceMinPaise !== undefined) patch.priceMinPaise = BigInt(input.priceMinPaise);
    if (input.priceMaxPaise !== undefined) patch.priceMaxPaise = BigInt(input.priceMaxPaise);
    if (input.isReraExempt !== undefined) patch.isReraExempt = input.isReraExempt;
    if (input.reraExemptionReason !== undefined) {
      patch.reraExemptionReason = input.reraExemptionReason?.trim() || null;
    }
    if (input.reraRegistrationNumber !== undefined) {
      patch.reraRegistrationNumber = input.reraRegistrationNumber?.trim() || null;
    }
    if (input.reraShortCode !== undefined) {
      patch.reraShortCode = input.reraShortCode?.trim() || null;
    }
    if (input.reraValidUntil !== undefined) patch.reraValidUntil = input.reraValidUntil ?? null;

    const nextMin = patch.priceMinPaise ?? existing.priceMinPaise;
    const nextMax = patch.priceMaxPaise ?? existing.priceMaxPaise;
    if (nextMax < nextMin) {
      throw new AppError('VALIDATION_ERROR', 'Maximum price must be greater than or equal to minimum price.');
    }

    const nextRera = {
      isReraExempt: patch.isReraExempt ?? existing.isReraExempt,
      reraExemptionReason:
        patch.reraExemptionReason !== undefined
          ? patch.reraExemptionReason
          : existing.reraExemptionReason,
      reraRegistrationNumber:
        patch.reraRegistrationNumber !== undefined
          ? patch.reraRegistrationNumber
          : existing.reraRegistrationNumber,
    };
    if (!['DRAFT', 'REJECTED', 'ARCHIVED'].includes(existing.approvalStatus)) {
      assertReraGate(nextRera);
    }

    if (Object.keys(patch).length > 0) {
      await this.db
        .update(projects)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(projects.id, existing.id));
    }

    await this.audit.log({
      actorUserId: userId,
      actorRole: 'BUILDER_USER',
      action: 'PROJECT_UPDATED',
      entityType: 'project',
      entityId: existing.id,
      beforeJson: { approvalStatus: existing.approvalStatus },
      afterJson: { fields: Object.keys(patch) },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });

    return this.getProject(userId, existing.id);
  }

  async submitProject(userId: string, projectId: string, meta: RequestAuditMeta) {
    const existing = await this.requireProjectOwnership(userId, projectId);
    if (existing.approvalStatus !== 'DRAFT') {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        'Only DRAFT projects can be submitted for review.',
      );
    }
    assertReraGate(existing);

    await this.db
      .update(projects)
      .set({
        approvalStatus: 'PENDING_REVIEW',
        submittedAt: new Date(),
        rejectionReason: null,
        updatedAt: new Date(),
      })
      .where(eq(projects.id, existing.id));

    await this.audit.log({
      actorUserId: userId,
      actorRole: 'BUILDER_USER',
      action: 'PROJECT_SUBMITTED',
      entityType: 'project',
      entityId: existing.id,
      beforeJson: { approvalStatus: existing.approvalStatus },
      afterJson: { approvalStatus: 'PENDING_REVIEW' },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });

    return this.getProject(userId, existing.id);
  }

  async createUnit(
    userId: string,
    projectId: string,
    input: UnitCreateInput,
    meta: RequestAuditMeta,
  ) {
    const project = await this.requireProjectOwnership(userId, projectId);
    if (input.availableUnits > input.totalUnits) {
      throw new AppError('VALIDATION_ERROR', 'Available units cannot exceed total units.');
    }
    const carpet = this.normalizeArea(input.carpetAreaSqft);
    const superArea = this.normalizeArea(input.superAreaSqft);

    const [created] = await this.db
      .insert(projectUnits)
      .values({
        projectId: project.id,
        unitLabel: input.unitLabel,
        carpetAreaSqft: carpet,
        superAreaSqft: superArea,
        basePricePaise: BigInt(input.basePricePaise),
        totalUnits: input.totalUnits,
        availableUnits: input.availableUnits,
        availabilityStatus: input.availabilityStatus,
      })
      .returning();

    await this.db
      .update(projects)
      .set({ inventoryUpdatedAt: new Date(), updatedAt: new Date() })
      .where(eq(projects.id, project.id));
    await this.audit.log({
      actorUserId: userId,
      actorRole: 'BUILDER_USER',
      action: 'PROJECT_UNIT_CREATED',
      entityType: 'project_unit',
      entityId: created.id,
      afterJson: { projectId: project.id, unitLabel: created.unitLabel },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });
    return this.toUnitDto(created);
  }

  async updateUnit(
    userId: string,
    unitId: string,
    input: UnitPatchInput,
    meta: RequestAuditMeta,
  ) {
    const [unit] = await this.db
      .select()
      .from(projectUnits)
      .where(eq(projectUnits.id, unitId))
      .limit(1);
    if (!unit) throw new AppError('NOT_FOUND', 'Unit not found.');
    const project = await this.requireProjectOwnership(userId, unit.projectId);

    const nextTotal = input.totalUnits ?? unit.totalUnits;
    const nextAvailable = input.availableUnits ?? unit.availableUnits;
    if (nextAvailable > nextTotal) {
      throw new AppError('VALIDATION_ERROR', 'Available units cannot exceed total units.');
    }

    const patch: Partial<typeof projectUnits.$inferInsert> = {};
    if (input.unitLabel !== undefined) patch.unitLabel = input.unitLabel;
    if (input.carpetAreaSqft !== undefined) {
      patch.carpetAreaSqft = this.normalizeArea(input.carpetAreaSqft);
    }
    if (input.superAreaSqft !== undefined) {
      patch.superAreaSqft = this.normalizeArea(input.superAreaSqft);
    }
    if (input.basePricePaise !== undefined) {
      patch.basePricePaise = BigInt(input.basePricePaise);
    }
    if (input.totalUnits !== undefined) patch.totalUnits = input.totalUnits;
    if (input.availableUnits !== undefined) patch.availableUnits = input.availableUnits;
    if (input.availabilityStatus !== undefined) patch.availabilityStatus = input.availabilityStatus;

    const [updated] = await this.db
      .update(projectUnits)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(projectUnits.id, unit.id))
      .returning();

    await this.db
      .update(projects)
      .set({ inventoryUpdatedAt: new Date(), updatedAt: new Date() })
      .where(eq(projects.id, project.id));

    await this.audit.log({
      actorUserId: userId,
      actorRole: 'BUILDER_USER',
      action: 'PROJECT_UNIT_UPDATED',
      entityType: 'project_unit',
      entityId: unit.id,
      beforeJson: { totalUnits: unit.totalUnits, availableUnits: unit.availableUnits },
      afterJson: { totalUnits: updated.totalUnits, availableUnits: updated.availableUnits },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });

    return this.toUnitDto(updated);
  }

  async attachMedia(
    userId: string,
    projectId: string,
    input: MediaAttachInput,
    meta: RequestAuditMeta,
  ) {
    const project = await this.requireProjectOwnership(userId, projectId);
    await this.filesService.assertOwnedStorageKey(input.storageKey, userId);

    const [created] = await this.db
      .insert(projectMedia)
      .values({
        projectId: project.id,
        mediaType: input.mediaType,
        title: input.title ?? null,
        storageKey: input.storageKey,
        isPublic: input.isPublic ?? false,
        // Builder uploads require explicit admin approval; never auto-approved.
        isApproved: false,
        sortOrder: input.sortOrder ?? 0,
      })
      .returning();

    await this.audit.log({
      actorUserId: userId,
      actorRole: 'BUILDER_USER',
      action: 'PROJECT_MEDIA_ATTACHED',
      entityType: 'project_media',
      entityId: created.id,
      afterJson: { projectId: project.id, mediaType: created.mediaType, isPublic: created.isPublic },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });

    return this.toMediaDto(created);
  }

  async getProjectMandates(userId: string, projectId: string) {
    const project = await this.requireProjectOwnership(userId, projectId);
    const rows = await this.db
      .select()
      .from(commissionMandates)
      .where(eq(commissionMandates.projectId, project.id))
      .orderBy(asc(commissionMandates.route), desc(commissionMandates.versionNumber));
    return { data: rows.map((row) => this.toMandateDto(row)) };
  }

  private async requireActiveCity(cityId: string) {
    const [city] = await this.db
      .select({ id: cities.id, stateCode: cities.stateCode })
      .from(cities)
      .where(and(eq(cities.id, cityId), eq(cities.isActive, true)))
      .limit(1);
    if (!city) throw new AppError('VALIDATION_ERROR', 'Select a valid active city.');
    return city;
  }

  private async requireActiveCategory(categoryId: string) {
    const [category] = await this.db
      .select({ id: propertyCategories.id })
      .from(propertyCategories)
      .where(and(eq(propertyCategories.id, categoryId), eq(propertyCategories.isActive, true)))
      .limit(1);
    if (!category) throw new AppError('VALIDATION_ERROR', 'Select a valid active property category.');
    return category;
  }

  private async requireState(stateCode: string) {
    const [state] = await this.db
      .select({
        code: states.code,
        reraAuthorityName: states.reraAuthorityName,
        reraPortalUrl: states.reraPortalUrl,
      })
      .from(states)
      .where(and(eq(states.code, stateCode), eq(states.isActive, true)))
      .limit(1);
    if (!state) throw new AppError('VALIDATION_ERROR', 'State RERA configuration is not active.');
    return state;
  }

  private normalizeArea(value: string | number | null | undefined): string | null {
    if (value === null || value === undefined || value === '') return null;
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      throw new AppError('VALIDATION_ERROR', 'Area must be a positive number.');
    }
    return String(numeric);
  }

  private toProjectSummary(row: ProjectRow) {
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      cityId: row.cityId,
      categoryId: row.categoryId,
      locality: row.locality,
      approvalStatus: row.approvalStatus,
      isFeatured: row.isFeatured,
      featuredUntil: row.featuredUntil?.toISOString() ?? null,
      possessionStatus: row.possessionStatus,
      expectedPossessionDate: row.expectedPossessionDate,
      priceMinPaise: row.priceMinPaise.toString(),
      priceMaxPaise: row.priceMaxPaise.toString(),
      isReraExempt: row.isReraExempt,
      reraRegistrationNumber: row.reraRegistrationNumber,
      reraShortCode: row.reraShortCode,
      reraAuthorityName: row.reraAuthorityName,
      reraPortalUrl: row.reraPortalUrl,
      reraValidUntil: row.reraValidUntil,
      rejectionReason: row.rejectionReason,
      inventoryUpdatedAt: row.inventoryUpdatedAt?.toISOString() ?? null,
      submittedAt: row.submittedAt?.toISOString() ?? null,
      approvedAt: row.approvedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toProjectDetail(row: ProjectRow) {
    return {
      ...this.toProjectSummary(row),
      description: row.description,
      reraExemptionReason: row.reraExemptionReason,
      primaryImageUrl: null,
    };
  }

  private toUnitDto(unit: UnitRow) {
    return {
      id: unit.id,
      projectId: unit.projectId,
      unitLabel: unit.unitLabel,
      carpetAreaSqft: unit.carpetAreaSqft,
      superAreaSqft: unit.superAreaSqft,
      basePricePaise: unit.basePricePaise.toString(),
      totalUnits: unit.totalUnits,
      availableUnits: unit.availableUnits,
      availabilityStatus: unit.availabilityStatus,
      updatedAt: unit.updatedAt.toISOString(),
    };
  }

  private toMediaDto(mediaRow: MediaRow) {
    return {
      id: mediaRow.id,
      projectId: mediaRow.projectId,
      mediaType: mediaRow.mediaType,
      title: mediaRow.title,
      isPublic: mediaRow.isPublic,
      isApproved: mediaRow.isApproved,
      sortOrder: mediaRow.sortOrder,
      createdAt: mediaRow.createdAt.toISOString(),
    };
  }

  private toMandateDto(mandate: MandateRow) {
    return {
      id: mandate.id,
      projectId: mandate.projectId,
      route: mandate.route,
      versionNumber: mandate.versionNumber,
      isActive: mandate.isActive,
      builderCommissionBps: mandate.builderCommissionBps,
      basePlatformRetentionBps: mandate.basePlatformRetentionBps,
      tierDiscountsAllowed: mandate.tierDiscountsAllowed,
      qualifyingEvent: mandate.qualifyingEvent,
      paymentTimelineDays: mandate.paymentTimelineDays,
      deductionsNote: mandate.deductionsNote,
      leadProtectionDays: mandate.leadProtectionDays,
      builderSlaHours: mandate.builderSlaHours,
      effectiveFrom: mandate.effectiveFrom.toISOString(),
      effectiveTo: mandate.effectiveTo?.toISOString() ?? null,
      createdAt: mandate.createdAt.toISOString(),
    };
  }
}
