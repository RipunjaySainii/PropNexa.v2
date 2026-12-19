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

export function isPartnerRole(role: string): role is (typeof PARTNER_ROLES)[number] {
  return (PARTNER_ROLES as readonly string[]).includes(role);
}

export function isAdminRole(role: string): role is (typeof ADMIN_ROLES)[number] {
  return (ADMIN_ROLES as readonly string[]).includes(role);
}
