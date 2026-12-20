import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, ilike, or, sql, type SQL } from 'drizzle-orm';
import {
  paiseToInrString,
  type AdminLedgerListQueryInput,
  type ManualLedgerEntryInput,
  type ManualLedgerEntryType,
  type PartnerLedgerListQueryInput,
  type LedgerBucket,
} from '@propnexa/shared';
import { AppError } from '../../common/errors/app-error';
import type { RequestAuditMeta } from '../../common/http-request-meta';
import type { AuthenticatedUser } from '../../common/types/authenticated-request';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import {
  bookings,
  commissionLedgerEntries,
  leads,
  partnerCommissionSummaryView,
  users,
} from '../../db/schema';
import { AuditService } from '../audit/audit.service';
import { toLedgerEntryDto } from '../bookings/booking-mappers';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ENTRY_TYPE_BUCKET: Record<ManualLedgerEntryType, LedgerBucket> = {
  RECEIVED_FROM_BUILDER: 'PARTNER_RECEIVABLE',
  TDS_DEDUCTION: 'TAX_DEDUCTION',
  GST_COMPONENT: 'PLATFORM_FEE',
  PAID_TO_PARTNER: 'SETTLEMENT_OUTFLOW',
  ADJUSTMENT: 'PARTNER_RECEIVABLE',
};

interface SummaryRow {
  partnerUserId: string;
  estimatedRawPaise: string;
  underVerificationPaise: string;
  approvedPaise: string;
  receivedFromBuilderPaise: string;
  adjustmentsReversalsPaise: string;
  taxDeductionsPaise: string;
  paidOutPaise: string;
  netOpenBalancePaise: string;
}

function emptySummary(partnerUserId: string): SummaryRow {
  return {
    partnerUserId,
    estimatedRawPaise: '0',
    underVerificationPaise: '0',
    approvedPaise: '0',
    receivedFromBuilderPaise: '0',
    adjustmentsReversalsPaise: '0',
    taxDeductionsPaise: '0',
    paidOutPaise: '0',
    netOpenBalancePaise: '0',
  };
}

function csvEscape(value: string | null | undefined): string {
  const text = value ?? '';
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

@Injectable()
export class LedgerService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async appendManualEntry(
    admin: AuthenticatedUser,
    input: ManualLedgerEntryInput,
    meta: RequestAuditMeta,
  ) {
    if (!UUID_REGEX.test(input.bookingId)) {
      throw new AppError('NOT_FOUND', 'Booking not found.');
    }

    const [booking] = await this.db
      .select()
      .from(bookings)
      .where(eq(bookings.id, input.bookingId))
      .limit(1);
    if (!booking) throw new AppError('NOT_FOUND', 'Booking not found.');

    let commissionRoute = booking.lockedCommissionRoute;
    if (!commissionRoute) {
      const [lead] = await this.db
        .select({ commissionRoute: leads.commissionRoute })
        .from(leads)
        .where(eq(leads.id, booking.leadId))
        .limit(1);
      if (!lead) throw new AppError('NOT_FOUND', 'Booking lead not found.');
      commissionRoute = lead.commissionRoute;
    }

    const bucket = ENTRY_TYPE_BUCKET[input.entryType];
    const amountPaise = BigInt(input.amountPaise);

    const created = await this.db.transaction(async (tx) => {
      const [entry] = await tx
        .insert(commissionLedgerEntries)
        .values({
          bookingId: booking.id,
          leadId: booking.leadId,
          partnerUserId: booking.partnerUserId,
          agencyId: booking.agencyId,
          commissionRoute,
          entryType: input.entryType,
          bucket,
          amountPaise,
          reason: input.reason,
          invoiceReference: input.invoiceReference ?? null,
          paymentUtrReference: input.paymentUtrReference ?? null,
          paymentEvidenceStorageKey: input.paymentEvidenceStorageKey ?? null,
          idempotencyKey: input.idempotencyKey,
          createdByUserId: admin.userId,
        })
        .returning();

      await this.audit.log(
        {
          actorUserId: admin.userId,
          actorRole: admin.role,
          action: 'LEDGER_ENTRY_APPENDED',
          entityType: 'commission_ledger_entry',
          entityId: entry.id,
          beforeJson: null,
          afterJson: {
            entryId: entry.id,
            entrySeq: entry.entrySeq.toString(),
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            entryType: entry.entryType,
            bucket: entry.bucket,
            amountPaise: entry.amountPaise.toString(),
            idempotencyKey: entry.idempotencyKey,
            invoiceReference: entry.invoiceReference,
            paymentUtrReference: entry.paymentUtrReference,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
        },
        tx,
      );

      return entry;
    });

    return toLedgerEntryDto(created, { bookingCode: booking.bookingCode });
  }

  private buildEntryConditions(params: {
    partnerUserId?: string;
    bookingId?: string;
    entryType?: string;
    bucket?: string;
    route?: 'DIRECT' | 'PLATFORM';
    search?: string;
  }): SQL[] {
    const conditions: SQL[] = [];
    if (params.partnerUserId) {
      conditions.push(eq(commissionLedgerEntries.partnerUserId, params.partnerUserId));
    }
    if (params.bookingId) {
      conditions.push(eq(commissionLedgerEntries.bookingId, params.bookingId));
    }
    if (params.entryType) {
      conditions.push(
        eq(
          commissionLedgerEntries.entryType,
          params.entryType as (typeof commissionLedgerEntries.$inferSelect)['entryType'],
        ),
      );
    }
    if (params.bucket) {
      conditions.push(
        eq(
          commissionLedgerEntries.bucket,
          params.bucket as (typeof commissionLedgerEntries.$inferSelect)['bucket'],
        ),
      );
    }
    if (params.route) {
      conditions.push(eq(commissionLedgerEntries.commissionRoute, params.route));
    }
    if (params.search) {
      const pattern = `%${params.search.replace(/[%_]/g, (character) => `\\${character}`)}%`;
      const clause = or(
        ilike(bookings.bookingCode, pattern),
        ilike(leads.leadCode, pattern),
        ilike(leads.buyerFullName, pattern),
        ilike(users.fullName, pattern),
        ilike(users.email, pattern),
        ilike(commissionLedgerEntries.reason, pattern),
        ilike(commissionLedgerEntries.invoiceReference, pattern),
        ilike(commissionLedgerEntries.paymentUtrReference, pattern),
        ilike(commissionLedgerEntries.idempotencyKey, pattern),
      );
      if (clause) conditions.push(clause);
    }
    return conditions;
  }

  private async queryEntries(params: {
    conditions: SQL[];
    page: number;
    limit: number;
  }) {
    const whereClause = params.conditions.length > 0 ? and(...params.conditions) : undefined;
    const rows = await this.db
      .select({
        entry: commissionLedgerEntries,
        bookingCode: bookings.bookingCode,
        partnerFullName: users.fullName,
        partnerEmail: users.email,
        leadCode: leads.leadCode,
      })
      .from(commissionLedgerEntries)
      .innerJoin(bookings, eq(commissionLedgerEntries.bookingId, bookings.id))
      .innerJoin(leads, eq(commissionLedgerEntries.leadId, leads.id))
      .innerJoin(users, eq(commissionLedgerEntries.partnerUserId, users.id))
      .where(whereClause)
      .orderBy(desc(commissionLedgerEntries.entrySeq))
      .limit(params.limit)
      .offset((params.page - 1) * params.limit);

    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(commissionLedgerEntries)
      .innerJoin(bookings, eq(commissionLedgerEntries.bookingId, bookings.id))
      .innerJoin(leads, eq(commissionLedgerEntries.leadId, leads.id))
      .innerJoin(users, eq(commissionLedgerEntries.partnerUserId, users.id))
      .where(whereClause);
    const total = Number(countRow?.total ?? 0);

    return {
      data: rows.map((row) =>
        toLedgerEntryDto(row.entry, {
          bookingCode: row.bookingCode,
          partnerFullName: row.partnerFullName,
          partnerEmail: row.partnerEmail,
          leadCode: row.leadCode,
        }),
      ),
      meta: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / params.limit),
      },
    };
  }

  async listAdminLedger(query: AdminLedgerListQueryInput) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    return this.queryEntries({
      conditions: this.buildEntryConditions({
        partnerUserId: query.partnerUserId,
        bookingId: query.bookingId,
        entryType: query.entryType,
        bucket: query.bucket,
        route: query.route,
        search: query.search,
      }),
      page,
      limit,
    });
  }

  async getPartnerSummary(partnerUserId: string): Promise<SummaryRow> {
    const [row] = await this.db
      .select()
      .from(partnerCommissionSummaryView)
      .where(eq(partnerCommissionSummaryView.partnerUserId, partnerUserId))
      .limit(1);
    if (!row) return emptySummary(partnerUserId);
    return {
      partnerUserId: row.partnerUserId,
      estimatedRawPaise: row.estimatedRawPaise,
      underVerificationPaise: row.underVerificationPaise,
      approvedPaise: row.approvedPaise,
      receivedFromBuilderPaise: row.receivedFromBuilderPaise,
      adjustmentsReversalsPaise: row.adjustmentsReversalsPaise,
      taxDeductionsPaise: row.taxDeductionsPaise,
      paidOutPaise: row.paidOutPaise,
      netOpenBalancePaise: row.netOpenBalancePaise,
    };
  }

  async listPartnerLedger(partnerUserId: string, query: PartnerLedgerListQueryInput) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const [summary, entries] = await Promise.all([
      this.getPartnerSummary(partnerUserId),
      this.queryEntries({
        conditions: this.buildEntryConditions({
          partnerUserId,
          bookingId: query.bookingId,
          entryType: query.entryType,
          bucket: query.bucket,
          search: query.search,
        }),
        page,
        limit,
      }),
    ]);
    return {
      summary,
      data: entries.data,
      meta: entries.meta,
    };
  }

  async exportPartnerLedgerCsv(partnerUserId: string): Promise<string> {
    const rows = await this.db
      .select({
        entry: commissionLedgerEntries,
        bookingCode: bookings.bookingCode,
      })
      .from(commissionLedgerEntries)
      .innerJoin(bookings, eq(commissionLedgerEntries.bookingId, bookings.id))
      .where(eq(commissionLedgerEntries.partnerUserId, partnerUserId))
      .orderBy(asc(commissionLedgerEntries.entrySeq));

    const header = [
      'Booking Code',
      'Entry Type',
      'Bucket',
      'Amount (INR)',
      'Amount (Paise)',
      'Reason',
      'Invoice Reference',
      'Payment UTR Reference',
      'Created At',
    ];
    const lines = [header.join(',')];
    for (const row of rows) {
      const entry = row.entry;
      lines.push(
        [
          row.bookingCode,
          entry.entryType,
          entry.bucket,
          paiseToInrString(entry.amountPaise),
          entry.amountPaise.toString(),
          entry.reason,
          entry.invoiceReference,
          entry.paymentUtrReference,
          entry.createdAt.toISOString(),
        ]
          .map(csvEscape)
          .join(','),
      );
    }
    return `${lines.join('\r\n')}\r\n`;
  }
}
