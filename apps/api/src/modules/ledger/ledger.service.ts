import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, ilike, lt, or, sql, type SQL } from 'drizzle-orm';
import {
  BRAND,
  buildSimplePdfReport,
  contentDispositionAttachment,
  csvRangeFilename,
  paiseToInrString,
  resolveExportDateRange,
  serializeCsv,
  type AdminLedgerListQueryInput,
  type CsvExportQueryInput,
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
  agencies,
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

  private async fetchPartnerLedgerExportRows(partnerUserId: string) {
    return this.db
      .select({
        entry: commissionLedgerEntries,
        bookingCode: bookings.bookingCode,
      })
      .from(commissionLedgerEntries)
      .innerJoin(bookings, eq(commissionLedgerEntries.bookingId, bookings.id))
      .where(eq(commissionLedgerEntries.partnerUserId, partnerUserId))
      .orderBy(asc(commissionLedgerEntries.entrySeq));
  }

  async exportPartnerLedgerCsv(
    partner: AuthenticatedUser,
    meta: RequestAuditMeta,
  ): Promise<{ csv: string; filename: string; rowCount: number }> {
    const rows = await this.fetchPartnerLedgerExportRows(partner.userId);

    const headers = [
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
    const csvRows = rows.map((row) => {
      const entry = row.entry;
      return [
        row.bookingCode,
        entry.entryType,
        entry.bucket,
        paiseToInrString(entry.amountPaise),
        entry.amountPaise.toString(),
        entry.reason,
        entry.invoiceReference,
        entry.paymentUtrReference,
        entry.createdAt.toISOString(),
      ] as const;
    });
    const csv = serializeCsv(headers, csvRows);
    const date = new Date().toISOString().slice(0, 10);
    const filename = `${BRAND.slug}-commission-statement-${date}.csv`;
    await this.audit.log({
      actorUserId: partner.userId,
      actorRole: partner.role,
      action: 'PARTNER_LEDGER_EXPORTED',
      entityType: 'commission_ledger_export',
      entityId: partner.userId,
      afterJson: {
        exportType: 'PARTNER_COMMISSION_STATEMENT',
        actorUserId: partner.userId,
        actorRole: partner.role,
        filter: { partnerUserId: partner.userId, from: null, to: null },
        rowCount: rows.length,
        requestId: meta.requestId,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });
    return { csv, filename, rowCount: rows.length };
  }

  private async fetchAdminLedgerGstRows(range: {
    fromTimestamp: Date;
    toExclusiveTimestamp: Date;
  }) {
    return this.db
      .select({
        partnerUserId: commissionLedgerEntries.partnerUserId,
        partnerFullName: users.fullName,
        partnerEmail: users.email,
        agencyId: commissionLedgerEntries.agencyId,
        agencyLegalName: agencies.legalName,
        agencyGstin: agencies.gstin,
        entryCount: sql<number>`count(*)::int`,
        receivedFromBuilderPaise: sql<string>`coalesce(sum(${commissionLedgerEntries.amountPaise}) filter (where ${commissionLedgerEntries.entryType} = 'RECEIVED_FROM_BUILDER'), 0)::text`,
        tdsDeductionPaise: sql<string>`coalesce(sum(${commissionLedgerEntries.amountPaise}) filter (where ${commissionLedgerEntries.entryType} = 'TDS_DEDUCTION'), 0)::text`,
        gstComponentPaise: sql<string>`coalesce(sum(${commissionLedgerEntries.amountPaise}) filter (where ${commissionLedgerEntries.entryType} = 'GST_COMPONENT'), 0)::text`,
        paidToPartnerPaise: sql<string>`coalesce(sum(${commissionLedgerEntries.amountPaise}) filter (where ${commissionLedgerEntries.entryType} = 'PAID_TO_PARTNER'), 0)::text`,
        netLedgerMovementPaise: sql<string>`coalesce(sum(${commissionLedgerEntries.amountPaise}), 0)::text`,
      })
      .from(commissionLedgerEntries)
      .innerJoin(users, eq(commissionLedgerEntries.partnerUserId, users.id))
      .leftJoin(agencies, eq(commissionLedgerEntries.agencyId, agencies.id))
      .where(
        and(
          gte(commissionLedgerEntries.createdAt, range.fromTimestamp),
          lt(commissionLedgerEntries.createdAt, range.toExclusiveTimestamp),
        ),
      )
      .groupBy(
        commissionLedgerEntries.partnerUserId,
        users.fullName,
        users.email,
        commissionLedgerEntries.agencyId,
        agencies.legalName,
        agencies.gstin,
      )
      .orderBy(asc(users.fullName), asc(commissionLedgerEntries.partnerUserId));
  }

  async exportAdminLedgerGstCsv(
    admin: AuthenticatedUser,
    query: CsvExportQueryInput,
    meta: RequestAuditMeta,
  ): Promise<{ csv: string; filename: string; rowCount: number }> {
    const range = resolveExportDateRange({ from: query.from, to: query.to });
    const rows = await this.fetchAdminLedgerGstRows(range);

    const headers = [
      'Partner User ID',
      'Partner Name',
      'Partner Email',
      'Agency ID',
      'Agency Legal Name',
      'Agency GSTIN',
      'Entry Count',
      'Received From Builder (INR)',
      'Received From Builder (Paise)',
      'TDS Deduction (INR)',
      'TDS Deduction (Paise)',
      'GST Component (INR)',
      'GST Component (Paise)',
      'Paid To Partner (INR)',
      'Paid To Partner (Paise)',
      'Net Ledger Movement (INR)',
      'Net Ledger Movement (Paise)',
    ];
    const formatAmount = (value: string): [string, string] => {
      const paise = BigInt(value);
      return [paiseToInrString(paise), paise.toString()];
    };
    const csvRows = rows.map((row) => {
      const received = formatAmount(row.receivedFromBuilderPaise);
      const tds = formatAmount(row.tdsDeductionPaise);
      const gst = formatAmount(row.gstComponentPaise);
      const paid = formatAmount(row.paidToPartnerPaise);
      const net = formatAmount(row.netLedgerMovementPaise);
      return [
        row.partnerUserId,
        row.partnerFullName,
        row.partnerEmail,
        row.agencyId,
        row.agencyLegalName,
        row.agencyGstin,
        row.entryCount,
        received[0],
        received[1],
        tds[0],
        tds[1],
        gst[0],
        gst[1],
        paid[0],
        paid[1],
        net[0],
        net[1],
      ] as const;
    });
    const csv = serializeCsv(headers, csvRows);
    const filename = csvRangeFilename(`${BRAND.slug}-ledger-gst-summary`, range.from, range.to);
    await this.audit.log({
      actorUserId: admin.userId,
      actorRole: admin.role,
      action: 'ADMIN_LEDGER_GST_EXPORTED',
      entityType: 'commission_ledger_export',
      entityId: `ledger-gst:${range.from}:${range.to}`,
      afterJson: {
        exportType: 'ADMIN_LEDGER_GST_SUMMARY',
        actorUserId: admin.userId,
        actorRole: admin.role,
        filter: { from: range.from, to: range.to },
        rowCount: rows.length,
        requestId: meta.requestId,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });
    return { csv, filename, rowCount: rows.length };
  }

  async exportPartnerLedgerPdf(
    partner: AuthenticatedUser,
    meta: RequestAuditMeta,
  ): Promise<{ pdf: Buffer; filename: string; rowCount: number }> {
    const rows = await this.fetchPartnerLedgerExportRows(partner.userId);
    const [summary] = await this.db
      .select()
      .from(partnerCommissionSummaryView)
      .where(eq(partnerCommissionSummaryView.partnerUserId, partner.userId))
      .limit(1);

    const generatedAt = new Date().toISOString();
    const date = generatedAt.slice(0, 10);
    const filename = `${BRAND.slug}-commission-statement-${date}.pdf`;

    const pdfBytes = buildSimplePdfReport({
      title: `${BRAND.name} Partner Commission Statement`,
      subtitle: 'Append-only ledger statement (all amounts in INR)',
      metadataLines: [
        `Partner User ID: ${partner.userId}`,
        `Generated At (UTC): ${generatedAt}`,
        `Total Entries: ${rows.length}`,
      ],
      columns: [
        { header: 'Booking Code', widthChars: 15 },
        { header: 'Entry Type', widthChars: 21 },
        { header: 'Bucket', widthChars: 19 },
        { header: 'Amount (INR)', widthChars: 18, align: 'right' },
        { header: 'Invoice / UTR', widthChars: 24 },
        { header: 'Date (UTC)', widthChars: 12 },
      ],
      rows: rows.map((row) => {
        const entry = row.entry;
        const ref = [entry.invoiceReference, entry.paymentUtrReference]
          .filter(Boolean)
          .join(' / ');
        return [
          row.bookingCode,
          entry.entryType,
          entry.bucket,
          `INR ${paiseToInrString(entry.amountPaise)}`,
          ref || '-',
          entry.createdAt.toISOString().slice(0, 10),
        ];
      }),
      footerLines: [
        `Estimated: INR ${paiseToInrString(BigInt(summary?.estimatedRawPaise ?? '0'))} | Approved: INR ${paiseToInrString(BigInt(summary?.approvedPaise ?? '0'))} | Paid Out: INR ${paiseToInrString(BigInt(summary?.paidOutPaise ?? '0'))}`,
        `Tax Deductions: INR ${paiseToInrString(BigInt(summary?.taxDeductionsPaise ?? '0'))} | Adjustments/Reversals: INR ${paiseToInrString(BigInt(summary?.adjustmentsReversalsPaise ?? '0'))} | Net Open Balance: INR ${paiseToInrString(BigInt(summary?.netOpenBalancePaise ?? '0'))}`,
      ],
    });

    await this.audit.log({
      actorUserId: partner.userId,
      actorRole: partner.role,
      action: 'PARTNER_LEDGER_PDF_EXPORTED',
      entityType: 'commission_ledger_export',
      entityId: partner.userId,
      afterJson: {
        exportType: 'PARTNER_COMMISSION_STATEMENT_PDF',
        actorUserId: partner.userId,
        actorRole: partner.role,
        rowCount: rows.length,
        requestId: meta.requestId,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });

    return { pdf: Buffer.from(pdfBytes), filename, rowCount: rows.length };
  }

  async exportAdminLedgerGstPdf(
    admin: AuthenticatedUser,
    query: CsvExportQueryInput,
    meta: RequestAuditMeta,
  ): Promise<{ pdf: Buffer; filename: string; rowCount: number }> {
    const range = resolveExportDateRange({ from: query.from, to: query.to });
    const rows = await this.fetchAdminLedgerGstRows(range);
    const generatedAt = new Date().toISOString();
    const filename = `${BRAND.slug}-ledger-gst-summary-${range.from}-to-${range.to}.pdf`;

    const pdfBytes = buildSimplePdfReport({
      title: `${BRAND.name} Admin Ledger & GST/TDS Summary`,
      subtitle: `Period: ${range.from} to ${range.to} (UTC)`,
      metadataLines: [
        `Exported By: ${admin.userId} (${admin.role})`,
        `Generated At (UTC): ${generatedAt}`,
        `Partners Included: ${rows.length}`,
      ],
      columns: [
        { header: 'Partner Name', widthChars: 22 },
        { header: 'Entries', widthChars: 8, align: 'right' },
        { header: 'Received (INR)', widthChars: 17, align: 'right' },
        { header: 'TDS (INR)', widthChars: 16, align: 'right' },
        { header: 'GST (INR)', widthChars: 16, align: 'right' },
        { header: 'Paid (INR)', widthChars: 17, align: 'right' },
        { header: 'Net (INR)', widthChars: 17, align: 'right' },
      ],
      rows: rows.map((row) => [
        row.partnerFullName,
        String(row.entryCount),
        `INR ${paiseToInrString(BigInt(row.receivedFromBuilderPaise))}`,
        `INR ${paiseToInrString(BigInt(row.tdsDeductionPaise))}`,
        `INR ${paiseToInrString(BigInt(row.gstComponentPaise))}`,
        `INR ${paiseToInrString(BigInt(row.paidToPartnerPaise))}`,
        `INR ${paiseToInrString(BigInt(row.netLedgerMovementPaise))}`,
      ]),
    });

    await this.audit.log({
      actorUserId: admin.userId,
      actorRole: admin.role,
      action: 'ADMIN_LEDGER_GST_PDF_EXPORTED',
      entityType: 'commission_ledger_export',
      entityId: `ledger-gst:${range.from}:${range.to}`,
      afterJson: {
        exportType: 'ADMIN_LEDGER_GST_SUMMARY_PDF',
        actorUserId: admin.userId,
        actorRole: admin.role,
        filter: { from: range.from, to: range.to },
        rowCount: rows.length,
        requestId: meta.requestId,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });

    return { pdf: Buffer.from(pdfBytes), filename, rowCount: rows.length };
  }
}
