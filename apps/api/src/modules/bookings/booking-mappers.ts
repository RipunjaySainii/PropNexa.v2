import type { BookingStatus, CommissionRoute, PartnerTierCode } from '@propnexa/shared';
import type { bookings, commissionLedgerEntries } from '../../db/schema';

export type BookingRow = typeof bookings.$inferSelect;
export type LedgerEntryRow = typeof commissionLedgerEntries.$inferSelect;

export interface BookingExtras {
  leadCode?: string | null;
  buyerFullName?: string | null;
  projectTitle?: string | null;
  projectSlug?: string | null;
  builderBrandName?: string | null;
  partnerFullName?: string | null;
  partnerEmail?: string | null;
}

export interface BookingDto {
  id: string;
  bookingCode: string;
  leadId: string;
  projectId: string;
  builderId: string;
  partnerUserId: string;
  agencyId: string | null;
  unitIdentifier: string;
  saleValuePaise: string;
  bookingAmountPaise: string | null;
  bookingDate: string;
  evidenceStorageKey: string | null;
  status: BookingStatus;
  verifiedByUserId: string | null;
  verifiedAt: string | null;
  cancellationReason: string | null;
  cancelledAt: string | null;
  lockedCommissionRoute: CommissionRoute | null;
  lockedBuilderCommissionBps: number | null;
  lockedPartnerTier: PartnerTierCode | null;
  lockedRollingBookingsCount: number | null;
  lockedPlatformRetentionBps: number | null;
  lockedGrossCommissionPaise: string | null;
  lockedPlatformSharePaise: string | null;
  lockedPartnerGrossSharePaise: string | null;
  tierLockedAt: string | null;
  createdAt: string;
  updatedAt: string;
  leadCode?: string | null;
  buyerFullName?: string | null;
  projectTitle?: string | null;
  projectSlug?: string | null;
  builderBrandName?: string | null;
  partnerFullName?: string | null;
  partnerEmail?: string | null;
}

export interface LedgerEntryDto {
  id: string;
  entrySeq: string;
  bookingId: string;
  leadId: string;
  partnerUserId: string;
  agencyId: string | null;
  commissionRoute: CommissionRoute;
  entryType: string;
  bucket: string;
  amountPaise: string;
  reversesEntryId: string | null;
  reason: string;
  invoiceReference: string | null;
  paymentUtrReference: string | null;
  paymentEvidenceStorageKey: string | null;
  idempotencyKey: string;
  createdByUserId: string;
  createdAt: string;
  bookingCode?: string | null;
  partnerFullName?: string | null;
  partnerEmail?: string | null;
  leadCode?: string | null;
}

export function paiseOrNull(value: bigint | null | undefined): string | null {
  return value === null || value === undefined ? null : value.toString();
}

export function toBookingDto(row: BookingRow, extras: BookingExtras = {}): BookingDto {
  return {
    id: row.id,
    bookingCode: row.bookingCode,
    leadId: row.leadId,
    projectId: row.projectId,
    builderId: row.builderId,
    partnerUserId: row.partnerUserId,
    agencyId: row.agencyId,
    unitIdentifier: row.unitIdentifier,
    saleValuePaise: row.saleValuePaise.toString(),
    bookingAmountPaise: paiseOrNull(row.bookingAmountPaise),
    bookingDate: row.bookingDate,
    evidenceStorageKey: row.evidenceStorageKey,
    status: row.status,
    verifiedByUserId: row.verifiedByUserId,
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    cancellationReason: row.cancellationReason,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    lockedCommissionRoute: row.lockedCommissionRoute,
    lockedBuilderCommissionBps: row.lockedBuilderCommissionBps,
    lockedPartnerTier: row.lockedPartnerTier,
    lockedRollingBookingsCount: row.lockedRollingBookingsCount,
    lockedPlatformRetentionBps: row.lockedPlatformRetentionBps,
    lockedGrossCommissionPaise: paiseOrNull(row.lockedGrossCommissionPaise),
    lockedPlatformSharePaise: paiseOrNull(row.lockedPlatformSharePaise),
    lockedPartnerGrossSharePaise: paiseOrNull(row.lockedPartnerGrossSharePaise),
    tierLockedAt: row.tierLockedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...extras,
  };
}

export function toLedgerEntryDto(
  row: LedgerEntryRow,
  extras: {
    bookingCode?: string | null;
    partnerFullName?: string | null;
    partnerEmail?: string | null;
    leadCode?: string | null;
  } = {},
): LedgerEntryDto {
  return {
    id: row.id,
    entrySeq: row.entrySeq.toString(),
    bookingId: row.bookingId,
    leadId: row.leadId,
    partnerUserId: row.partnerUserId,
    agencyId: row.agencyId,
    commissionRoute: row.commissionRoute,
    entryType: row.entryType,
    bucket: row.bucket,
    amountPaise: row.amountPaise.toString(),
    reversesEntryId: row.reversesEntryId,
    reason: row.reason,
    invoiceReference: row.invoiceReference,
    paymentUtrReference: row.paymentUtrReference,
    paymentEvidenceStorageKey: row.paymentEvidenceStorageKey,
    idempotencyKey: row.idempotencyKey,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt.toISOString(),
    ...extras,
  };
}
