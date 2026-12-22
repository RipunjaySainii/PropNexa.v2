import type {
  BookingPaymentProofStatus,
  BookingStatus,
  CommissionRoute,
  LedgerBucket,
  LedgerEntryType,
  PartnerTierCode,
} from '@propnexa/shared';
import type { PageMeta } from './lead-types';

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
  ledgerEntries?: LedgerEntryDto[];
}

export interface BookingListResponse {
  data: BookingDto[];
  meta: PageMeta;
}

export interface UploadedFileResponse {
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  originalFilename: string;
}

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

export interface BookingPaymentProofListResponse {
  data: BookingPaymentProofDto[];
  meta: { total: number };
}

export interface BookingPaymentProofApproveResponse extends BookingPaymentProofDto {
  linkedLedgerEntryId: string;
  ledgerEntry: LedgerEntryDto;
}

export interface LedgerEntryDto {
  id: string;
  entrySeq: string;
  bookingId: string;
  leadId: string;
  partnerUserId: string;
  agencyId: string | null;
  commissionRoute: CommissionRoute;
  entryType: LedgerEntryType;
  bucket: LedgerBucket;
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

export interface PartnerCommissionSummaryDto {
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

export interface PartnerLedgerResponse {
  summary: PartnerCommissionSummaryDto;
  data: LedgerEntryDto[];
  meta: PageMeta;
}

export interface AdminLedgerListResponse {
  data: LedgerEntryDto[];
  meta: PageMeta;
}

export interface PartnerDashboardResponse {
  kpis: {
    activeLeads: number;
    submittedLeads: number;
    acceptedLeads: number;
    siteVisitLeads: number;
    negotiationLeads: number;
    bookedLeads: number;
    totalLeads: number;
    totalBookings: number;
    rollingVerifiedBookings: number;
  };
  tier: {
    currentTier: PartnerTierCode;
    currentRetentionBps: number;
    cachedTier: PartnerTierCode | null;
    nextTier: PartnerTierCode | null;
    nextTierRetentionBps: number | null;
    bookingsToNextTier: number;
    nextTierThreshold: number | null;
    windowDays: number;
    rollingVerifiedBookings: number;
    progressPercent: number;
  };
  ledgerSummary: PartnerCommissionSummaryDto;
  kycStatus: string;
}

export interface AdminDashboardResponse {
  counts: {
    pendingKyc: number;
    pendingBuilders: number;
    pendingProjects: number;
    slaBreachedLeads: number;
    openDisputes: number;
    bookingsAwaitingVerification: number;
    expiringDocs: number;
  };
  pendingBookings: Array<{
    id: string;
    bookingCode: string;
    status: BookingStatus;
    unitIdentifier: string;
    saleValuePaise: string;
    bookingDate: string;
    createdAt: string;
    leadId: string;
    leadCode: string | null;
    buyerFullName: string | null;
    projectTitle: string | null;
    builderBrandName: string | null;
    partnerFullName: string | null;
    partnerEmail: string | null;
  }>;
  meta: {
    generatedAt: string;
    expiringCutoffDate: string;
    expiringComplianceDocs: number;
    expiringProjectReras: number;
  };
}

export interface AuditLogDto {
  id: string;
  actorUserId: string | null;
  actorRole: string | null;
  actorFullName: string | null;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId: string;
  beforeJson: unknown;
  afterJson: unknown;
  requestId: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface AuditLogListResponse {
  data: AuditLogDto[];
  meta: PageMeta;
}
