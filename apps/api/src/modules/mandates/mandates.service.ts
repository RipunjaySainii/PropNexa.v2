import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import type { MandateCreateInput } from '@propnexa/shared';
import { AppError } from '../../common/errors/app-error';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import {
  builders,
  cities,
  commissionMandates,
  complianceDocuments,
  projects,
  propertyCategories,
  states,
} from '../../db/schema';
import type { AuthenticatedUser } from '../../common/types/authenticated-request';
import type { RequestAuditMeta } from '../../common/http-request-meta';
import { AuditService } from '../audit/audit.service';

type MandateRow = typeof commissionMandates.$inferSelect;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class MandatesService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async listAllMandates() {
    const projectRows = await this.db
      .select({
        id: projects.id,
        slug: projects.slug,
        title: projects.title,
        approvalStatus: projects.approvalStatus,
        builderBrandName: builders.brandName,
        city: cities.name,
        state: states.name,
      })
      .from(projects)
      .innerJoin(builders, eq(projects.builderId, builders.id))
      .innerJoin(cities, eq(projects.cityId, cities.id))
      .innerJoin(states, eq(cities.stateCode, states.code))
      .orderBy(asc(projects.title));

    const mandateRows = await this.db
      .select()
      .from(commissionMandates)
      .orderBy(
        asc(commissionMandates.projectId),
        asc(commissionMandates.route),
        desc(commissionMandates.versionNumber),
      );

    const mandatesByProject = new Map<string, ReturnType<MandatesService['toMandateDto']>[]>();
    for (const row of mandateRows) {
      const list = mandatesByProject.get(row.projectId) ?? [];
      list.push(this.toMandateDto(row));
      mandatesByProject.set(row.projectId, list);
    }

    return {
      data: projectRows.map((project) => ({
        ...project,
        mandates: mandatesByProject.get(project.id) ?? [],
      })),
    };
  }

  async listProjectMandates(projectId: string) {
    if (!UUID_REGEX.test(projectId)) {
      throw new AppError('NOT_FOUND', 'Project not found.');
    }
    const [project] = await this.db
      .select({
        id: projects.id,
        slug: projects.slug,
        title: projects.title,
        approvalStatus: projects.approvalStatus,
      })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);
    if (!project) throw new AppError('NOT_FOUND', 'Project not found.');

    const rows = await this.db
      .select()
      .from(commissionMandates)
      .where(eq(commissionMandates.projectId, projectId))
      .orderBy(
        asc(commissionMandates.route),
        desc(commissionMandates.versionNumber),
      );

    return {
      project,
      data: rows.map((row) => this.toMandateDto(row)),
    };
  }

  async createMandateVersion(
    admin: AuthenticatedUser,
    projectId: string,
    input: MandateCreateInput,
    meta: RequestAuditMeta,
  ) {
    if (!UUID_REGEX.test(projectId)) {
      throw new AppError('NOT_FOUND', 'Project not found.');
    }
    if (input.route === 'DIRECT') {
      if (input.basePlatformRetentionBps !== 0 || input.tierDiscountsAllowed !== false) {
        throw new AppError(
          'VALIDATION_ERROR',
          'DIRECT mandates must have basePlatformRetentionBps = 0 and tierDiscountsAllowed = false.',
        );
      }
    }
    if (input.mandateDocId) {
      const [doc] = await this.db
        .select({ id: complianceDocuments.id })
        .from(complianceDocuments)
        .where(eq(complianceDocuments.id, input.mandateDocId))
        .limit(1);
      if (!doc) {
        throw new AppError('VALIDATION_ERROR', 'Referenced mandate document was not found.');
      }
    }

    const created = await this.db.transaction(async (tx) => {
      // Serialize concurrent mandate version creation for the same project.
      await tx.execute(
        sql`SELECT id FROM projects WHERE id = ${projectId}::uuid FOR UPDATE`,
      );
      const [project] = await tx
        .select({
          id: projects.id,
          title: projects.title,
          approvalStatus: projects.approvalStatus,
        })
        .from(projects)
        .where(eq(projects.id, projectId))
        .limit(1);
      if (!project) throw new AppError('NOT_FOUND', 'Project not found.');

      const [active] = await tx
        .select()
        .from(commissionMandates)
        .where(
          and(
            eq(commissionMandates.projectId, projectId),
            eq(commissionMandates.route, input.route),
            eq(commissionMandates.isActive, true),
            isNull(commissionMandates.effectiveTo),
          ),
        )
        .limit(1);

      const [maxVersionRow] = await tx
        .select({
          maxVersion: sql<number>`COALESCE(MAX(${commissionMandates.versionNumber}), 0)::int`,
        })
        .from(commissionMandates)
        .where(
          and(
            eq(commissionMandates.projectId, projectId),
            eq(commissionMandates.route, input.route),
          ),
        );
      const nextVersion = Number(maxVersionRow?.maxVersion ?? 0) + 1;
      const now = new Date();

      if (active) {
        // Closing the active row only touches is_active/effective_to, which the
        // immutability trigger explicitly permits. Original bps values stay untouched.
        await tx
          .update(commissionMandates)
          .set({ isActive: false, effectiveTo: now })
          .where(eq(commissionMandates.id, active.id));
      }

      const [inserted] = await tx
        .insert(commissionMandates)
        .values({
          projectId,
          route: input.route,
          versionNumber: nextVersion,
          isActive: true,
          builderCommissionBps: input.builderCommissionBps,
          basePlatformRetentionBps: input.basePlatformRetentionBps,
          tierDiscountsAllowed: input.tierDiscountsAllowed,
          qualifyingEvent: input.qualifyingEvent,
          paymentTimelineDays: input.paymentTimelineDays,
          deductionsNote: input.deductionsNote?.trim() || null,
          leadProtectionDays: input.leadProtectionDays,
          builderSlaHours: input.builderSlaHours,
          mandateDocId: input.mandateDocId ?? null,
          effectiveFrom: now,
          createdByUserId: admin.userId,
          approvedByUserId: admin.userId,
        })
        .returning();

      await this.audit.log(
        {
          actorUserId: admin.userId,
          actorRole: admin.role,
          action: 'COMMISSION_MANDATE_VERSION_CREATED',
          entityType: 'commission_mandate',
          entityId: inserted.id,
          beforeJson: active
            ? {
                id: active.id,
                versionNumber: active.versionNumber,
                isActive: active.isActive,
                effectiveTo: active.effectiveTo?.toISOString() ?? null,
              }
            : null,
          afterJson: {
            projectId,
            route: inserted.route,
            versionNumber: inserted.versionNumber,
            builderCommissionBps: inserted.builderCommissionBps,
            basePlatformRetentionBps: inserted.basePlatformRetentionBps,
            tierDiscountsAllowed: inserted.tierDiscountsAllowed,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
        },
        tx,
      );

      return inserted;
    });

    return this.toMandateDto(created);
  }

  private toMandateDto(row: MandateRow) {
    return {
      id: row.id,
      projectId: row.projectId,
      route: row.route,
      versionNumber: row.versionNumber,
      isActive: row.isActive,
      builderCommissionBps: row.builderCommissionBps,
      basePlatformRetentionBps: row.basePlatformRetentionBps,
      tierDiscountsAllowed: row.tierDiscountsAllowed,
      qualifyingEvent: row.qualifyingEvent,
      paymentTimelineDays: row.paymentTimelineDays,
      deductionsNote: row.deductionsNote,
      leadProtectionDays: row.leadProtectionDays,
      builderSlaHours: row.builderSlaHours,
      mandateDocId: row.mandateDocId,
      effectiveFrom: row.effectiveFrom.toISOString(),
      effectiveTo: row.effectiveTo?.toISOString() ?? null,
      createdByUserId: row.createdByUserId,
      approvedByUserId: row.approvedByUserId,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
