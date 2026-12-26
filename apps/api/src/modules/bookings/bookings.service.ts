import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lt,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import {
  BRAND,
  csvRangeFilename,
  paiseToInrString,
  resolveExportDateRange,
  resolvePartnerTier,
  serializeCsv,
  type AdminBookingListQueryInput,
  type BookingListQueryInput,
  type CancelBookingInput,
  type ConfirmPayableInput,
  type CreateBookingInput,
  type CsvExportQueryInput,
} from '@propnexa/shared';
import { AppError } from '../../common/errors/app-error';
import type { RequestAuditMeta } from '../../common/http-request-meta';
import type { AuthenticatedUser } from '../../common/types/authenticated-request';
import { DRIZZLE_DB, type Database, type DbExecutor } from '../../db/db.module';
import {
  agencies,
  bookings,
  builderMembers,
  builders,
  commissionLedgerEntries,
  leadCommercialTerms,
  leadStatusHistory,
  leads,
  partnerProfiles,
  projects,
  users,
} from '../../db/schema';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  computeCommissionBreakdown,
  resolveAppliedRetentionBps,
  resolveProvisionalRetentionBps,
} from './commission-math';
import {
  toBookingDto,
  toLedgerEntryDto,
  type BookingDto,
  type BookingExtras,
  type BookingRow,
  type LedgerEntryDto,
} from './booking-mappers';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 24 * 60 * 60 * 1000;
const ROLLING_WINDOW_DAYS = 90;

interface BookingJoinedRow {
  booking: BookingRow;
  leadCode: string;
  buyerFullName: string;
  projectTitle: string;
  projectSlug: string;
  builderBrandName: string;
  partnerFullName: string;
  partnerEmail: string | null;
}

@Injectable()
export class BookingsService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private async requireBuilderIds(executor: DbExecutor, userId: string): Promise<string[]> {
    const rows = await executor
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

  private bookingExtras(row: BookingJoinedRow): BookingExtras {
    return {
      leadCode: row.leadCode,
      buyerFullName: row.buyerFullName,
      projectTitle: row.projectTitle,
      projectSlug: row.projectSlug,
      builderBrandName: row.builderBrandName,
      partnerFullName: row.partnerFullName,
      partnerEmail: row.partnerEmail,
    };
  }

  private async loadJoinedBooking(bookingId: string): Promise<BookingJoinedRow | null> {
    const [row] = await this.db
      .select({
        booking: bookings,
        leadCode: leads.leadCode,
        buyerFullName: leads.buyerFullName,
        projectTitle: projects.title,
        projectSlug: projects.slug,
        builderBrandName: builders.brandName,
        partnerFullName: users.fullName,
        partnerEmail: users.email,
      })
      .from(bookings)
      .innerJoin(leads, eq(bookings.leadId, leads.id))
      .innerJoin(projects, eq(bookings.projectId, projects.id))
      .innerJoin(builders, eq(bookings.builderId, builders.id))
      .innerJoin(users, eq(bookings.partnerUserId, users.id))
      .where(eq(bookings.id, bookingId))
      .limit(1);
    return row ?? null;
  }

  private async loadBookingWithLedger(bookingId: string): Promise<{
    booking: BookingDto;
    ledgerEntries: LedgerEntryDto[];
  }> {
    const joined = await this.loadJoinedBooking(bookingId);
    if (!joined) throw new AppError('NOT_FOUND', 'Booking not found.');
    const entries = await this.db
      .select()
      .from(commissionLedgerEntries)
      .where(eq(commissionLedgerEntries.bookingId, bookingId))
      .orderBy(asc(commissionLedgerEntries.entrySeq));
    return {
      booking: toBookingDto(joined.booking, this.bookingExtras(joined)),
      ledgerEntries: entries.map((entry) =>
        toLedgerEntryDto(entry, {
          bookingCode: joined.booking.bookingCode,
          partnerFullName: joined.partnerFullName,
          partnerEmail: joined.partnerEmail,
          leadCode: joined.leadCode,
        }),
      ),
    };
  }

  private buildBookingConditions(params: {
    status?: 'SUBMITTED' | 'VERIFIED' | 'CANCELLED';
    builderId?: string;
    builderIds?: string[];
    partnerUserId?: string;
    search?: string;
  }): SQL[] {
    const conditions: SQL[] = [];
    if (params.status) conditions.push(eq(bookings.status, params.status));
    if (params.builderId) conditions.push(eq(bookings.builderId, params.builderId));
    if (params.builderIds) conditions.push(inArray(bookings.builderId, params.builderIds));
    if (params.partnerUserId) conditions.push(eq(bookings.partnerUserId, params.partnerUserId));
    if (params.search) {
      const pattern = `%${params.search.replace(/[%_]/g, (character) => `\\${character}`)}%`;
      const searchClause = or(
        ilike(bookings.bookingCode, pattern),
        ilike(bookings.unitIdentifier, pattern),
        ilike(leads.leadCode, pattern),
        ilike(leads.buyerFullName, pattern),
        ilike(projects.title, pattern),
        ilike(builders.brandName, pattern),
        ilike(users.fullName, pattern),
        ilike(users.email, pattern),
      );
      if (searchClause) conditions.push(searchClause);
    }
    return conditions;
  }

  private async queryBookings(params: {
    conditions: SQL[];
    page: number;
    limit: number;
  }) {
    const whereClause = params.conditions.length > 0 ? and(...params.conditions) : undefined;
    const rows = await this.db
      .select({
        booking: bookings,
        leadCode: leads.leadCode,
        buyerFullName: leads.buyerFullName,
        projectTitle: projects.title,
        projectSlug: projects.slug,
        builderBrandName: builders.brandName,
        partnerFullName: users.fullName,
        partnerEmail: users.email,
      })
      .from(bookings)
      .innerJoin(leads, eq(bookings.leadId, leads.id))
      .innerJoin(projects, eq(bookings.projectId, projects.id))
      .innerJoin(builders, eq(bookings.builderId, builders.id))
      .innerJoin(users, eq(bookings.partnerUserId, users.id))
      .where(whereClause)
      .orderBy(desc(bookings.createdAt))
      .limit(params.limit)
      .offset((params.page - 1) * params.limit);

    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(bookings)
      .innerJoin(leads, eq(bookings.leadId, leads.id))
      .innerJoin(projects, eq(bookings.projectId, projects.id))
      .innerJoin(builders, eq(bookings.builderId, builders.id))
      .innerJoin(users, eq(bookings.partnerUserId, users.id))
      .where(whereClause);

    const total = Number(countRow?.total ?? 0);
    return {
      data: rows.map((row) => toBookingDto(row.booking, this.bookingExtras(row))),
      meta: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / params.limit),
      },
    };
  }

  async createBooking(
    user: AuthenticatedUser,
    input: CreateBookingInput,
    meta: RequestAuditMeta,
  ) {
    if (!UUID_REGEX.test(input.leadId)) {
      throw new AppError('NOT_FOUND', 'Lead not found.');
    }
    const saleValuePaise = BigInt(input.saleValuePaise);
    const bookingAmountPaise = input.bookingAmountPaise
      ? BigInt(input.bookingAmountPaise)
      : null;
    const now = new Date();

    const outcome = await this.db.transaction(async (tx) => {
      const builderIds = await this.requireBuilderIds(tx, user.userId);
      const [lead] = await tx
        .select()
        .from(leads)
        .where(eq(leads.id, input.leadId))
        .limit(1)
        .for('update');
      if (!lead) throw new AppError('NOT_FOUND', 'Lead not found.');
      if (!builderIds.includes(lead.builderId)) {
        throw new AppError('CROSS_TENANT_FORBIDDEN', 'This lead belongs to another builder.');
      }
      if (!['ACCEPTED', 'SITE_VISIT', 'NEGOTIATION'].includes(lead.status)) {
        throw new AppError(
          'INVALID_STATE_TRANSITION',
          `Lead in status ${lead.status} cannot be converted into a booking.`,
          { currentStatus: lead.status, allowedStatuses: ['ACCEPTED', 'SITE_VISIT', 'NEGOTIATION'] },
        );
      }

      const [existingBooking] = await tx
        .select({ id: bookings.id })
        .from(bookings)
        .where(eq(bookings.leadId, lead.id))
        .limit(1);
      if (existingBooking) {
        throw new AppError(
          'INVALID_STATE_TRANSITION',
          'A booking already exists for this lead.',
          { bookingId: existingBooking.id },
        );
      }

      const [terms] = await tx
        .select()
        .from(leadCommercialTerms)
        .where(eq(leadCommercialTerms.leadId, lead.id))
        .limit(1);
      if (!terms) {
        throw new AppError('NOT_FOUND', 'Lead commercial snapshot not found.');
      }

      const [booking] = await tx
        .insert(bookings)
        .values({
          leadId: lead.id,
          projectId: lead.projectId,
          builderId: lead.builderId,
          partnerUserId: lead.partnerUserId,
          agencyId: lead.agencyId,
          unitIdentifier: input.unitIdentifier,
          saleValuePaise,
          bookingAmountPaise,
          bookingDate: input.bookingDate,
          evidenceStorageKey: input.evidenceStorageKey ?? null,
          status: 'SUBMITTED',
        })
        .returning();

      await tx
        .update(leads)
        .set({ status: 'BOOKED', closedAt: null })
        .where(eq(leads.id, lead.id));

      await tx.insert(leadStatusHistory).values({
        leadId: lead.id,
        fromStatus: lead.status,
        toStatus: 'BOOKED',
        actorUserId: user.userId,
        actorRole: user.role,
        reason: null,
        metadata: {
          leadCode: lead.leadCode,
          bookingId: booking.id,
          bookingCode: booking.bookingCode,
        },
      });

      const provisionalRetentionBps = resolveProvisionalRetentionBps({
        route: terms.commissionRoute,
        tierDiscountsAllowed: terms.tierDiscountsAllowed,
        basePlatformRetentionBps: terms.basePlatformRetentionBps,
      });
      const provisional = computeCommissionBreakdown({
        saleValuePaise,
        builderCommissionBps: terms.builderCommissionBps,
        route: terms.commissionRoute,
        appliedRetentionBps: provisionalRetentionBps,
      });

      const ledgerIds: string[] = [];
      if (provisional.partnerGrossSharePaise > 0n) {
        const [estimated] = await tx
          .insert(commissionLedgerEntries)
          .values({
            bookingId: booking.id,
            leadId: lead.id,
            partnerUserId: lead.partnerUserId,
            agencyId: lead.agencyId,
            commissionRoute: terms.commissionRoute,
            entryType: 'ESTIMATED',
            bucket: 'PARTNER_RECEIVABLE',
            amountPaise: provisional.partnerGrossSharePaise,
            reason: `Provisional partner share at conservative ${provisionalRetentionBps} bps retention ceiling pending admin verification.`,
            idempotencyKey: `booking:${booking.id}:estimated`,
            createdByUserId: user.userId,
          })
          .returning({ id: commissionLedgerEntries.id });
        ledgerIds.push(estimated.id);
      }

      await this.audit.log(
        {
          actorUserId: user.userId,
          actorRole: user.role,
          action: 'BOOKING_SUBMITTED',
          entityType: 'booking',
          entityId: booking.id,
          beforeJson: { leadStatus: lead.status },
          afterJson: {
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            leadId: lead.id,
            status: booking.status,
            saleValuePaise: saleValuePaise.toString(),
            provisionalRetentionBps,
            provisionalGrossCommissionPaise: provisional.grossCommissionPaise.toString(),
            provisionalPartnerSharePaise: provisional.partnerGrossSharePaise.toString(),
            provisionalPlatformSharePaise: provisional.platformSharePaise.toString(),
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
        },
        tx,
      );

      const notificationIds = await this.notifications.enqueue(tx, [
        {
          userId: lead.partnerUserId,
          templateKey: 'BOOKING_SUBMITTED',
          title: `Booking ${booking.bookingCode} submitted`,
          body: `Builder recorded booking ${booking.bookingCode} for lead ${lead.leadCode}. It is pending ${BRAND.name} operations verification.`,
          payload: {
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            leadId: lead.id,
            status: 'SUBMITTED',
          },
        },
      ]);

      return { bookingId: booking.id, notificationIds, ledgerIds };
    });

    await this.notifications.dispatch(outcome.notificationIds);
    const loaded = await this.loadBookingWithLedger(outcome.bookingId);
    return { ...loaded.booking, ledgerEntries: loaded.ledgerEntries };
  }

  async confirmPayable(
    user: AuthenticatedUser,
    bookingId: string,
    input: ConfirmPayableInput,
    meta: RequestAuditMeta,
  ) {
    if (!UUID_REGEX.test(bookingId)) throw new AppError('NOT_FOUND', 'Booking not found.');
    const outcome = await this.db.transaction(async (tx) => {
      const builderIds = await this.requireBuilderIds(tx, user.userId);
      const [booking] = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.id, bookingId))
        .limit(1)
        .for('update');
      if (!booking) throw new AppError('NOT_FOUND', 'Booking not found.');
      if (!builderIds.includes(booking.builderId)) {
        throw new AppError('CROSS_TENANT_FORBIDDEN', 'This booking belongs to another builder.');
      }

      await this.audit.log(
        {
          actorUserId: user.userId,
          actorRole: user.role,
          action: 'BUILDER_PAYABLE_CONFIRMED',
          entityType: 'booking',
          entityId: booking.id,
          beforeJson: { status: booking.status },
          afterJson: {
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            paymentUtrReference: input.paymentUtrReference ?? null,
            invoiceReference: input.invoiceReference ?? null,
            evidenceStorageKey: input.evidenceStorageKey ?? null,
            note: input.note ?? null,
            ledgerImpact: 'NONE_AUDIT_ONLY',
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
        },
        tx,
      );

      const notificationIds = await this.notifications.enqueue(tx, [
        {
          userId: booking.partnerUserId,
          templateKey: 'BUILDER_PAYABLE_CONFIRMED',
          title: `Builder confirmed payable for ${booking.bookingCode}`,
          body: `Builder recorded a payout confirmation for booking ${booking.bookingCode}${input.paymentUtrReference ? ` (UTR ${input.paymentUtrReference})` : ''}.`,
          payload: {
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            paymentUtrReference: input.paymentUtrReference ?? null,
            invoiceReference: input.invoiceReference ?? null,
          },
        },
      ]);
      return { booking, notificationIds };
    });
    await this.notifications.dispatch(outcome.notificationIds);
    return {
      ok: true,
      bookingId: outcome.booking.id,
      bookingCode: outcome.booking.bookingCode,
      status: outcome.booking.status,
    };
  }

  async listBuilderBookings(userId: string, query: BookingListQueryInput) {
    const builderIds = await this.requireBuilderIds(this.db, userId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    return this.queryBookings({
      conditions: this.buildBookingConditions({
        builderIds,
        status: query.status,
        search: query.search,
      }),
      page,
      limit,
    });
  }

  async listPartnerBookings(userId: string, query: BookingListQueryInput) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    return this.queryBookings({
      conditions: this.buildBookingConditions({
        partnerUserId: userId,
        status: query.status,
        search: query.search,
      }),
      page,
      limit,
    });
  }

  async listAdminBookings(query: AdminBookingListQueryInput) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    return this.queryBookings({
      conditions: this.buildBookingConditions({
        builderId: query.builderId,
        partnerUserId: query.partnerUserId,
        status: query.status,
        search: query.search,
      }),
      page,
      limit,
    });
  }

  async exportAdminBookingTransactionsCsv(
    admin: AuthenticatedUser,
    query: CsvExportQueryInput,
    meta: RequestAuditMeta,
  ): Promise<{ csv: string; filename: string; rowCount: number }> {
    const range = resolveExportDateRange({ from: query.from, to: query.to });
    const rows = await this.db
      .select({
        id: bookings.id,
        bookingCode: bookings.bookingCode,
        leadCode: leads.leadCode,
        bookingDate: bookings.bookingDate,
        status: bookings.status,
        unitIdentifier: bookings.unitIdentifier,
        projectTitle: projects.title,
        builderBrandName: builders.brandName,
        builderLegalName: builders.legalName,
        partnerUserId: bookings.partnerUserId,
        partnerFullName: users.fullName,
        partnerEmail: users.email,
        agencyId: bookings.agencyId,
        agencyLegalName: agencies.legalName,
        agencyGstin: agencies.gstin,
        lockedCommissionRoute: bookings.lockedCommissionRoute,
        lockedPartnerTier: bookings.lockedPartnerTier,
        lockedBuilderCommissionBps: bookings.lockedBuilderCommissionBps,
        lockedPlatformRetentionBps: bookings.lockedPlatformRetentionBps,
        saleValuePaise: bookings.saleValuePaise,
        bookingAmountPaise: bookings.bookingAmountPaise,
        lockedGrossCommissionPaise: bookings.lockedGrossCommissionPaise,
        lockedPlatformSharePaise: bookings.lockedPlatformSharePaise,
        lockedPartnerGrossSharePaise: bookings.lockedPartnerGrossSharePaise,
        createdAt: bookings.createdAt,
        verifiedAt: bookings.verifiedAt,
        cancelledAt: bookings.cancelledAt,
        cancellationReason: bookings.cancellationReason,
      })
      .from(bookings)
      .innerJoin(leads, eq(bookings.leadId, leads.id))
      .innerJoin(projects, eq(bookings.projectId, projects.id))
      .innerJoin(builders, eq(bookings.builderId, builders.id))
      .innerJoin(users, eq(bookings.partnerUserId, users.id))
      .leftJoin(agencies, eq(bookings.agencyId, agencies.id))
      .where(
        and(
          gte(bookings.createdAt, range.fromTimestamp),
          lt(bookings.createdAt, range.toExclusiveTimestamp),
        ),
      )
      .orderBy(asc(bookings.createdAt), asc(bookings.bookingCode));

    const inr = (value: bigint | null): string =>
      value === null ? '' : paiseToInrString(value);
    const paise = (value: bigint | null): string =>
      value === null ? '' : value.toString();

    const headers = [
      'Booking ID',
      'Booking Code',
      'Lead Code',
      'Booking Date',
      'Booking Status',
      'Unit Identifier',
      'Project Title',
      'Builder Brand Name',
      'Builder Legal Name',
      'Partner User ID',
      'Partner Name',
      'Partner Email',
      'Agency ID',
      'Agency Legal Name',
      'Agency GSTIN',
      'Commission Route',
      'Locked Partner Tier',
      'Locked Builder Commission (bps)',
      'Locked Platform Retention (bps)',
      'Sale Value (INR)',
      'Sale Value (Paise)',
      'Booking Amount (INR)',
      'Booking Amount (Paise)',
      'Gross Commission (INR)',
      'Gross Commission (Paise)',
      'Platform Share (INR)',
      'Platform Share (Paise)',
      'Partner Gross Share (INR)',
      'Partner Gross Share (Paise)',
      'Created At',
      'Verified At',
      'Cancelled At',
      'Cancellation Reason',
    ];
    const csvRows = rows.map((row) => [
      row.id,
      row.bookingCode,
      row.leadCode,
      row.bookingDate,
      row.status,
      row.unitIdentifier,
      row.projectTitle,
      row.builderBrandName,
      row.builderLegalName,
      row.partnerUserId,
      row.partnerFullName,
      row.partnerEmail,
      row.agencyId,
      row.agencyLegalName,
      row.agencyGstin,
      row.lockedCommissionRoute,
      row.lockedPartnerTier,
      row.lockedBuilderCommissionBps,
      row.lockedPlatformRetentionBps,
      inr(row.saleValuePaise),
      row.saleValuePaise.toString(),
      inr(row.bookingAmountPaise),
      paise(row.bookingAmountPaise),
      inr(row.lockedGrossCommissionPaise),
      paise(row.lockedGrossCommissionPaise),
      inr(row.lockedPlatformSharePaise),
      paise(row.lockedPlatformSharePaise),
      inr(row.lockedPartnerGrossSharePaise),
      paise(row.lockedPartnerGrossSharePaise),
      row.createdAt.toISOString(),
      row.verifiedAt?.toISOString() ?? '',
      row.cancelledAt?.toISOString() ?? '',
      row.cancellationReason,
    ]);
    const csv = serializeCsv(headers, csvRows);
    const filename = csvRangeFilename(
      `${BRAND.slug}-agency-booking-transactions`,
      range.from,
      range.to,
    );
    await this.audit.log({
      actorUserId: admin.userId,
      actorRole: admin.role,
      action: 'ADMIN_BOOKING_TRANSACTIONS_EXPORTED',
      entityType: 'booking_export',
      entityId: `agency-bookings:${range.from}:${range.to}`,
      afterJson: {
        exportType: 'ADMIN_AGENCY_PARTNER_BOOKING_TRANSACTIONS',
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

  async verifyBooking(
    admin: AuthenticatedUser,
    bookingId: string,
    meta: RequestAuditMeta,
  ) {
    if (!UUID_REGEX.test(bookingId)) throw new AppError('NOT_FOUND', 'Booking not found.');
    const now = new Date();
    const cutoff = new Date(now.getTime() - ROLLING_WINDOW_DAYS * DAY_MS);

    const outcome = await this.db.transaction(async (tx) => {
      const [booking] = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.id, bookingId))
        .limit(1)
        .for('update');
      if (!booking) throw new AppError('NOT_FOUND', 'Booking not found.');
      if (booking.status !== 'SUBMITTED') {
        throw new AppError(
          'INVALID_STATE_TRANSITION',
          `Booking cannot be verified from status ${booking.status}.`,
          { currentStatus: booking.status, targetStatus: 'VERIFIED' },
        );
      }

      // Serialize verifications per partner so concurrent approvals observe a
      // consistent rolling 90-day count before locking the tier snapshot.
      await tx
        .select({ userId: partnerProfiles.userId })
        .from(partnerProfiles)
        .where(eq(partnerProfiles.userId, booking.partnerUserId))
        .limit(1)
        .for('update');

      const [terms] = await tx
        .select()
        .from(leadCommercialTerms)
        .where(eq(leadCommercialTerms.leadId, booking.leadId))
        .limit(1);
      if (!terms) {
        throw new AppError('NOT_FOUND', 'Lead commercial snapshot not found.');
      }

      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(bookings)
        .where(
          and(
            eq(bookings.partnerUserId, booking.partnerUserId),
            eq(bookings.status, 'VERIFIED'),
            gte(bookings.verifiedAt, cutoff),
            ne(bookings.id, booking.id),
          ),
        );
      const priorVerifiedCount = Number(countRow?.count ?? 0);
      const tier = resolvePartnerTier(priorVerifiedCount);
      const appliedRetentionBps = resolveAppliedRetentionBps({
        route: terms.commissionRoute,
        tier,
        tierDiscountsAllowed: terms.tierDiscountsAllowed,
        basePlatformRetentionBps: terms.basePlatformRetentionBps,
      });
      const breakdown = computeCommissionBreakdown({
        saleValuePaise: booking.saleValuePaise,
        builderCommissionBps: terms.builderCommissionBps,
        route: terms.commissionRoute,
        appliedRetentionBps,
      });

      const [updated] = await tx
        .update(bookings)
        .set({
          status: 'VERIFIED',
          verifiedByUserId: admin.userId,
          verifiedAt: now,
          lockedCommissionRoute: terms.commissionRoute,
          lockedBuilderCommissionBps: terms.builderCommissionBps,
          lockedPartnerTier: tier,
          lockedRollingBookingsCount: priorVerifiedCount,
          lockedPlatformRetentionBps: appliedRetentionBps,
          lockedGrossCommissionPaise: breakdown.grossCommissionPaise,
          lockedPlatformSharePaise: breakdown.platformSharePaise,
          lockedPartnerGrossSharePaise: breakdown.partnerGrossSharePaise,
          tierLockedAt: now,
        })
        .where(eq(bookings.id, booking.id))
        .returning();

      const existingEntries = await tx
        .select()
        .from(commissionLedgerEntries)
        .where(eq(commissionLedgerEntries.bookingId, booking.id))
        .orderBy(asc(commissionLedgerEntries.entrySeq));
      const reversedIds = new Set(
        existingEntries
          .map((entry) => entry.reversesEntryId)
          .filter((value): value is string => Boolean(value)),
      );
      const outstandingProvisional = existingEntries.filter(
        (entry) =>
          (entry.entryType === 'ESTIMATED' || entry.entryType === 'UNDER_VERIFICATION') &&
          entry.bucket === 'PARTNER_RECEIVABLE' &&
          !reversedIds.has(entry.id) &&
          entry.amountPaise > 0n,
      );

      const ledgerRows: Array<typeof commissionLedgerEntries.$inferInsert> = [];
      for (const provisionalEntry of outstandingProvisional) {
        ledgerRows.push({
          bookingId: booking.id,
          leadId: booking.leadId,
          partnerUserId: booking.partnerUserId,
          agencyId: booking.agencyId,
          commissionRoute: terms.commissionRoute,
          entryType: 'REVERSAL',
          bucket: provisionalEntry.bucket,
          amountPaise: -provisionalEntry.amountPaise,
          reversesEntryId: provisionalEntry.id,
          reason: `Reversal of provisional ${provisionalEntry.entryType} entry on booking verification.`,
          idempotencyKey: `booking:${booking.id}:verify:reverse:${provisionalEntry.id}`,
          createdByUserId: admin.userId,
        });
      }
      if (breakdown.partnerGrossSharePaise > 0n) {
        ledgerRows.push({
          bookingId: booking.id,
          leadId: booking.leadId,
          partnerUserId: booking.partnerUserId,
          agencyId: booking.agencyId,
          commissionRoute: terms.commissionRoute,
          entryType: 'APPROVED',
          bucket: 'PARTNER_RECEIVABLE',
          amountPaise: breakdown.partnerGrossSharePaise,
          reason:
            terms.commissionRoute === 'DIRECT'
              ? `Approved partner gross share for DIRECT mandate (${tier} tier recorded for analytics, 0 bps platform retention).`
              : `Approved partner gross share at ${tier} tier (${appliedRetentionBps} bps platform retention${terms.tierDiscountsAllowed ? '' : ', tier discounts not allowed'}).`,
          idempotencyKey: `booking:${booking.id}:verify:approved-partner`,
          createdByUserId: admin.userId,
        });
      }
      if (breakdown.platformSharePaise > 0n) {
        ledgerRows.push({
          bookingId: booking.id,
          leadId: booking.leadId,
          partnerUserId: booking.partnerUserId,
          agencyId: booking.agencyId,
          commissionRoute: terms.commissionRoute,
          entryType: 'APPROVED',
          bucket: 'PLATFORM_FEE',
          amountPaise: breakdown.platformSharePaise,
          reason: `Approved platform fee at ${appliedRetentionBps} bps retention (${tier} tier).`,
          idempotencyKey: `booking:${booking.id}:verify:approved-platform-fee`,
          createdByUserId: admin.userId,
        });
      }
      const insertedLedgerRows =
        ledgerRows.length > 0
          ? await tx
              .insert(commissionLedgerEntries)
              .values(ledgerRows)
              .returning({ id: commissionLedgerEntries.id })
          : [];

      // Display cache only: authoritative tier is always derived from bookings.
      const currentTierCache = resolvePartnerTier(priorVerifiedCount + 1);
      await tx
        .update(partnerProfiles)
        .set({ currentTierCache, tierCacheUpdatedAt: now })
        .where(eq(partnerProfiles.userId, booking.partnerUserId));

      await this.audit.log(
        {
          actorUserId: admin.userId,
          actorRole: admin.role,
          action: 'BOOKING_VERIFIED',
          entityType: 'booking',
          entityId: booking.id,
          beforeJson: {
            status: booking.status,
            saleValuePaise: booking.saleValuePaise.toString(),
          },
          afterJson: {
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            status: updated.status,
            lockedCommissionRoute: terms.commissionRoute,
            lockedBuilderCommissionBps: terms.builderCommissionBps,
            lockedPartnerTier: tier,
            lockedRollingBookingsCount: priorVerifiedCount,
            lockedPlatformRetentionBps: appliedRetentionBps,
            lockedGrossCommissionPaise: breakdown.grossCommissionPaise.toString(),
            lockedPlatformSharePaise: breakdown.platformSharePaise.toString(),
            lockedPartnerGrossSharePaise: breakdown.partnerGrossSharePaise.toString(),
            currentTierCache,
            appendedLedgerEntryIds: insertedLedgerRows.map((row) => row.id),
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
        },
        tx,
      );

      const notificationIds = await this.notifications.enqueue(tx, [
        {
          userId: booking.partnerUserId,
          templateKey: 'BOOKING_VERIFIED',
          title: `Booking ${booking.bookingCode} verified`,
          body: `Booking ${booking.bookingCode} is verified at ${tier} tier (${appliedRetentionBps} bps platform retention). Approved partner receivable: ${breakdown.partnerGrossSharePaise.toString()} paise.`,
          payload: {
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            status: 'VERIFIED',
            lockedPartnerTier: tier,
            lockedPlatformRetentionBps: appliedRetentionBps,
            lockedPartnerGrossSharePaise: breakdown.partnerGrossSharePaise.toString(),
          },
        },
      ]);

      return { bookingId: booking.id, notificationIds };
    });

    await this.notifications.dispatch(outcome.notificationIds);
    const loaded = await this.loadBookingWithLedger(outcome.bookingId);
    return { ...loaded.booking, ledgerEntries: loaded.ledgerEntries };
  }

  async cancelBooking(
    admin: AuthenticatedUser,
    bookingId: string,
    input: CancelBookingInput,
    meta: RequestAuditMeta,
  ) {
    if (!UUID_REGEX.test(bookingId)) throw new AppError('NOT_FOUND', 'Booking not found.');
    const reason = (input.reason ?? input.cancellationReason ?? '').trim();
    if (!reason) throw new AppError('VALIDATION_ERROR', 'Cancellation reason is required.');
    const now = new Date();
    const cutoff = new Date(now.getTime() - ROLLING_WINDOW_DAYS * DAY_MS);

    const outcome = await this.db.transaction(async (tx) => {
      const [booking] = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.id, bookingId))
        .limit(1)
        .for('update');
      if (!booking) throw new AppError('NOT_FOUND', 'Booking not found.');
      if (booking.status === 'CANCELLED') {
        throw new AppError(
          'INVALID_STATE_TRANSITION',
          'Booking is already cancelled.',
          { currentStatus: booking.status, targetStatus: 'CANCELLED' },
        );
      }

      await tx
        .select({ userId: partnerProfiles.userId })
        .from(partnerProfiles)
        .where(eq(partnerProfiles.userId, booking.partnerUserId))
        .limit(1)
        .for('update');

      const existingEntries = await tx
        .select()
        .from(commissionLedgerEntries)
        .where(eq(commissionLedgerEntries.bookingId, booking.id))
        .orderBy(asc(commissionLedgerEntries.entrySeq));
      const reversedIds = new Set(
        existingEntries
          .map((entry) => entry.reversesEntryId)
          .filter((value): value is string => Boolean(value)),
      );
      const outstandingEntitlements = existingEntries.filter(
        (entry) =>
          (entry.entryType === 'ESTIMATED' ||
            entry.entryType === 'UNDER_VERIFICATION' ||
            entry.entryType === 'APPROVED') &&
          !reversedIds.has(entry.id) &&
          entry.amountPaise > 0n,
      );

      const ledgerRows: Array<typeof commissionLedgerEntries.$inferInsert> =
        outstandingEntitlements.map((entry) => ({
          bookingId: booking.id,
          leadId: booking.leadId,
          partnerUserId: booking.partnerUserId,
          agencyId: booking.agencyId,
          commissionRoute: booking.lockedCommissionRoute ?? entry.commissionRoute,
          entryType: 'CANCELLATION',
          bucket: entry.bucket,
          amountPaise: -entry.amountPaise,
          reversesEntryId: entry.id,
          reason: `Cancellation reversal of ${entry.entryType} entry: ${reason}`,
          idempotencyKey: `booking:${booking.id}:cancel:${entry.id}`,
          createdByUserId: admin.userId,
        }));
      const insertedLedgerRows =
        ledgerRows.length > 0
          ? await tx
              .insert(commissionLedgerEntries)
              .values(ledgerRows)
              .returning({ id: commissionLedgerEntries.id })
          : [];

      const [updated] = await tx
        .update(bookings)
        .set({
          status: 'CANCELLED',
          cancellationReason: reason,
          cancelledAt: now,
        })
        .where(eq(bookings.id, booking.id))
        .returning();

      const [lead] = await tx
        .select()
        .from(leads)
        .where(eq(leads.id, booking.leadId))
        .limit(1)
        .for('update');
      if (lead && lead.status !== 'CANCELLED') {
        await tx
          .update(leads)
          .set({ status: 'CANCELLED', closedAt: now })
          .where(eq(leads.id, lead.id));
        await tx.insert(leadStatusHistory).values({
          leadId: lead.id,
          fromStatus: lead.status,
          toStatus: 'CANCELLED',
          actorUserId: admin.userId,
          actorRole: admin.role,
          reason,
          metadata: {
            leadCode: lead.leadCode,
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            cancellation: true,
          },
        });
      }

      // Refresh display cache from the remaining rolling 90-day verified count.
      const [remainingRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(bookings)
        .where(
          and(
            eq(bookings.partnerUserId, booking.partnerUserId),
            eq(bookings.status, 'VERIFIED'),
            gte(bookings.verifiedAt, cutoff),
          ),
        );
      const remainingVerifiedCount = Number(remainingRow?.count ?? 0);
      const currentTierCache = resolvePartnerTier(remainingVerifiedCount);
      await tx
        .update(partnerProfiles)
        .set({ currentTierCache, tierCacheUpdatedAt: now })
        .where(eq(partnerProfiles.userId, booking.partnerUserId));

      await this.audit.log(
        {
          actorUserId: admin.userId,
          actorRole: admin.role,
          action: 'BOOKING_CANCELLED',
          entityType: 'booking',
          entityId: booking.id,
          beforeJson: {
            status: booking.status,
            lockedPartnerTier: booking.lockedPartnerTier,
            lockedPlatformRetentionBps: booking.lockedPlatformRetentionBps,
          },
          afterJson: {
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            status: updated.status,
            cancellationReason: reason,
            reversedEntryIds: insertedLedgerRows.map((row) => row.id),
            remainingVerifiedCount,
            currentTierCache,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
        },
        tx,
      );

      const notificationIds = await this.notifications.enqueue(tx, [
        {
          userId: booking.partnerUserId,
          templateKey: 'BOOKING_CANCELLED',
          title: `Booking ${booking.bookingCode} cancelled`,
          body: `Booking ${booking.bookingCode} was cancelled: ${reason}. Reversing ledger entries were appended; existing verified bookings keep their locked tiers.`,
          payload: {
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            status: 'CANCELLED',
            cancellationReason: reason,
          },
        },
      ]);

      return { bookingId: booking.id, notificationIds };
    });

    await this.notifications.dispatch(outcome.notificationIds);
    const loaded = await this.loadBookingWithLedger(outcome.bookingId);
    return { ...loaded.booking, ledgerEntries: loaded.ledgerEntries };
  }
}
