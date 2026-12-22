import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import {
  isAdminRole,
  type BookingPaymentProofStatus,
  type PaymentProofSubmitInput,
  type RejectPaymentProofInput,
} from '@propnexa/shared';
import { STORAGE_ADAPTER, type StorageAdapter } from '../../adapters/storage/storage.adapter';
import { AppError } from '../../common/errors/app-error';
import type { RequestAuditMeta } from '../../common/http-request-meta';
import type { AuthenticatedUser } from '../../common/types/authenticated-request';
import { DRIZZLE_DB, type Database, type DbExecutor } from '../../db/db.module';
import {
  bookingPaymentProofs,
  bookings,
  builderMembers,
  commissionLedgerEntries,
  leads,
} from '../../db/schema';
import { AuditService } from '../audit/audit.service';
import { FilesService, type UploadedFileLike } from '../files/files.service';
import { toLedgerEntryDto } from './booking-mappers';
import {
  normalizePaymentMode,
  normalizeUtrReference,
  paymentProofDownloadFilename,
  paymentProofFileMetadata,
} from './payment-proof-helpers';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type PaymentProofRow = typeof bookingPaymentProofs.$inferSelect;
type BookingRow = typeof bookings.$inferSelect;

export interface BookingPaymentProofDto {
  id: string;
  bookingId: string;
  bookingCode?: string | null;
  submittedBy: string;
  amountPaise: string;
  paymentDate: string;
  paymentMode: string;
  utrReference: string;
  invoiceReference: string;
  evidenceStorageKey: string;
  status: BookingPaymentProofStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  settlementLedgerEntryId: string | null;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

@Injectable()
export class PaymentProofsService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    @Inject(STORAGE_ADAPTER) private readonly storage: StorageAdapter,
    private readonly audit: AuditService,
    private readonly filesService: FilesService,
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

  private async requireBuilderBooking(
    executor: DbExecutor,
    userId: string,
    bookingId: string,
  ): Promise<BookingRow> {
    if (!UUID_REGEX.test(bookingId)) throw new AppError('NOT_FOUND', 'Booking not found.');
    const builderIds = await this.requireBuilderIds(executor, userId);
    const [booking] = await executor
      .select()
      .from(bookings)
      .where(eq(bookings.id, bookingId))
      .limit(1);
    if (!booking) throw new AppError('NOT_FOUND', 'Booking not found.');
    if (!builderIds.includes(booking.builderId)) {
      throw new AppError('CROSS_TENANT_FORBIDDEN', 'This booking belongs to another builder.');
    }
    return booking;
  }

  private assertSubmittableBookingState(status: BookingRow['status']): void {
    if (status !== 'SUBMITTED' && status !== 'VERIFIED') {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        `Payment proof cannot be submitted for a booking in status ${status}.`,
        {
          currentStatus: status,
          allowedStatuses: ['SUBMITTED', 'VERIFIED'],
        },
      );
    }
  }

  private async assertNoProofConflict(
    executor: DbExecutor,
    bookingId: string,
    utrReference: string,
    idempotencyKey: string,
  ): Promise<void> {
    const [duplicateKey] = await executor
      .select({ id: bookingPaymentProofs.id })
      .from(bookingPaymentProofs)
      .where(eq(bookingPaymentProofs.idempotencyKey, idempotencyKey))
      .limit(1);
    if (duplicateKey) {
      throw new AppError(
        'IDEMPOTENCY_CONFLICT',
        'A payment proof with this idempotency key already exists.',
      );
    }

    const [duplicateUtr] = await executor
      .select({ id: bookingPaymentProofs.id })
      .from(bookingPaymentProofs)
      .where(
        and(
          ne(bookingPaymentProofs.status, 'REJECTED'),
          sql`UPPER(BTRIM(${bookingPaymentProofs.utrReference})) = ${utrReference}`,
        ),
      )
      .limit(1);
    if (duplicateUtr) {
      throw new AppError(
        'IDEMPOTENCY_CONFLICT',
        'An active payment proof with this UTR reference already exists.',
      );
    }

    const [activeProof] = await executor
      .select({
        id: bookingPaymentProofs.id,
        status: bookingPaymentProofs.status,
      })
      .from(bookingPaymentProofs)
      .where(
        and(
          eq(bookingPaymentProofs.bookingId, bookingId),
          ne(bookingPaymentProofs.status, 'REJECTED'),
        ),
      )
      .orderBy(desc(bookingPaymentProofs.createdAt))
      .limit(1);
    if (activeProof) {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        activeProof.status === 'APPROVED'
          ? 'This booking already has an approved payment proof.'
          : 'A payment proof for this booking is already pending review.',
        {
          currentStatus: activeProof.status,
          allowedStatuses: ['NONE', 'REJECTED'],
        },
      );
    }
  }

  toDto(row: PaymentProofRow, bookingCode?: string | null): BookingPaymentProofDto {
    return {
      id: row.id,
      bookingId: row.bookingId,
      ...(bookingCode !== undefined ? { bookingCode } : {}),
      submittedBy: row.submittedBy,
      amountPaise: row.amountPaise.toString(),
      paymentDate: row.paymentDate,
      paymentMode: row.paymentMode,
      utrReference: row.utrReference,
      invoiceReference: row.invoiceReference,
      evidenceStorageKey: row.evidenceStorageKey,
      status: row.status,
      reviewedBy: row.reviewedBy,
      reviewedAt: row.reviewedAt?.toISOString() ?? null,
      rejectionReason: row.rejectionReason,
      settlementLedgerEntryId: row.settlementLedgerEntryId,
      idempotencyKey: row.idempotencyKey,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async submitBuilderProof(
    user: AuthenticatedUser,
    bookingId: string,
    file: UploadedFileLike | undefined,
    input: PaymentProofSubmitInput,
    meta: RequestAuditMeta,
  ) {
    if (!UUID_REGEX.test(bookingId)) throw new AppError('NOT_FOUND', 'Booking not found.');
    if (!file) {
      throw new AppError('VALIDATION_ERROR', 'A multipart file field named "file" is required.');
    }

    const booking = await this.requireBuilderBooking(this.db, user.userId, bookingId);
    this.assertSubmittableBookingState(booking.status);

    const utrReference = normalizeUtrReference(input.utrReference);
    const paymentMode = normalizePaymentMode(input.paymentMode);
    const invoiceReference = input.invoiceReference.trim();
    const idempotencyKey = input.idempotencyKey.trim();
    const amountPaise = BigInt(input.amountPaise);

    // Fail fast before persisting a private file for obvious conflicts.
    await this.assertNoProofConflict(this.db, booking.id, utrReference, idempotencyKey);

    const uploaded = await this.filesService.uploadFile(user, file);

    try {
      const outcome = await this.db.transaction(async (tx) => {
        const [lockedBooking] = await tx
          .select()
          .from(bookings)
          .where(eq(bookings.id, bookingId))
          .limit(1)
          .for('update');
        if (!lockedBooking) throw new AppError('NOT_FOUND', 'Booking not found.');
        this.assertSubmittableBookingState(lockedBooking.status);
        await this.assertNoProofConflict(tx, lockedBooking.id, utrReference, idempotencyKey);

        const [created] = await tx
          .insert(bookingPaymentProofs)
          .values({
            bookingId: lockedBooking.id,
            submittedBy: user.userId,
            amountPaise,
            paymentDate: input.paymentDate,
            paymentMode,
            utrReference,
            invoiceReference,
            evidenceStorageKey: uploaded.storageKey,
            status: 'PENDING',
            idempotencyKey,
          })
          .returning();

        await this.audit.log(
          {
            actorUserId: user.userId,
            actorRole: user.role,
            action: 'BOOKING_PAYMENT_PROOF_SUBMITTED',
            entityType: 'booking_payment_proof',
            entityId: created.id,
            beforeJson: { status: null, bookingStatus: lockedBooking.status },
            afterJson: {
              proofId: created.id,
              bookingId: lockedBooking.id,
              bookingCode: lockedBooking.bookingCode,
              status: created.status,
              previousStatus: null,
              newStatus: created.status,
              amountPaise: created.amountPaise.toString(),
              paymentDate: created.paymentDate,
              paymentMode: created.paymentMode,
              utrReference: created.utrReference,
              invoiceReference: created.invoiceReference,
              evidenceStorageKey: created.evidenceStorageKey,
            },
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
          },
          tx,
        );

        return { proof: created, bookingCode: lockedBooking.bookingCode };
      });

      return this.toDto(outcome.proof, outcome.bookingCode);
    } catch (error) {
      try {
        await this.storage.deleteObject(uploaded.storageKey);
      } catch {
        // Best-effort cleanup of an orphaned private upload.
      }
      throw error;
    }
  }

  async listBuilderProofs(
    user: AuthenticatedUser,
    bookingId: string,
    status?: BookingPaymentProofStatus,
  ) {
    const booking = await this.requireBuilderBooking(this.db, user.userId, bookingId);
    return this.listProofsForBooking(booking, status);
  }

  async listAdminProofs(bookingId: string, status?: BookingPaymentProofStatus) {
    if (!UUID_REGEX.test(bookingId)) throw new AppError('NOT_FOUND', 'Booking not found.');
    const [booking] = await this.db
      .select()
      .from(bookings)
      .where(eq(bookings.id, bookingId))
      .limit(1);
    if (!booking) throw new AppError('NOT_FOUND', 'Booking not found.');
    return this.listProofsForBooking(booking, status);
  }

  private async listProofsForBooking(booking: BookingRow, status?: BookingPaymentProofStatus) {
    const conditions = [eq(bookingPaymentProofs.bookingId, booking.id)];
    if (status) conditions.push(eq(bookingPaymentProofs.status, status));
    const rows = await this.db
      .select()
      .from(bookingPaymentProofs)
      .where(and(...conditions))
      .orderBy(desc(bookingPaymentProofs.createdAt));
    return {
      data: rows.map((row) => this.toDto(row, booking.bookingCode)),
      meta: { total: rows.length },
    };
  }

  async approveProof(
    admin: AuthenticatedUser,
    bookingId: string,
    proofId: string,
    meta: RequestAuditMeta,
  ) {
    if (!UUID_REGEX.test(bookingId)) throw new AppError('NOT_FOUND', 'Booking not found.');
    if (!UUID_REGEX.test(proofId)) throw new AppError('NOT_FOUND', 'Payment proof not found.');
    const now = new Date();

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
          'Payment proof cannot be approved for a cancelled booking.',
          { currentStatus: booking.status, targetStatus: 'APPROVED' },
        );
      }

      const [proof] = await tx
        .select()
        .from(bookingPaymentProofs)
        .where(
          and(
            eq(bookingPaymentProofs.id, proofId),
            eq(bookingPaymentProofs.bookingId, bookingId),
          ),
        )
        .limit(1)
        .for('update');
      if (!proof) throw new AppError('NOT_FOUND', 'Payment proof not found.');
      if (proof.status !== 'PENDING') {
        throw new AppError(
          'INVALID_STATE_TRANSITION',
          `Payment proof cannot be approved from status ${proof.status}.`,
          { currentStatus: proof.status, targetStatus: 'APPROVED' },
        );
      }

      let commissionRoute = booking.lockedCommissionRoute;
      if (!commissionRoute) {
        const [lead] = await tx
          .select({ commissionRoute: leads.commissionRoute })
          .from(leads)
          .where(eq(leads.id, booking.leadId))
          .limit(1);
        if (!lead) throw new AppError('NOT_FOUND', 'Booking lead not found.');
        commissionRoute = lead.commissionRoute;
      }

      // Append-only settlement link: approval appends one RECEIVED_FROM_BUILDER
      // row carrying the proof's UTR/invoice/evidence. GST is never auto-posted
      // here so it cannot be double-counted; existing rows are never mutated.
      const [ledgerEntry] = await tx
        .insert(commissionLedgerEntries)
        .values({
          bookingId: booking.id,
          leadId: booking.leadId,
          partnerUserId: booking.partnerUserId,
          agencyId: booking.agencyId,
          commissionRoute,
          entryType: 'RECEIVED_FROM_BUILDER',
          bucket: 'PARTNER_RECEIVABLE',
          amountPaise: proof.amountPaise,
          reason: `Builder payment proof ${proof.id} approved (${proof.paymentMode}, UTR ${proof.utrReference}, paid ${proof.paymentDate}).`,
          invoiceReference: proof.invoiceReference,
          paymentUtrReference: proof.utrReference,
          paymentEvidenceStorageKey: proof.evidenceStorageKey,
          idempotencyKey: `payment-proof:${proof.id}:received-from-builder`,
          createdByUserId: admin.userId,
        })
        .returning();

      const [updated] = await tx
        .update(bookingPaymentProofs)
        .set({
          status: 'APPROVED',
          reviewedBy: admin.userId,
          reviewedAt: now,
          rejectionReason: null,
          settlementLedgerEntryId: ledgerEntry.id,
        })
        .where(eq(bookingPaymentProofs.id, proof.id))
        .returning();

      await this.audit.log(
        {
          actorUserId: admin.userId,
          actorRole: admin.role,
          action: 'BOOKING_PAYMENT_PROOF_APPROVED',
          entityType: 'booking_payment_proof',
          entityId: proof.id,
          beforeJson: { status: proof.status, bookingStatus: booking.status },
          afterJson: {
            proofId: proof.id,
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            status: updated.status,
            previousStatus: proof.status,
            newStatus: updated.status,
            amountPaise: proof.amountPaise.toString(),
            utrReference: proof.utrReference,
            invoiceReference: proof.invoiceReference,
            settlementLink: {
              ledgerEntryId: ledgerEntry.id,
              ledgerEntryType: ledgerEntry.entryType,
              bucket: ledgerEntry.bucket,
              idempotencyKey: ledgerEntry.idempotencyKey,
              amountPaise: ledgerEntry.amountPaise.toString(),
              gstAutoPosted: false,
            },
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
        },
        tx,
      );

      return { proof: updated, booking, ledgerEntry };
    });

    const dto = this.toDto(outcome.proof, outcome.booking.bookingCode);
    const ledgerEntry = toLedgerEntryDto(outcome.ledgerEntry, {
      bookingCode: outcome.booking.bookingCode,
    });
    return {
      ...dto,
      linkedLedgerEntryId: outcome.ledgerEntry.id,
      ledgerEntry,
    };
  }

  async rejectProof(
    admin: AuthenticatedUser,
    bookingId: string,
    proofId: string,
    input: RejectPaymentProofInput,
    meta: RequestAuditMeta,
  ) {
    if (!UUID_REGEX.test(bookingId)) throw new AppError('NOT_FOUND', 'Booking not found.');
    if (!UUID_REGEX.test(proofId)) throw new AppError('NOT_FOUND', 'Payment proof not found.');
    const reason = input.reason.trim();
    if (!reason) throw new AppError('VALIDATION_ERROR', 'Rejection reason is required.');
    const now = new Date();

    const outcome = await this.db.transaction(async (tx) => {
      const [booking] = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.id, bookingId))
        .limit(1)
        .for('update');
      if (!booking) throw new AppError('NOT_FOUND', 'Booking not found.');

      const [proof] = await tx
        .select()
        .from(bookingPaymentProofs)
        .where(
          and(
            eq(bookingPaymentProofs.id, proofId),
            eq(bookingPaymentProofs.bookingId, bookingId),
          ),
        )
        .limit(1)
        .for('update');
      if (!proof) throw new AppError('NOT_FOUND', 'Payment proof not found.');
      if (proof.status !== 'PENDING') {
        throw new AppError(
          'INVALID_STATE_TRANSITION',
          `Payment proof cannot be rejected from status ${proof.status}.`,
          { currentStatus: proof.status, targetStatus: 'REJECTED' },
        );
      }

      const [updated] = await tx
        .update(bookingPaymentProofs)
        .set({
          status: 'REJECTED',
          reviewedBy: admin.userId,
          reviewedAt: now,
          rejectionReason: reason,
        })
        .where(eq(bookingPaymentProofs.id, proof.id))
        .returning();

      await this.audit.log(
        {
          actorUserId: admin.userId,
          actorRole: admin.role,
          action: 'BOOKING_PAYMENT_PROOF_REJECTED',
          entityType: 'booking_payment_proof',
          entityId: proof.id,
          beforeJson: { status: proof.status, bookingStatus: booking.status },
          afterJson: {
            proofId: proof.id,
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            status: updated.status,
            previousStatus: proof.status,
            newStatus: updated.status,
            rejectionReason: reason,
            utrReference: proof.utrReference,
            invoiceReference: proof.invoiceReference,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
        },
        tx,
      );

      return { proof: updated, booking };
    });

    return this.toDto(outcome.proof, outcome.booking.bookingCode);
  }

  async getProofForDownload(user: AuthenticatedUser, bookingId: string, proofId: string) {
    if (!UUID_REGEX.test(bookingId)) throw new AppError('NOT_FOUND', 'Booking not found.');
    if (!UUID_REGEX.test(proofId)) throw new AppError('NOT_FOUND', 'Payment proof not found.');

    const [booking] = await this.db
      .select()
      .from(bookings)
      .where(eq(bookings.id, bookingId))
      .limit(1);
    if (!booking) throw new AppError('NOT_FOUND', 'Booking not found.');

    await this.assertCanDownloadBookingProof(user, booking);

    const [proof] = await this.db
      .select()
      .from(bookingPaymentProofs)
      .where(
        and(
          eq(bookingPaymentProofs.id, proofId),
          eq(bookingPaymentProofs.bookingId, bookingId),
        ),
      )
      .limit(1);
    if (!proof) throw new AppError('NOT_FOUND', 'Payment proof not found.');

    let data: Buffer;
    try {
      data = await this.storage.getObject(proof.evidenceStorageKey);
    } catch {
      throw new AppError('NOT_FOUND', 'Payment proof file not found in storage.');
    }

    const { mimeType } = paymentProofFileMetadata(proof.evidenceStorageKey);
    return {
      data,
      mimeType,
      originalFilename: paymentProofDownloadFilename(proof.id, proof.evidenceStorageKey),
      proof: this.toDto(proof, booking.bookingCode),
    };
  }

  private async assertCanDownloadBookingProof(
    user: AuthenticatedUser,
    booking: BookingRow,
  ): Promise<void> {
    if (isAdminRole(user.role)) return;
    const [membership] = await this.db
      .select({ id: builderMembers.id })
      .from(builderMembers)
      .where(
        and(
          eq(builderMembers.userId, user.userId),
          eq(builderMembers.builderId, booking.builderId),
          eq(builderMembers.isActive, true),
        ),
      )
      .limit(1);
    if (!membership) {
      throw new AppError('CROSS_TENANT_FORBIDDEN', 'You cannot access this payment proof.');
    }
  }
}
