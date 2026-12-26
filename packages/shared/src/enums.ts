export const USER_ROLES = [
  'INDIVIDUAL_FREELANCER',
  'PROPERTY_CONSULTANT',
  'DEALER_ADMIN',
  'AGENCY_MEMBER',
  'BUILDER_USER',
  'OPS_ADMIN',
  'SUPER_ADMIN',
] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const PARTNER_ROLES = [
  'INDIVIDUAL_FREELANCER',
  'PROPERTY_CONSULTANT',
  'DEALER_ADMIN',
  'AGENCY_MEMBER',
] as const satisfies readonly UserRole[];

export const ADMIN_ROLES = ['OPS_ADMIN', 'SUPER_ADMIN'] as const satisfies readonly UserRole[];

export const PARTNER_KINDS = ['FREELANCER', 'CONSULTANT', 'DEALER_ADMIN'] as const;
export type PartnerKind = (typeof PARTNER_KINDS)[number];

export const PARTNER_KIND_TO_ROLE: Record<PartnerKind, UserRole> = {
  FREELANCER: 'INDIVIDUAL_FREELANCER',
  CONSULTANT: 'PROPERTY_CONSULTANT',
  DEALER_ADMIN: 'DEALER_ADMIN',
};

export const USER_STATUSES = ['PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'DELETED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const AUTH_OTP_PURPOSES = ['SIGNUP', 'LOGIN'] as const;
export type AuthOtpPurpose = (typeof AUTH_OTP_PURPOSES)[number];

export const BUYER_CONSENT_OTP_PURPOSE = 'BUYER_CONSENT' as const;
export const OTP_PURPOSES = [...AUTH_OTP_PURPOSES, BUYER_CONSENT_OTP_PURPOSE] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];

export const COMMISSION_ROUTES = ['DIRECT', 'PLATFORM'] as const;
export type CommissionRoute = (typeof COMMISSION_ROUTES)[number];

export const LEAD_STATUSES = [
  'SUBMITTED',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
  'SITE_VISIT',
  'NEGOTIATION',
  'BOOKED',
  'CANCELLED',
  'DISPUTED',
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const ACTIVE_LEAD_STATUSES = [
  'SUBMITTED',
  'ACCEPTED',
  'SITE_VISIT',
  'NEGOTIATION',
  'BOOKED',
  'DISPUTED',
] as const satisfies readonly LeadStatus[];

export const RELEASED_LEAD_STATUSES = [
  'REJECTED',
  'EXPIRED',
  'CANCELLED',
] as const satisfies readonly LeadStatus[];

export const LEAD_MILESTONE_STATUSES = ['SITE_VISIT', 'NEGOTIATION'] as const;
export type LeadMilestoneStatus = (typeof LEAD_MILESTONE_STATUSES)[number];

export const CONSENT_LANGUAGES = ['en', 'hi'] as const;
export type ConsentLanguage = (typeof CONSENT_LANGUAGES)[number];
export const CONSENT_VERSION = 'dpdp-v1.0';

export const DISPUTE_CATEGORIES = [
  'DUPLICATE_OWNERSHIP',
  'REJECTION_APPEAL',
  'PROTECTION_EXPIRY',
  'COMMISSION_DISPUTE',
  'OTHER',
] as const;
export type DisputeCategory = (typeof DISPUTE_CATEGORIES)[number];

export const DISPUTE_STATUSES = [
  'OPEN',
  'UNDER_REVIEW',
  'RESOLVED_UPHELD',
  'RESOLVED_OVERTURNED',
  'CLOSED',
] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

export const DISPUTE_RESOLUTION_STATUSES = [
  'RESOLVED_UPHELD',
  'RESOLVED_OVERTURNED',
  'CLOSED',
] as const;
export type DisputeResolutionStatus = (typeof DISPUTE_RESOLUTION_STATUSES)[number];

export const TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const NOTIFICATION_CHANNELS = ['IN_APP', 'EMAIL', 'SMS', 'WHATSAPP'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const VERIFICATION_STATUSES = [
  'NOT_SUBMITTED',
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'NEEDS_REUPLOAD',
  'EXPIRED',
  'SUSPENDED',
] as const;

export const INQUIRY_STATUSES = ['NEW', 'CONTACTED', 'CONVERTED', 'CLOSED'] as const;
export type InquiryStatus = (typeof INQUIRY_STATUSES)[number];

export const GRIEVANCE_CATEGORIES = [
  'DATA_PRIVACY',
  'CONSENT_WITHDRAWAL',
  'COMMISSION',
  'BOOKING',
  'RERA_DISCLOSURE',
  'OTHER',
] as const;
export type GrievanceCategory = (typeof GRIEVANCE_CATEGORIES)[number];

export const DATA_RIGHTS_REQUEST_TYPES = [
  'ERASURE',
  'CORRECTION',
  'CONSENT_WITHDRAWAL',
] as const;
export type DataRightsRequestType = (typeof DATA_RIGHTS_REQUEST_TYPES)[number];

export const DATA_RIGHTS_REQUEST_STATUSES = [
  'PENDING',
  'IN_REVIEW',
  'COMPLETED',
  'REJECTED',
] as const;
export type DataRightsRequestStatus = (typeof DATA_RIGHTS_REQUEST_STATUSES)[number];

export const DATA_RIGHTS_REQUEST_TRANSITIONS: Record<
  DataRightsRequestStatus,
  readonly DataRightsRequestStatus[]
> = {
  PENDING: ['IN_REVIEW', 'REJECTED'],
  IN_REVIEW: ['COMPLETED', 'REJECTED'],
  COMPLETED: [],
  REJECTED: [],
};

export function isPartnerRole(role: string): role is (typeof PARTNER_ROLES)[number] {
  return (PARTNER_ROLES as readonly string[]).includes(role);
}

export function isAdminRole(role: string): role is (typeof ADMIN_ROLES)[number] {
  return (ADMIN_ROLES as readonly string[]).includes(role);
}

export const BOOKING_STATUSES = ['SUBMITTED', 'VERIFIED', 'CANCELLED'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const BOOKING_PAYMENT_PROOF_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type BookingPaymentProofStatus = (typeof BOOKING_PAYMENT_PROOF_STATUSES)[number];

export const PARTNER_TIER_CODES = ['STANDARD', 'GOLD', 'PLATINUM'] as const;
export type PartnerTierCode = (typeof PARTNER_TIER_CODES)[number];

export const TIER_MIN_VERIFIED_BOOKINGS: Record<PartnerTierCode, number> = {
  STANDARD: 0,
  GOLD: 3,
  PLATINUM: 10,
};

export const TIER_PLATFORM_RETENTION_BPS: Record<PartnerTierCode, number> = {
  STANDARD: 1000,
  GOLD: 750,
  PLATINUM: 500,
};

export const LEDGER_ENTRY_TYPES = [
  'ESTIMATED',
  'UNDER_VERIFICATION',
  'APPROVED',
  'RECEIVED_FROM_BUILDER',
  'PAID_TO_PARTNER',
  'TDS_DEDUCTION',
  'GST_COMPONENT',
  'ADJUSTMENT',
  'CANCELLATION',
  'REVERSAL',
] as const;
export type LedgerEntryType = (typeof LEDGER_ENTRY_TYPES)[number];

export const MANUAL_LEDGER_ENTRY_TYPES = [
  'RECEIVED_FROM_BUILDER',
  'TDS_DEDUCTION',
  'GST_COMPONENT',
  'PAID_TO_PARTNER',
  'ADJUSTMENT',
] as const;
export type ManualLedgerEntryType = (typeof MANUAL_LEDGER_ENTRY_TYPES)[number];

export const LEDGER_BUCKETS = [
  'PARTNER_RECEIVABLE',
  'PLATFORM_FEE',
  'TAX_DEDUCTION',
  'SETTLEMENT_OUTFLOW',
] as const;
export type LedgerBucket = (typeof LEDGER_BUCKETS)[number];

export function resolvePartnerTier(priorVerifiedBookings: number): PartnerTierCode {
  if (priorVerifiedBookings >= TIER_MIN_VERIFIED_BOOKINGS.PLATINUM) return 'PLATINUM';
  if (priorVerifiedBookings >= TIER_MIN_VERIFIED_BOOKINGS.GOLD) return 'GOLD';
  return 'STANDARD';
}

export function nextTierProgress(rollingVerifiedBookings: number): {
  currentTier: PartnerTierCode;
  nextTier: PartnerTierCode | null;
  bookingsToNextTier: number;
  nextTierThreshold: number | null;
  windowDays: 90;
} {
  const currentTier = resolvePartnerTier(rollingVerifiedBookings);
  if (currentTier === 'STANDARD') {
    return {
      currentTier,
      nextTier: 'GOLD',
      bookingsToNextTier: Math.max(0, TIER_MIN_VERIFIED_BOOKINGS.GOLD - rollingVerifiedBookings),
      nextTierThreshold: TIER_MIN_VERIFIED_BOOKINGS.GOLD,
      windowDays: 90,
    };
  }
  if (currentTier === 'GOLD') {
    return {
      currentTier,
      nextTier: 'PLATINUM',
      bookingsToNextTier: Math.max(
        0,
        TIER_MIN_VERIFIED_BOOKINGS.PLATINUM - rollingVerifiedBookings,
      ),
      nextTierThreshold: TIER_MIN_VERIFIED_BOOKINGS.PLATINUM,
      windowDays: 90,
    };
  }
  return {
    currentTier,
    nextTier: null,
    bookingsToNextTier: 0,
    nextTierThreshold: null,
    windowDays: 90,
  };
}
