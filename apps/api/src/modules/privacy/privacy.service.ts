import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, ilike, or, sql, type SQL } from 'drizzle-orm';
import {
  canTransitionDataRightsRequestStatus,
  resolveConsentWithdrawal,
  type AdminDataRightsListQueryInput,
  type ConsentWithdrawalResponseDto,
  type CreateDataRightsRequestInput,
  type DataRightsListQueryInput,
  type DataRightsRequestDto,
  type UpdateDataRightsRequestInput,
  type WithdrawConsentInput,
} from '@propnexa/shared';
import { AppError } from '../../common/errors/app-error';
import type { RequestAuditMeta } from '../../common/http-request-meta';
import type { AuthenticatedUser } from '../../common/types/authenticated-request';
import { DRIZZLE_DB, type Database, type DbExecutor } from '../../db/db.module';
import {
  buyerConsents,
  dataRightsRequests,
  leads,
  users,
} from '../../db/schema';
import { AuditService } from '../audit/audit.service';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type DataRightsRequestRow = typeof dataRightsRequests.$inferSelect;

interface DataRightsRequestJoinRow {
  request: DataRightsRequestRow;
  requesterFullName: string | null;
  requesterEmail: string | null;
  leadCode: string | null;
}

function toDataRightsRequestDto(row: DataRightsRequestJoinRow): DataRightsRequestDto {
  const request = row.request;
  return {
    id: request.id,
    requesterUserId: request.requesterUserId,
    requesterFullName: row.requesterFullName,
    requesterEmail: row.requesterEmail,
    leadId: request.leadId,
    leadCode: row.leadCode,
    requestType: request.requestType,
    status: request.status,
    notes: request.notes,
    resolutionNotes: request.resolutionNotes,
    reviewedByUserId: request.reviewedByUserId,
    reviewedAt: request.reviewedAt?.toISOString() ?? null,
    createdAt: request.createdAt.toISOString(),
    updatedAt: request.updatedAt.toISOString(),
  };
}

@Injectable()
export class PrivacyService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async withdrawConsent(
    user: AuthenticatedUser,
    leadId: string,
    input: WithdrawConsentInput,
    meta: RequestAuditMeta,
  ): Promise<ConsentWithdrawalResponseDto> {
    if (!UUID_REGEX.test(leadId)) {
      throw new AppError('NOT_FOUND', 'Lead not found.');
    }
    const reason = input.reason?.trim() || null;

    return this.db.transaction(async (tx) => {
      const [lead] = await tx
        .select({ id: leads.id, partnerUserId: leads.partnerUserId })
        .from(leads)
        .where(eq(leads.id, leadId))
        .limit(1);
      if (!lead) throw new AppError('NOT_FOUND', 'Lead not found.');
      if (lead.partnerUserId !== user.userId) {
        throw new AppError('CROSS_TENANT_FORBIDDEN', 'This lead belongs to another partner.');
      }

      const [consent] = await tx
        .select()
        .from(buyerConsents)
        .where(eq(buyerConsents.leadId, leadId))
        .limit(1)
        .for('update');
      if (!consent) {
        throw new AppError('NOT_FOUND', 'Buyer consent record not found for this lead.');
      }

      const transition = resolveConsentWithdrawal(consent.withdrawnAt);
      if (!transition.shouldUpdate) {
        await this.audit.log(
          {
            actorUserId: user.userId,
            actorRole: user.role,
            action: 'CONSENT_WITHDRAWAL_REPLAYED',
            entityType: 'buyer_consent',
            entityId: consent.id,
            beforeJson: {
              leadId: lead.id,
              consentId: consent.id,
              withdrawnAt: transition.withdrawnAt.toISOString(),
              alreadyWithdrawn: true,
            },
            afterJson: {
              leadId: lead.id,
              consentId: consent.id,
              withdrawnAt: transition.withdrawnAt.toISOString(),
              reason,
              alreadyWithdrawn: true,
            },
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
          },
          tx,
        );
        return {
          leadId: lead.id,
          consentId: consent.id,
          withdrawnAt: transition.withdrawnAt.toISOString(),
          alreadyWithdrawn: true,
        };
      }

      // One-way consent withdrawal: the DB trigger permits exactly one UPDATE that sets
      // withdrawn_at while it was NULL, and rejects any later change or delete.
      const [updated] = await tx
        .update(buyerConsents)
        .set({ withdrawnAt: transition.withdrawnAt })
        .where(eq(buyerConsents.id, consent.id))
        .returning();

      await this.audit.log(
        {
          actorUserId: user.userId,
          actorRole: user.role,
          action: 'CONSENT_WITHDRAWN',
          entityType: 'buyer_consent',
          entityId: updated.id,
          beforeJson: {
            leadId: lead.id,
            consentId: updated.id,
            withdrawnAt: null,
          },
          afterJson: {
            leadId: lead.id,
            consentId: updated.id,
            withdrawnAt: updated.withdrawnAt?.toISOString() ?? transition.withdrawnAt.toISOString(),
            reason,
            alreadyWithdrawn: false,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
        },
        tx,
      );

      return {
        leadId: lead.id,
        consentId: updated.id,
        withdrawnAt: (updated.withdrawnAt ?? transition.withdrawnAt).toISOString(),
        alreadyWithdrawn: false,
      };
    });
  }

  async createDataRightsRequest(
    user: AuthenticatedUser,
    input: CreateDataRightsRequestInput,
    meta: RequestAuditMeta,
  ): Promise<DataRightsRequestDto> {
    const requestId = await this.db.transaction(async (tx) => {
      if (input.leadId) {
        const [lead] = await tx
          .select({ id: leads.id, partnerUserId: leads.partnerUserId })
          .from(leads)
          .where(eq(leads.id, input.leadId))
          .limit(1);
        if (!lead) throw new AppError('NOT_FOUND', 'Lead not found.');
        if (lead.partnerUserId !== user.userId) {
          throw new AppError('CROSS_TENANT_FORBIDDEN', 'This lead belongs to another partner.');
        }
      }

      const [created] = await tx
        .insert(dataRightsRequests)
        .values({
          requesterUserId: user.userId,
          requesterRole: user.role,
          leadId: input.leadId ?? null,
          requestType: input.requestType,
          status: 'PENDING',
          notes: input.notes.trim(),
        })
        .returning();

      await this.audit.log(
        {
          actorUserId: user.userId,
          actorRole: user.role,
          action: 'DATA_RIGHTS_REQUEST_CREATED',
          entityType: 'data_rights_request',
          entityId: created.id,
          beforeJson: null,
          afterJson: {
            dataRightsRequestId: created.id,
            requesterUserId: created.requesterUserId,
            requesterRole: created.requesterRole,
            leadId: created.leadId,
            requestType: created.requestType,
            status: created.status,
            notes: created.notes,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
        },
        tx,
      );

      return created.id;
    });

    const row = await this.loadRequestById(this.db, requestId);
    if (!row) throw new AppError('NOT_FOUND', 'Data-rights request not found.');
    return toDataRightsRequestDto(row);
  }

  async listPartnerDataRightsRequests(
    userId: string,
    query: DataRightsListQueryInput,
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const conditions: SQL[] = [eq(dataRightsRequests.requesterUserId, userId)];
    if (query.status) conditions.push(eq(dataRightsRequests.status, query.status));
    if (query.requestType) {
      conditions.push(eq(dataRightsRequests.requestType, query.requestType));
    }
    const whereClause = and(...conditions);

    const rows = await this.db
      .select({
        request: dataRightsRequests,
        requesterFullName: users.fullName,
        requesterEmail: users.email,
        leadCode: leads.leadCode,
      })
      .from(dataRightsRequests)
      .innerJoin(users, eq(dataRightsRequests.requesterUserId, users.id))
      .leftJoin(leads, eq(dataRightsRequests.leadId, leads.id))
      .where(whereClause)
      .orderBy(desc(dataRightsRequests.createdAt), desc(dataRightsRequests.id))
      .limit(limit)
      .offset((page - 1) * limit);

    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(dataRightsRequests)
      .innerJoin(users, eq(dataRightsRequests.requesterUserId, users.id))
      .leftJoin(leads, eq(dataRightsRequests.leadId, leads.id))
      .where(whereClause);
    const total = Number(countRow?.total ?? 0);

    return {
      data: rows.map(toDataRightsRequestDto),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async listAdminDataRightsRequests(query: AdminDataRightsListQueryInput) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const conditions: SQL[] = [];
    if (query.status) conditions.push(eq(dataRightsRequests.status, query.status));
    if (query.requestType) {
      conditions.push(eq(dataRightsRequests.requestType, query.requestType));
    }
    if (query.search) {
      const pattern = `%${query.search.replace(/[%_]/g, (character) => `\\${character}`)}%`;
      const searchClause = or(
        ilike(users.fullName, pattern),
        ilike(users.email, pattern),
        ilike(leads.leadCode, pattern),
        ilike(dataRightsRequests.notes, pattern),
        ilike(dataRightsRequests.resolutionNotes, pattern),
      );
      if (searchClause) conditions.push(searchClause);
    }
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await this.db
      .select({
        request: dataRightsRequests,
        requesterFullName: users.fullName,
        requesterEmail: users.email,
        leadCode: leads.leadCode,
      })
      .from(dataRightsRequests)
      .innerJoin(users, eq(dataRightsRequests.requesterUserId, users.id))
      .leftJoin(leads, eq(dataRightsRequests.leadId, leads.id))
      .where(whereClause)
      .orderBy(desc(dataRightsRequests.createdAt), desc(dataRightsRequests.id))
      .limit(limit)
      .offset((page - 1) * limit);

    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(dataRightsRequests)
      .innerJoin(users, eq(dataRightsRequests.requesterUserId, users.id))
      .leftJoin(leads, eq(dataRightsRequests.leadId, leads.id))
      .where(whereClause);
    const total = Number(countRow?.total ?? 0);

    return {
      data: rows.map(toDataRightsRequestDto),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async reviewDataRightsRequest(
    admin: AuthenticatedUser,
    requestId: string,
    input: UpdateDataRightsRequestInput,
    meta: RequestAuditMeta,
  ): Promise<DataRightsRequestDto> {
    if (!UUID_REGEX.test(requestId)) {
      throw new AppError('NOT_FOUND', 'Data-rights request not found.');
    }
    const resolutionNotes = input.resolutionNotes?.trim() || null;
    if (input.status === 'REJECTED' && (!resolutionNotes || resolutionNotes.length < 3)) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Resolution notes are required when rejecting a data-rights request.',
      );
    }

    const now = new Date();
    await this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(dataRightsRequests)
        .where(eq(dataRightsRequests.id, requestId))
        .limit(1)
        .for('update');
      if (!existing) {
        throw new AppError('NOT_FOUND', 'Data-rights request not found.');
      }
      if (!canTransitionDataRightsRequestStatus(existing.status, input.status)) {
        throw new AppError(
          'INVALID_STATE_TRANSITION',
          `Data-rights request cannot move from ${existing.status} to ${input.status}.`,
          { currentStatus: existing.status, targetStatus: input.status },
        );
      }

      const nextResolutionNotes = resolutionNotes ?? existing.resolutionNotes ?? null;
      if (input.status === 'REJECTED' && !nextResolutionNotes) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Resolution notes are required when rejecting a data-rights request.',
        );
      }

      const [updated] = await tx
        .update(dataRightsRequests)
        .set({
          status: input.status,
          resolutionNotes: nextResolutionNotes,
          reviewedByUserId: admin.userId,
          reviewedAt: now,
          updatedAt: now,
        })
        .where(eq(dataRightsRequests.id, existing.id))
        .returning();

      await this.audit.log(
        {
          actorUserId: admin.userId,
          actorRole: admin.role,
          action: 'DATA_RIGHTS_REQUEST_UPDATED',
          entityType: 'data_rights_request',
          entityId: updated.id,
          beforeJson: {
            status: existing.status,
            resolutionNotes: existing.resolutionNotes,
            reviewedByUserId: existing.reviewedByUserId,
            reviewedAt: existing.reviewedAt?.toISOString() ?? null,
          },
          afterJson: {
            dataRightsRequestId: updated.id,
            status: updated.status,
            previousStatus: existing.status,
            newStatus: updated.status,
            resolutionNotes: updated.resolutionNotes,
            reviewedByUserId: updated.reviewedByUserId,
            reviewedAt: updated.reviewedAt?.toISOString() ?? null,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
    });

    const row = await this.loadRequestById(this.db, requestId);
    if (!row) throw new AppError('NOT_FOUND', 'Data-rights request not found.');
    return toDataRightsRequestDto(row);
  }

  private async loadRequestById(
    executor: DbExecutor,
    requestId: string,
  ): Promise<DataRightsRequestJoinRow | null> {
    const [row] = await executor
      .select({
        request: dataRightsRequests,
        requesterFullName: users.fullName,
        requesterEmail: users.email,
        leadCode: leads.leadCode,
      })
      .from(dataRightsRequests)
      .innerJoin(users, eq(dataRightsRequests.requesterUserId, users.id))
      .leftJoin(leads, eq(dataRightsRequests.leadId, leads.id))
      .where(eq(dataRightsRequests.id, requestId))
      .limit(1);
    return row ?? null;
  }
}
