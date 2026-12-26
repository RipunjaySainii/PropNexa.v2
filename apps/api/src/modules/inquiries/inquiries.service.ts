import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import type {
  CreateInquiryInput,
  GrievanceCategory,
  InquiryStatus,
  InquiryType,
  UpdateInquiryInput,
} from '@propnexa/shared';
import { AppError } from '../../common/errors/app-error';
import { PostgresThrottlerStorage } from '../../common/throttling/postgres-throttler.storage';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import { partnershipInquiries, users } from '../../db/schema';
import type { RequestAuditMeta } from '../../common/http-request-meta';
import type { AuthenticatedUser } from '../../common/types/authenticated-request';
import { AuditService } from '../audit/audit.service';

const WINDOW_MS = 10 * 60 * 1000;
const MAX_BY_IP = 20;
const MAX_BY_PHONE = 5;
const GRIEVANCE_SLA_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class InquiriesService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly rateLimitStorage: PostgresThrottlerStorage,
  ) {}

  private async assertRateLimit(scope: string, key: string, max: number): Promise<void> {
    const record = await this.rateLimitStorage.increment(key, WINDOW_MS, max, 0, scope);
    if (record.totalHits > max) {
      throw new AppError('RATE_LIMITED', 'Too many inquiry submissions. Please try again later.');
    }
  }

  async createPublicInquiry(
    input: CreateInquiryInput,
    meta: RequestAuditMeta & { ipAddress: string | null },
  ) {
    await this.assertRateLimit('inquiry_ip', meta.ipAddress ?? 'unknown', MAX_BY_IP);
    await this.assertRateLimit('inquiry_phone', input.phone, MAX_BY_PHONE);

    const grievanceCategory: GrievanceCategory | null = input.grievanceCategory ?? null;
    const grievanceSlaDueAt =
      grievanceCategory !== null
        ? new Date(Date.now() + GRIEVANCE_SLA_DAYS * DAY_MS)
        : null;

    const [created] = await this.db
      .insert(partnershipInquiries)
      .values({
        inquiryType: input.inquiryType,
        fullName: input.fullName,
        companyName: input.companyName?.trim() || null,
        phoneE164: input.phone,
        email: input.email?.trim() || null,
        cityName: input.cityName?.trim() || null,
        message: input.message?.trim() || null,
        status: 'NEW',
        grievanceCategory,
        grievanceTicketCode:
          grievanceCategory !== null
            ? sql`'PNX-G-' || TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-' || LPAD(nextval('seq_grievance_code')::TEXT, 6, '0')`
            : null,
        grievanceSlaDueAt,
      })
      .returning();

    await this.audit.log({
      actorUserId: null,
      actorRole: null,
      action: 'PUBLIC_INQUIRY_CREATED',
      entityType: 'partnership_inquiry',
      entityId: created.id,
      afterJson: {
        inquiryType: created.inquiryType,
        status: created.status,
        grievanceCategory: created.grievanceCategory,
        grievanceTicketCode: created.grievanceTicketCode,
        grievanceSlaDueAt: created.grievanceSlaDueAt?.toISOString() ?? null,
        grievanceSlaDays: created.grievanceCategory ? GRIEVANCE_SLA_DAYS : null,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });

    return {
      id: created.id,
      inquiryType: created.inquiryType,
      status: created.status,
      createdAt: created.createdAt.toISOString(),
      grievanceCategory: created.grievanceCategory,
      grievanceTicketCode: created.grievanceTicketCode,
      grievanceSlaDueAt: created.grievanceSlaDueAt?.toISOString() ?? null,
    };
  }

  async listInquiries(query: {
    status?: InquiryStatus;
    inquiryType?: InquiryType;
    grievanceCategory?: GrievanceCategory;
    page?: number;
    limit?: number;
  }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const conditions: SQL[] = [];
    if (query.status) conditions.push(eq(partnershipInquiries.status, query.status));
    if (query.inquiryType) {
      conditions.push(eq(partnershipInquiries.inquiryType, query.inquiryType));
    }
    if (query.grievanceCategory) {
      conditions.push(eq(partnershipInquiries.grievanceCategory, query.grievanceCategory));
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await this.db
      .select({
        id: partnershipInquiries.id,
        inquiryType: partnershipInquiries.inquiryType,
        fullName: partnershipInquiries.fullName,
        companyName: partnershipInquiries.companyName,
        phoneE164: partnershipInquiries.phoneE164,
        email: partnershipInquiries.email,
        cityName: partnershipInquiries.cityName,
        message: partnershipInquiries.message,
        status: partnershipInquiries.status,
        assignedToUserId: partnershipInquiries.assignedToUserId,
        grievanceCategory: partnershipInquiries.grievanceCategory,
        grievanceTicketCode: partnershipInquiries.grievanceTicketCode,
        grievanceSlaDueAt: partnershipInquiries.grievanceSlaDueAt,
        constructorAssignedName: users.fullName,
        createdAt: partnershipInquiries.createdAt,
        updatedAt: partnershipInquiries.updatedAt,
      })
      .from(partnershipInquiries)
      .leftJoin(users, eq(partnershipInquiries.assignedToUserId, users.id))
      .where(where)
      .orderBy(desc(partnershipInquiries.createdAt))
      .limit(limit)
      .offset((page - 1) * limit);

    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(partnershipInquiries)
      .where(where);
    const total = Number(countRow?.total ?? 0);

    return {
      data: rows.map((row) => ({
        id: row.id,
        inquiryType: row.inquiryType,
        fullName: row.fullName,
        companyName: row.companyName,
        phoneE164: row.phoneE164,
        email: row.email,
        cityName: row.cityName,
        message: row.message,
        status: row.status,
        assignedToUserId: row.assignedToUserId,
        assignedToName: row.constructorAssignedName,
        grievanceCategory: row.grievanceCategory,
        grievanceTicketCode: row.grievanceTicketCode,
        grievanceSlaDueAt: row.grievanceSlaDueAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async updateInquiry(
    admin: AuthenticatedUser,
    inquiryId: string,
    input: UpdateInquiryInput,
    meta: RequestAuditMeta,
  ) {
    const [existing] = await this.db
      .select()
      .from(partnershipInquiries)
      .where(eq(partnershipInquiries.id, inquiryId))
      .limit(1);
    if (!existing) throw new AppError('NOT_FOUND', 'Inquiry not found.');

    if (input.assignedToUserId) {
      const [assignee] = await this.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, input.assignedToUserId))
        .limit(1);
      if (!assignee) {
        throw new AppError('VALIDATION_ERROR', 'Assigned user was not found.');
      }
    }

    const patch: Partial<typeof partnershipInquiries.$inferInsert> = {};
    if (input.status !== undefined) patch.status = input.status;
    if (input.assignedToUserId !== undefined) {
      patch.assignedToUserId = input.assignedToUserId;
    }
    if (Object.keys(patch).length === 0) {
      return { id: existing.id, status: existing.status, assignedToUserId: existing.assignedToUserId };
    }

    const [updated] = await this.db
      .update(partnershipInquiries)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(partnershipInquiries.id, inquiryId))
      .returning();

    await this.audit.log({
      actorUserId: admin.userId,
      actorRole: admin.role,
      action: 'PUBLIC_INQUIRY_UPDATED',
      entityType: 'partnership_inquiry',
      entityId: inquiryId,
      beforeJson: {
        status: existing.status,
        assignedToUserId: existing.assignedToUserId,
      },
      afterJson: {
        status: updated.status,
        assignedToUserId: updated.assignedToUserId,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });

    return {
      id: updated.id,
      inquiryType: updated.inquiryType,
      status: updated.status,
      assignedToUserId: updated.assignedToUserId,
      grievanceCategory: updated.grievanceCategory,
      grievanceTicketCode: updated.grievanceTicketCode,
      grievanceSlaDueAt: updated.grievanceSlaDueAt?.toISOString() ?? null,
      updatedAt: updated.updatedAt.toISOString(),
    };
  }
}
