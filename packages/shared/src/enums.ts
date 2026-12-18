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
