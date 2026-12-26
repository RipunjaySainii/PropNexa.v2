import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  pgView,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

const citext = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'citext';
  },
});

const inet = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'inet';
  },
});

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const paise = (name: string) => bigint(name, { mode: 'bigint' });

// =============================================================================
// ENUMS
// =============================================================================

export const userRoleEnum = pgEnum('user_role', [
  'INDIVIDUAL_FREELANCER',
  'PROPERTY_CONSULTANT',
  'DEALER_ADMIN',
  'AGENCY_MEMBER',
  'BUILDER_USER',
  'OPS_ADMIN',
  'SUPER_ADMIN',
]);
export const userStatusEnum = pgEnum('user_status', [
  'PENDING_VERIFICATION',
  'ACTIVE',
  'SUSPENDED',
  'DELETED',
]);
export const otpPurposeEnum = pgEnum('otp_purpose', [
  'SIGNUP',
  'LOGIN',
  'BUYER_CONSENT',
  'ADMIN_MFA_RESET',
]);
export const documentOwnerTypeEnum = pgEnum('document_owner_type', [
  'USER',
  'AGENCY',
  'BUILDER',
  'PROJECT',
  'BOOKING',
  'DISPUTE',
]);
export const verificationStatusEnum = pgEnum('verification_status', [
  'NOT_SUBMITTED',
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'NEEDS_REUPLOAD',
  'EXPIRED',
  'SUSPENDED',
]);
export const partnerKindEnum = pgEnum('partner_kind', [
  'FREELANCER',
  'CONSULTANT',
  'DEALER_ADMIN',
  'AGENCY_MEMBER',
]);
export const agencyMemberRoleEnum = pgEnum('agency_member_role', ['OWNER', 'MANAGER', 'ASSOCIATE']);
export const builderMemberRoleEnum = pgEnum('builder_member_role', [
  'OWNER',
  'SALES_MANAGER',
  'FINANCE',
  'VIEWER',
]);
export const projectApprovalStatusEnum = pgEnum('project_approval_status', [
  'DRAFT',
  'PENDING_REVIEW',
  'LIVE',
  'PAUSED',
  'REJECTED',
  'ARCHIVED',
]);
export const possessionStatusEnum = pgEnum('possession_status', [
  'NEW_LAUNCH',
  'UNDER_CONSTRUCTION',
  'READY_TO_MOVE',
]);
export const availabilityStatusEnum = pgEnum('availability_status', [
  'AVAILABLE',
  'LIMITED',
  'SOLD_OUT',
]);
export const projectMediaTypeEnum = pgEnum('project_media_type', [
  'IMAGE',
  'BROCHURE',
  'FLOOR_PLAN',
  'VIDEO',
]);
export const commissionRouteEnum = pgEnum('commission_route', ['DIRECT', 'PLATFORM']);
export const partnerTierCodeEnum = pgEnum('partner_tier_code', ['STANDARD', 'GOLD', 'PLATINUM']);
export const leadStatusEnum = pgEnum('lead_status', [
  'SUBMITTED',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
  'SITE_VISIT',
  'NEGOTIATION',
  'BOOKED',
  'CANCELLED',
  'DISPUTED',
]);
export const consentChannelEnum = pgEnum('consent_channel', [
  'OTP_SMS',
  'OTP_WHATSAPP',
  'WEB_CONSENT_LINK',
]);
export const disputeCategoryEnum = pgEnum('dispute_category', [
  'DUPLICATE_OWNERSHIP',
  'REJECTION_APPEAL',
  'PROTECTION_EXPIRY',
  'COMMISSION_DISPUTE',
  'OTHER',
]);
export const disputeStatusEnum = pgEnum('dispute_status', [
  'OPEN',
  'UNDER_REVIEW',
  'RESOLVED_UPHELD',
  'RESOLVED_OVERTURNED',
  'CLOSED',
]);
export const bookingStatusEnum = pgEnum('booking_status', ['SUBMITTED', 'VERIFIED', 'CANCELLED']);
export const bookingPaymentProofStatusEnum = pgEnum('booking_payment_proof_status', [
  'PENDING',
  'APPROVED',
  'REJECTED',
]);
export const ledgerEntryTypeEnum = pgEnum('ledger_entry_type', [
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
]);
export const ledgerBucketEnum = pgEnum('ledger_bucket', [
  'PARTNER_RECEIVABLE',
  'PLATFORM_FEE',
  'TAX_DEDUCTION',
  'SETTLEMENT_OUTFLOW',
]);
export const inquiryTypeEnum = pgEnum('inquiry_type', ['BUILDER', 'DEALER', 'FREELANCER', 'GENERAL']);
export const inquiryStatusEnum = pgEnum('inquiry_status', [
  'NEW',
  'CONTACTED',
  'CONVERTED',
  'CLOSED',
]);
export const grievanceCategoryEnum = pgEnum('grievance_category', [
  'DATA_PRIVACY',
  'CONSENT_WITHDRAWAL',
  'COMMISSION',
  'BOOKING',
  'RERA_DISCLOSURE',
  'OTHER',
]);
export const dataRightsRequestTypeEnum = pgEnum('data_rights_request_type', [
  'ERASURE',
  'CORRECTION',
  'CONSENT_WITHDRAWAL',
]);
export const dataRightsRequestStatusEnum = pgEnum('data_rights_request_status', [
  'PENDING',
  'IN_REVIEW',
  'COMPLETED',
  'REJECTED',
]);
export const ticketStatusEnum = pgEnum('ticket_status', [
  'OPEN',
  'IN_PROGRESS',
  'RESOLVED',
  'CLOSED',
]);
export const notificationChannelEnum = pgEnum('notification_channel', [
  'IN_APP',
  'EMAIL',
  'SMS',
  'WHATSAPP',
]);
export const notificationStatusEnum = pgEnum('notification_status', [
  'QUEUED',
  'SENT',
  'FAILED',
  'READ',
]);

// =============================================================================
// 1. EXTENSIBLE TAXONOMY & GEOGRAPHY
// =============================================================================

export const languages = pgTable('languages', {
  code: varchar('code', { length: 10 }).primaryKey(),
  name: varchar('name', { length: 60 }).notNull(),
  isActive: boolean('is_active').notNull().default(false),
  displayOrder: integer('display_order').notNull().default(0),
});

export const states = pgTable('states', {
  code: char('code', { length: 2 }).primaryKey(),
  name: varchar('name', { length: 80 }).notNull().unique(),
  reraAuthorityName: varchar('rera_authority_name', { length: 160 }).notNull(),
  reraPortalUrl: text('rera_portal_url').notNull(),
  requiresQrOnAds: boolean('requires_qr_on_ads').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
});

export const regions = pgTable('regions', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: varchar('slug', { length: 60 }).notNull().unique(),
  name: varchar('name', { length: 100 }).notNull(),
  isActive: boolean('is_active').notNull().default(true),
  displayOrder: integer('display_order').notNull().default(0),
});

export const cities = pgTable(
  'cities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    regionId: uuid('region_id')
      .notNull()
      .references(() => regions.id),
    stateCode: char('state_code', { length: 2 })
      .notNull()
      .references(() => states.code),
    slug: varchar('slug', { length: 80 }).notNull().unique(),
    name: varchar('name', { length: 100 }).notNull(),
    isHub: boolean('is_hub').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    displayOrder: integer('display_order').notNull().default(0),
  },
  (table) => [index('idx_cities_region').on(table.regionId), index('idx_cities_state').on(table.stateCode)],
);

export const propertyCategories = pgTable('property_categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: varchar('slug', { length: 60 }).notNull().unique(),
  name: varchar('name', { length: 100 }).notNull(),
  description: text('description'),
  isActive: boolean('is_active').notNull().default(true),
  displayOrder: integer('display_order').notNull().default(0),
});

// =============================================================================
// 2. IDENTITY, AUTH, MFA & COMPLIANCE DOCUMENTS
// =============================================================================

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: citext('email').unique(),
    phoneE164: varchar('phone_e164', { length: 16 }).notNull().unique(),
    fullName: varchar('full_name', { length: 160 }).notNull(),
    passwordHash: text('password_hash'),
    role: userRoleEnum('role').notNull(),
    status: userStatusEnum('status').notNull().default('PENDING_VERIFICATION'),
    totpSecretEncrypted: text('totp_secret_encrypted'),
    totpEnabled: boolean('totp_enabled').notNull().default(false),
    preferredLanguage: varchar('preferred_language', { length: 10 })
      .notNull()
      .default('en')
      .references(() => languages.code),
    lastLoginAt: timestamptz('last_login_at'),
    emailVerifiedAt: timestamptz('email_verified_at'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [check('chk_users_phone_e164', sql`${table.phoneE164} ~ '^\\+[1-9][0-9]{7,14}$'`)],
);

export const refreshSessions = pgTable(
  'refresh_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: char('token_hash', { length: 64 }).notNull().unique(),
    userAgent: text('user_agent'),
    ipAddress: inet('ip_address'),
    expiresAt: timestamptz('expires_at').notNull(),
    revokedAt: timestamptz('revoked_at'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('idx_refresh_sessions_user')
      .on(table.userId)
      .where(sql`${table.revokedAt} IS NULL`),
  ],
);

export const otpChallenges = pgTable(
  'otp_challenges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    purpose: otpPurposeEnum('purpose').notNull(),
    channel: varchar('channel', { length: 10 }).notNull().default('PHONE'),
    phoneE164: varchar('phone_e164', { length: 16 }),
    email: citext('email'),
    codeHash: char('code_hash', { length: 64 }).notNull(),
    contextRefType: varchar('context_ref_type', { length: 40 }),
    contextRefId: uuid('context_ref_id'),
    attemptsCount: integer('attempts_count').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    expiresAt: timestamptz('expires_at').notNull(),
    verifiedAt: timestamptz('verified_at'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    check('chk_otp_channel', sql`${table.channel} IN ('PHONE', 'EMAIL')`),
    check(
      'chk_otp_channel_identity',
      sql`(${table.channel} = 'PHONE' AND ${table.phoneE164} IS NOT NULL AND ${table.phoneE164} ~ '^\\+[1-9][0-9]{7,14}$' AND ${table.email} IS NULL) OR (${table.channel} = 'EMAIL' AND ${table.email} IS NOT NULL AND ${table.phoneE164} IS NULL)`,
    ),
    check(
      'chk_otp_buyer_consent_channel',
      sql`${table.purpose} <> 'BUYER_CONSENT' OR ${table.channel} = 'PHONE'`,
    ),
    check(
      'chk_otp_attempts',
      sql`${table.attemptsCount} >= 0 AND ${table.attemptsCount} <= ${table.maxAttempts}`,
    ),
    index('idx_otp_lookup')
      .on(table.phoneE164, table.purpose, table.expiresAt.desc())
      .where(sql`${table.verifiedAt} IS NULL`),
    index('idx_otp_challenges_email_lookup')
      .on(table.email, table.purpose, table.createdAt.desc())
      .where(sql`${table.channel} = 'EMAIL'`),
  ],
);

export const complianceDocuments = pgTable(
  'compliance_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerType: documentOwnerTypeEnum('owner_type').notNull(),
    ownerId: uuid('owner_id').notNull(),
    docType: varchar('doc_type', { length: 60 }).notNull(),
    stateCode: char('state_code', { length: 2 }).references(() => states.code),
    docNumber: varchar('doc_number', { length: 140 }),
    storageKey: text('storage_key').notNull(),
    originalFilename: varchar('original_filename', { length: 255 }).notNull(),
    mimeType: varchar('mime_type', { length: 100 }).notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'bigint' }).notNull(),
    expiresOn: date('expires_on', { mode: 'string' }),
    verificationStatus: verificationStatusEnum('verification_status')
      .notNull()
      .default('PENDING_REVIEW'),
    uploadedByUserId: uuid('uploaded_by_user_id')
      .notNull()
      .references(() => users.id),
    verifiedByUserId: uuid('verified_by_user_id').references(() => users.id),
    verifiedAt: timestamptz('verified_at'),
    rejectionReason: text('rejection_reason'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    check('chk_docs_size_positive', sql`${table.sizeBytes} > 0`),
    index('idx_docs_owner').on(table.ownerType, table.ownerId),
    index('idx_docs_expiry')
      .on(table.expiresOn)
      .where(sql`${table.expiresOn} IS NOT NULL AND ${table.verificationStatus} = 'APPROVED'`),
  ],
);

// =============================================================================
// 3. PARTNER PROFILES, AGENCIES & BUILDERS
// =============================================================================

export const partnerProfiles = pgTable(
  'partner_profiles',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    partnerKind: partnerKindEnum('partner_kind').notNull(),
    yearsExperience: smallint('years_experience'),
    primaryCityId: uuid('primary_city_id').references(() => cities.id),
    reraAgentNumber: varchar('rera_agent_number', { length: 140 }),
    reraStateCode: char('rera_state_code', { length: 2 }).references(() => states.code),
    reraValidUntil: date('rera_valid_until', { mode: 'string' }),
    panLast4: char('pan_last4', { length: 4 }),
    panHash: char('pan_hash', { length: 64 }),
    kycStatus: verificationStatusEnum('kyc_status').notNull().default('NOT_SUBMITTED'),
    kycReviewedByUserId: uuid('kyc_reviewed_by_user_id').references(() => users.id),
    kycReviewedAt: timestamptz('kyc_reviewed_at'),
    kycRejectionReason: text('kyc_rejection_reason'),
    payoutAccountHolder: varchar('payout_account_holder', { length: 160 }),
    payoutAccountLast4: char('payout_account_last4', { length: 4 }),
    payoutIfsc: varchar('payout_ifsc', { length: 11 }),
    payoutBankDetailsEncrypted: text('payout_bank_details_encrypted'),
    currentTierCache: partnerTierCodeEnum('current_tier_cache').notNull().default('STANDARD'),
    tierCacheUpdatedAt: timestamptz('tier_cache_updated_at'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_partner_years_experience',
      sql`${table.yearsExperience} IS NULL OR ${table.yearsExperience} >= 0`,
    ),
    index('idx_partner_kyc_status').on(table.kycStatus),
  ],
);

export const agencies = pgTable('agencies', {
  id: uuid('id').primaryKey().defaultRandom(),
  legalName: varchar('legal_name', { length: 200 }).notNull(),
  displayName: varchar('display_name', { length: 160 }).notNull(),
  ownerUserId: uuid('owner_user_id')
    .notNull()
    .references(() => users.id),
  gstin: varchar('gstin', { length: 15 }),
  panLast4: char('pan_last4', { length: 4 }),
  panHash: char('pan_hash', { length: 64 }),
  reraAgentNumber: varchar('rera_agent_number', { length: 140 }),
  reraStateCode: char('rera_state_code', { length: 2 }).references(() => states.code),
  reraValidUntil: date('rera_valid_until', { mode: 'string' }),
  verificationStatus: verificationStatusEnum('verification_status')
    .notNull()
    .default('PENDING_REVIEW'),
  verifiedByUserId: uuid('verified_by_user_id').references(() => users.id),
  verifiedAt: timestamptz('verified_at'),
  rejectionReason: text('rejection_reason'),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});

export const agencyMemberships = pgTable(
  'agency_memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    agencyId: uuid('agency_id')
      .notNull()
      .references(() => agencies.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    memberRole: agencyMemberRoleEnum('member_role').notNull().default('ASSOCIATE'),
    internalSplitBps: integer('internal_split_bps').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    joinedAt: timestamptz('joined_at').notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_agency_split_bps',
      sql`${table.internalSplitBps} BETWEEN 0 AND 10000`,
    ),
    uniqueIndex('uq_agency_members_agency_user').on(table.agencyId, table.userId),
    index('idx_agency_members_user')
      .on(table.userId)
      .where(sql`${table.isActive} = true`),
  ],
);

export const builders = pgTable(
  'builders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    legalName: varchar('legal_name', { length: 220 }).notNull(),
    brandName: varchar('brand_name', { length: 160 }).notNull(),
    cinOrLlpin: varchar('cin_or_llpin', { length: 32 }),
    gstin: varchar('gstin', { length: 15 }),
    panLast4: char('pan_last4', { length: 4 }),
    panHash: char('pan_hash', { length: 64 }),
    authorizedSignatoryName: varchar('authorized_signatory_name', { length: 160 }).notNull(),
    authorizedSignatoryEmail: citext('authorized_signatory_email').notNull(),
    registeredAddress: text('registered_address').notNull(),
    hqCityId: uuid('hq_city_id').references(() => cities.id),
    verificationStatus: verificationStatusEnum('verification_status')
      .notNull()
      .default('PENDING_REVIEW'),
    agreementDocId: uuid('agreement_doc_id').references(() => complianceDocuments.id),
    agreementSignedAt: timestamptz('agreement_signed_at'),
    verifiedByUserId: uuid('verified_by_user_id').references(() => users.id),
    verifiedAt: timestamptz('verified_at'),
    rejectionReason: text('rejection_reason'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [index('idx_builders_status').on(table.verificationStatus)],
);

export const builderMembers = pgTable(
  'builder_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    builderId: uuid('builder_id')
      .notNull()
      .references(() => builders.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    memberRole: builderMemberRoleEnum('member_role').notNull().default('SALES_MANAGER'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_builder_members_builder_user').on(table.builderId, table.userId),
    index('idx_builder_members_user')
      .on(table.userId)
      .where(sql`${table.isActive} = true`),
  ],
);

// =============================================================================
// 4. PROJECTS, INVENTORY & VERSIONED COMMISSION MANDATES
// =============================================================================

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: varchar('slug', { length: 180 }).notNull().unique(),
    builderId: uuid('builder_id')
      .notNull()
      .references(() => builders.id),
    cityId: uuid('city_id')
      .notNull()
      .references(() => cities.id),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => propertyCategories.id),
    title: varchar('title', { length: 220 }).notNull(),
    locality: varchar('locality', { length: 180 }).notNull(),
    description: text('description').notNull(),
    approvalStatus: projectApprovalStatusEnum('approval_status').notNull().default('DRAFT'),
    isFeatured: boolean('is_featured').notNull().default(false),
    featuredUntil: timestamptz('featured_until'),
    possessionStatus: possessionStatusEnum('possession_status').notNull(),
    expectedPossessionDate: date('expected_possession_date', { mode: 'string' }),
    priceMinPaise: paise('price_min_paise').notNull(),
    priceMaxPaise: paise('price_max_paise').notNull(),
    priceCurrency: char('price_currency', { length: 3 }).notNull().default('INR'),
    isReraExempt: boolean('is_rera_exempt').notNull().default(false),
    reraExemptionReason: text('rera_exemption_reason'),
    reraRegistrationNumber: varchar('rera_registration_number', { length: 160 }),
    reraShortCode: varchar('rera_short_code', { length: 80 }),
    reraAuthorityName: varchar('rera_authority_name', { length: 160 }),
    reraPortalUrl: text('rera_portal_url'),
    reraQrStorageKey: text('rera_qr_storage_key'),
    reraValidUntil: date('rera_valid_until', { mode: 'string' }),
    primaryImageStorageKey: text('primary_image_storage_key'),
    inventoryUpdatedAt: timestamptz('inventory_updated_at'),
    submittedAt: timestamptz('submitted_at'),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    approvedAt: timestamptz('approved_at'),
    rejectionReason: text('rejection_reason'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    check('chk_project_price_min', sql`${table.priceMinPaise} >= 0`),
    check('chk_project_price_range', sql`${table.priceMaxPaise} >= ${table.priceMinPaise}`),
    check(
      'chk_project_rera_gate',
      sql`${table.approvalStatus} IN ('DRAFT', 'REJECTED', 'ARCHIVED')
        OR (${table.isReraExempt} = true AND ${table.reraExemptionReason} IS NOT NULL AND length(trim(${table.reraExemptionReason})) > 0)
        OR (${table.isReraExempt} = false AND ${table.reraRegistrationNumber} IS NOT NULL AND length(trim(${table.reraRegistrationNumber})) > 0)`,
    ),
    uniqueIndex('uq_projects_id_builder').on(table.id, table.builderId),
    index('idx_projects_public_filter')
      .on(table.approvalStatus, table.cityId, table.categoryId, table.priceMinPaise, table.priceMaxPaise)
      .where(sql`${table.approvalStatus} = 'LIVE'`),
    index('idx_projects_builder').on(table.builderId),
    index('idx_projects_featured')
      .on(table.isFeatured, table.featuredUntil)
      .where(sql`${table.approvalStatus} = 'LIVE' AND ${table.isFeatured} = true`),
  ],
);

export const projectUnits = pgTable(
  'project_units',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    unitLabel: varchar('unit_label', { length: 100 }).notNull(),
    carpetAreaSqft: numeric('carpet_area_sqft', { precision: 10, scale: 2 }),
    superAreaSqft: numeric('super_area_sqft', { precision: 10, scale: 2 }),
    basePricePaise: paise('base_price_paise').notNull(),
    totalUnits: integer('total_units').notNull().default(0),
    availableUnits: integer('available_units').notNull().default(0),
    availabilityStatus: availabilityStatusEnum('availability_status').notNull().default('AVAILABLE'),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    check('chk_units_base_price', sql`${table.basePricePaise} >= 0`),
    check('chk_units_carpet_area', sql`${table.carpetAreaSqft} IS NULL OR ${table.carpetAreaSqft} > 0`),
    check('chk_units_super_area', sql`${table.superAreaSqft} IS NULL OR ${table.superAreaSqft} > 0`),
    check('chk_units_total', sql`${table.totalUnits} >= 0`),
    check('chk_units_available_nonnegative', sql`${table.availableUnits} >= 0`),
    check('chk_units_available', sql`${table.availableUnits} <= ${table.totalUnits}`),
    index('idx_project_units_project').on(table.projectId),
  ],
);

export const projectMedia = pgTable(
  'project_media',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    mediaType: projectMediaTypeEnum('media_type').notNull(),
    title: varchar('title', { length: 160 }),
    storageKey: text('storage_key').notNull(),
    isPublic: boolean('is_public').notNull().default(false),
    isApproved: boolean('is_approved').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [index('idx_project_media_project').on(table.projectId, table.sortOrder)],
);

export const partnerSavedProjects = pgTable(
  'partner_saved_projects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    partnerUserId: uuid('partner_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_partner_saved_project').on(table.partnerUserId, table.projectId),
    index('idx_partner_saved_projects_user').on(table.partnerUserId, table.createdAt),
  ],
);

export const partnerTiersConfig = pgTable(
  'partner_tiers_config',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tierCode: partnerTierCodeEnum('tier_code').notNull(),
    minVerifiedBookings90d: integer('min_verified_bookings_90d').notNull(),
    platformRetentionBps: integer('platform_retention_bps').notNull(),
    rollingWindowDays: integer('rolling_window_days').notNull().default(90),
    isActive: boolean('is_active').notNull().default(true),
    effectiveFrom: timestamptz('effective_from').notNull().defaultNow(),
    effectiveTo: timestamptz('effective_to'),
    updatedByUserId: uuid('updated_by_user_id').references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    check('chk_tier_min_bookings', sql`${table.minVerifiedBookings90d} >= 0`),
    check(
      'chk_tier_retention_bps',
      sql`${table.platformRetentionBps} BETWEEN 0 AND 10000`,
    ),
    check('chk_tier_window_days', sql`${table.rollingWindowDays} > 0`),
    uniqueIndex('uq_active_tier_config')
      .on(table.tierCode)
      .where(sql`${table.isActive} = true AND ${table.effectiveTo} IS NULL`),
  ],
);

export const commissionMandates = pgTable(
  'commission_mandates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id),
    route: commissionRouteEnum('route').notNull(),
    versionNumber: integer('version_number').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    builderCommissionBps: integer('builder_commission_bps').notNull(),
    basePlatformRetentionBps: integer('base_platform_retention_bps').notNull(),
    tierDiscountsAllowed: boolean('tier_discounts_allowed').notNull().default(true),
    qualifyingEvent: text('qualifying_event').notNull(),
    paymentTimelineDays: integer('payment_timeline_days').notNull(),
    deductionsNote: text('deductions_note'),
    leadProtectionDays: integer('lead_protection_days').notNull().default(60),
    builderSlaHours: integer('builder_sla_hours').notNull().default(48),
    mandateDocId: uuid('mandate_doc_id').references(() => complianceDocuments.id),
    effectiveFrom: timestamptz('effective_from').notNull().defaultNow(),
    effectiveTo: timestamptz('effective_to'),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    check('chk_mandate_version', sql`${table.versionNumber} >= 1`),
    check(
      'chk_mandate_builder_commission_bps',
      sql`${table.builderCommissionBps} > 0 AND ${table.builderCommissionBps} <= 2500`,
    ),
    check(
      'chk_mandate_retention_bps',
      sql`${table.basePlatformRetentionBps} BETWEEN 0 AND 10000`,
    ),
    check('chk_mandate_payment_days', sql`${table.paymentTimelineDays} > 0`),
    check('chk_mandate_protection_days', sql`${table.leadProtectionDays} > 0`),
    check('chk_mandate_sla_hours', sql`${table.builderSlaHours} > 0`),
    check(
      'chk_direct_zero_retention',
      sql`(${table.route} = 'DIRECT' AND ${table.basePlatformRetentionBps} = 0 AND ${table.tierDiscountsAllowed} = false) OR ${table.route} = 'PLATFORM'`,
    ),
    uniqueIndex('uq_mandate_project_route_version').on(
      table.projectId,
      table.route,
      table.versionNumber,
    ),
    uniqueIndex('uq_active_mandate_per_project_route')
      .on(table.projectId, table.route)
      .where(sql`${table.isActive} = true AND ${table.effectiveTo} IS NULL`),
  ],
);

// =============================================================================
// 5. LEADS, BUYER CONSENT, IMMUTABLE SNAPSHOTS & DISPUTES
// =============================================================================

export const leads = pgTable(
  'leads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    leadCode: varchar('lead_code', { length: 32 })
      .notNull()
      .unique()
      .default(
        sql`'PNX-L-' || TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-' || LPAD(nextval('seq_lead_code')::TEXT, 6, '0')`,
      ),
    projectId: uuid('project_id').notNull(),
    builderId: uuid('builder_id').notNull(),
    partnerUserId: uuid('partner_user_id')
      .notNull()
      .references(() => users.id),
    agencyId: uuid('agency_id').references(() => agencies.id),
    commissionRoute: commissionRouteEnum('commission_route').notNull(),
    buyerFullName: varchar('buyer_full_name', { length: 160 }).notNull(),
    buyerPhoneE164: varchar('buyer_phone_e164', { length: 16 }).notNull(),
    buyerPhoneHash: char('buyer_phone_hash', { length: 64 }).notNull(),
    buyerEmail: citext('buyer_email'),
    buyerNotes: text('buyer_notes'),
    isSameBuilderExistingLead: boolean('is_same_builder_existing_lead').notNull().default(false),
    status: leadStatusEnum('status').notNull().default('SUBMITTED'),
    submittedAt: timestamptz('submitted_at').notNull().defaultNow(),
    slaDueAt: timestamptz('sla_due_at').notNull(),
    builderRespondedAt: timestamptz('builder_responded_at'),
    builderRejectionReason: text('builder_rejection_reason'),
    protectionExpiresAt: timestamptz('protection_expires_at'),
    closedAt: timestamptz('closed_at'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'fk_lead_project_builder',
      columns: [table.projectId, table.builderId],
      foreignColumns: [projects.id, projects.builderId],
    }),
    check('chk_lead_phone_e164', sql`${table.buyerPhoneE164} ~ '^\\+[1-9][0-9]{7,14}$'`),
    check(
      'chk_lead_rejection_reason',
      sql`${table.status} <> 'REJECTED' OR (${table.builderRejectionReason} IS NOT NULL AND length(trim(${table.builderRejectionReason})) > 0)`,
    ),
    uniqueIndex('uq_lead_identity_snapshot').on(
      table.id,
      table.projectId,
      table.builderId,
      table.partnerUserId,
    ),
    uniqueIndex('uq_active_lead_per_project_buyer')
      .on(table.projectId, table.buyerPhoneHash)
      .where(
        sql`${table.status} IN ('SUBMITTED', 'ACCEPTED', 'SITE_VISIT', 'NEGOTIATION', 'BOOKED', 'DISPUTED')`,
      ),
    index('idx_leads_builder_inbox').on(table.builderId, table.status, table.slaDueAt),
    index('idx_leads_partner').on(table.partnerUserId, table.status, table.submittedAt.desc()),
    index('idx_leads_same_builder_check').on(table.builderId, table.buyerPhoneHash),
    index('idx_leads_protection_expiry')
      .on(table.protectionExpiresAt)
      .where(sql`${table.status} IN ('ACCEPTED', 'SITE_VISIT', 'NEGOTIATION')`),
  ],
);

export const buyerConsents = pgTable('buyer_consents', {
  id: uuid('id').primaryKey().defaultRandom(),
  leadId: uuid('lead_id')
    .notNull()
    .unique()
    .references(() => leads.id),
  otpChallengeId: uuid('otp_challenge_id')
    .notNull()
    .unique()
    .references(() => otpChallenges.id),
  buyerPhoneHash: char('buyer_phone_hash', { length: 64 }).notNull(),
  consentVersion: varchar('consent_version', { length: 24 }).notNull(),
  purposeTextSnapshot: text('purpose_text_snapshot').notNull(),
  noticeLanguage: varchar('notice_language', { length: 10 })
    .notNull()
    .default('en')
    .references(() => languages.code),
  verifiedVia: consentChannelEnum('verified_via').notNull(),
  consentedAt: timestamptz('consented_at').notNull(),
  ipAddress: inet('ip_address'),
  withdrawnAt: timestamptz('withdrawn_at'),
});

export const leadCommercialTerms = pgTable('lead_commercial_terms', {
  id: uuid('id').primaryKey().defaultRandom(),
  leadId: uuid('lead_id')
    .notNull()
    .unique()
    .references(() => leads.id),
  mandateId: uuid('mandate_id')
    .notNull()
    .references(() => commissionMandates.id),
  mandateVersionNumber: integer('mandate_version_number').notNull(),
  commissionRoute: commissionRouteEnum('commission_route').notNull(),
  builderCommissionBps: integer('builder_commission_bps').notNull(),
  basePlatformRetentionBps: integer('base_platform_retention_bps').notNull(),
  tierDiscountsAllowed: boolean('tier_discounts_allowed').notNull(),
  qualifyingEventSnapshot: text('qualifying_event_snapshot').notNull(),
  paymentTimelineDays: integer('payment_timeline_days').notNull(),
  deductionsNoteSnapshot: text('deductions_note_snapshot'),
  leadProtectionDays: integer('lead_protection_days').notNull(),
  builderSlaHours: integer('builder_sla_hours').notNull(),
  snapshottedAt: timestamptz('snapshotted_at').notNull().defaultNow(),
});

export const leadStatusHistory = pgTable(
  'lead_status_history',
  {
    id: bigint('id', { mode: 'bigint' }).generatedAlwaysAsIdentity().primaryKey(),
    leadId: uuid('lead_id')
      .notNull()
      .references(() => leads.id),
    fromStatus: leadStatusEnum('from_status'),
    toStatus: leadStatusEnum('to_status').notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    actorRole: userRoleEnum('actor_role'),
    reason: text('reason'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [index('idx_lead_status_history_lead').on(table.leadId, table.createdAt)],
);

export const leadDisputes = pgTable(
  'lead_disputes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    disputeCode: varchar('dispute_code', { length: 32 })
      .notNull()
      .unique()
      .default(
        sql`'PNX-D-' || TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-' || LPAD(nextval('seq_dispute_code')::TEXT, 6, '0')`,
      ),
    leadId: uuid('lead_id')
      .notNull()
      .references(() => leads.id),
    raisedByUserId: uuid('raised_by_user_id')
      .notNull()
      .references(() => users.id),
    competingLeadId: uuid('competing_lead_id').references((): AnyPgColumn => leads.id),
    category: disputeCategoryEnum('category').notNull(),
    description: text('description').notNull(),
    evidenceStorageKeys: jsonb('evidence_storage_keys')
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    status: disputeStatusEnum('status').notNull().default('OPEN'),
    assignedAdminId: uuid('assigned_admin_id').references(() => users.id),
    resolutionNote: text('resolution_note'),
    resolvedAt: timestamptz('resolved_at'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [index('idx_disputes_status').on(table.status, table.createdAt)],
);

// =============================================================================
// 6. BOOKINGS, TIER LOCK & APPEND-ONLY COMMISSION LEDGER
// =============================================================================

export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingCode: varchar('booking_code', { length: 32 })
      .notNull()
      .unique()
      .default(
        sql`'PNX-B-' || TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-' || LPAD(nextval('seq_booking_code')::TEXT, 6, '0')`,
      ),
    leadId: uuid('lead_id')
      .notNull()
      .unique()
      .references(() => leads.id),
    projectId: uuid('project_id').notNull(),
    builderId: uuid('builder_id').notNull(),
    partnerUserId: uuid('partner_user_id').notNull(),
    agencyId: uuid('agency_id').references(() => agencies.id),
    unitIdentifier: varchar('unit_identifier', { length: 120 }).notNull(),
    saleValuePaise: paise('sale_value_paise').notNull(),
    bookingAmountPaise: paise('booking_amount_paise'),
    bookingDate: date('booking_date', { mode: 'string' }).notNull(),
    evidenceStorageKey: text('evidence_storage_key'),
    status: bookingStatusEnum('status').notNull().default('SUBMITTED'),
    verifiedByUserId: uuid('verified_by_user_id').references(() => users.id),
    verifiedAt: timestamptz('verified_at'),
    cancellationReason: text('cancellation_reason'),
    cancelledAt: timestamptz('cancelled_at'),
    lockedCommissionRoute: commissionRouteEnum('locked_commission_route'),
    lockedBuilderCommissionBps: integer('locked_builder_commission_bps'),
    lockedPartnerTier: partnerTierCodeEnum('locked_partner_tier'),
    lockedRollingBookingsCount: integer('locked_rolling_bookings_count'),
    lockedPlatformRetentionBps: integer('locked_platform_retention_bps'),
    lockedGrossCommissionPaise: paise('locked_gross_commission_paise'),
    lockedPlatformSharePaise: paise('locked_platform_share_paise'),
    lockedPartnerGrossSharePaise: paise('locked_partner_gross_share_paise'),
    tierLockedAt: timestamptz('tier_locked_at'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'fk_booking_lead_consistency',
      columns: [table.leadId, table.projectId, table.builderId, table.partnerUserId],
      foreignColumns: [leads.id, leads.projectId, leads.builderId, leads.partnerUserId],
    }),
    check('chk_booking_sale_value', sql`${table.saleValuePaise} > 0`),
    check(
      'chk_booking_amount',
      sql`${table.bookingAmountPaise} IS NULL OR ${table.bookingAmountPaise} >= 0`,
    ),
    check(
      'chk_booking_locked_completeness',
      sql`${table.tierLockedAt} IS NULL OR (
        ${table.lockedCommissionRoute} IS NOT NULL AND
        ${table.lockedBuilderCommissionBps} IS NOT NULL AND
        ${table.lockedPartnerTier} IS NOT NULL AND
        ${table.lockedRollingBookingsCount} IS NOT NULL AND
        ${table.lockedPlatformRetentionBps} IS NOT NULL AND
        ${table.lockedGrossCommissionPaise} IS NOT NULL AND
        ${table.lockedPlatformSharePaise} IS NOT NULL AND
        ${table.lockedPartnerGrossSharePaise} IS NOT NULL AND
        ${table.lockedPlatformSharePaise} + ${table.lockedPartnerGrossSharePaise} = ${table.lockedGrossCommissionPaise}
      )`,
    ),
    index('idx_bookings_tier_window')
      .on(table.partnerUserId, table.verifiedAt.desc())
      .where(sql`${table.status} = 'VERIFIED' AND ${table.verifiedAt} IS NOT NULL`),
    index('idx_bookings_builder').on(table.builderId, table.status),
  ],
);

export const commissionLedgerEntries = pgTable(
  'commission_ledger_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entrySeq: bigint('entry_seq', { mode: 'bigint' }).generatedAlwaysAsIdentity().unique(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id),
    leadId: uuid('lead_id')
      .notNull()
      .references(() => leads.id),
    partnerUserId: uuid('partner_user_id')
      .notNull()
      .references(() => users.id),
    agencyId: uuid('agency_id').references(() => agencies.id),
    commissionRoute: commissionRouteEnum('commission_route').notNull(),
    entryType: ledgerEntryTypeEnum('entry_type').notNull(),
    bucket: ledgerBucketEnum('bucket').notNull(),
    amountPaise: paise('amount_paise').notNull(),
    reversesEntryId: uuid('reverses_entry_id').references((): AnyPgColumn => commissionLedgerEntries.id),
    reason: text('reason').notNull(),
    invoiceReference: varchar('invoice_reference', { length: 120 }),
    paymentUtrReference: varchar('payment_utr_reference', { length: 120 }),
    paymentEvidenceStorageKey: text('payment_evidence_storage_key'),
    idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull().unique(),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    check('chk_ledger_amount_nonzero', sql`${table.amountPaise} <> 0`),
    index('idx_ledger_partner').on(table.partnerUserId, table.entrySeq.desc()),
    index('idx_ledger_booking').on(table.bookingId, table.entrySeq),
    index('idx_ledger_entry_type').on(table.entryType, table.createdAt.desc()),
  ],
);

export const bookingPaymentProofs = pgTable(
  'booking_payment_proofs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id),
    submittedBy: uuid('submitted_by')
      .notNull()
      .references(() => users.id),
    amountPaise: paise('amount_paise').notNull(),
    paymentDate: date('payment_date', { mode: 'string' }).notNull(),
    paymentMode: varchar('payment_mode', { length: 40 }).notNull(),
    utrReference: varchar('utr_reference', { length: 120 }).notNull(),
    invoiceReference: varchar('invoice_reference', { length: 120 }).notNull(),
    evidenceStorageKey: text('evidence_storage_key').notNull(),
    status: bookingPaymentProofStatusEnum('status').notNull().default('PENDING'),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    reviewedAt: timestamptz('reviewed_at'),
    rejectionReason: text('rejection_reason'),
    settlementLedgerEntryId: uuid('settlement_ledger_entry_id').references(
      () => commissionLedgerEntries.id,
    ),
    idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull().unique(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    check('chk_payment_proof_amount_positive', sql`${table.amountPaise} > 0`),
    check(
      'chk_payment_proof_review_state',
      sql`(
        (${table.status} = 'PENDING' AND ${table.reviewedBy} IS NULL AND ${table.reviewedAt} IS NULL AND ${table.rejectionReason} IS NULL AND ${table.settlementLedgerEntryId} IS NULL)
        OR (${table.status} = 'APPROVED' AND ${table.reviewedBy} IS NOT NULL AND ${table.reviewedAt} IS NOT NULL AND ${table.rejectionReason} IS NULL AND ${table.settlementLedgerEntryId} IS NOT NULL)
        OR (${table.status} = 'REJECTED' AND ${table.reviewedBy} IS NOT NULL AND ${table.reviewedAt} IS NOT NULL AND ${table.rejectionReason} IS NOT NULL AND ${table.settlementLedgerEntryId} IS NULL)
      )`,
    ),
    uniqueIndex('uq_booking_payment_proof_utr_active')
      .on(sql`UPPER(BTRIM(${table.utrReference}))`)
      .where(sql`${table.status} <> 'REJECTED'`),
    index('idx_booking_payment_proofs_booking').on(table.bookingId, table.createdAt.desc()),
    index('idx_booking_payment_proofs_status').on(table.status, table.createdAt),
  ],
);

// Derived read-only view; balances are always SUM(amount_paise), never stored.
const ledgerAmount = commissionLedgerEntries.amountPaise;
const ledgerBucketCol = commissionLedgerEntries.bucket;
const ledgerEntryTypeCol = commissionLedgerEntries.entryType;

export const partnerCommissionSummaryView = pgView('v_partner_commission_summary').as((qb) =>
  qb
    .select({
      partnerUserId: commissionLedgerEntries.partnerUserId,
      estimatedRawPaise: sql<string>`COALESCE(SUM(${ledgerAmount}) FILTER (WHERE ${ledgerBucketCol} = 'PARTNER_RECEIVABLE' AND ${ledgerEntryTypeCol} = 'ESTIMATED'), 0)`.as(
        'estimated_raw_paise',
      ),
      underVerificationPaise: sql<string>`COALESCE(SUM(${ledgerAmount}) FILTER (WHERE ${ledgerBucketCol} = 'PARTNER_RECEIVABLE' AND ${ledgerEntryTypeCol} = 'UNDER_VERIFICATION'), 0)`.as(
        'under_verification_paise',
      ),
      approvedPaise: sql<string>`COALESCE(SUM(${ledgerAmount}) FILTER (WHERE ${ledgerBucketCol} = 'PARTNER_RECEIVABLE' AND ${ledgerEntryTypeCol} = 'APPROVED'), 0)`.as(
        'approved_paise',
      ),
      receivedFromBuilderPaise: sql<string>`COALESCE(SUM(${ledgerAmount}) FILTER (WHERE ${ledgerBucketCol} = 'PARTNER_RECEIVABLE' AND ${ledgerEntryTypeCol} = 'RECEIVED_FROM_BUILDER'), 0)`.as(
        'received_from_builder_paise',
      ),
      adjustmentsReversalsPaise: sql<string>`COALESCE(SUM(${ledgerAmount}) FILTER (WHERE ${ledgerBucketCol} = 'PARTNER_RECEIVABLE' AND ${ledgerEntryTypeCol} IN ('ADJUSTMENT', 'CANCELLATION', 'REVERSAL')), 0)`.as(
        'adjustments_reversals_paise',
      ),
      taxDeductionsPaise: sql<string>`COALESCE(SUM(${ledgerAmount}) FILTER (WHERE ${ledgerBucketCol} = 'TAX_DEDUCTION'), 0)`.as(
        'tax_deductions_paise',
      ),
      paidOutPaise: sql<string>`COALESCE(ABS(SUM(${ledgerAmount}) FILTER (WHERE ${ledgerBucketCol} = 'SETTLEMENT_OUTFLOW' AND ${ledgerEntryTypeCol} = 'PAID_TO_PARTNER')), 0)`.as(
        'paid_out_paise',
      ),
      netOpenBalancePaise: sql<string>`COALESCE(SUM(${ledgerAmount}) FILTER (WHERE ${ledgerBucketCol} IN ('PARTNER_RECEIVABLE', 'TAX_DEDUCTION', 'SETTLEMENT_OUTFLOW')), 0)`.as(
        'net_open_balance_paise',
      ),
    })
    .from(commissionLedgerEntries)
    .groupBy(commissionLedgerEntries.partnerUserId),
);

// =============================================================================
// 7. PUBLIC INQUIRIES, SUPPORT, NOTIFICATIONS & AUDIT LOGS
// =============================================================================

export const partnershipInquiries = pgTable(
  'partnership_inquiries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    inquiryType: inquiryTypeEnum('inquiry_type').notNull(),
    fullName: varchar('full_name', { length: 160 }).notNull(),
    companyName: varchar('company_name', { length: 200 }),
    phoneE164: varchar('phone_e164', { length: 16 }).notNull(),
    email: citext('email'),
    cityName: varchar('city_name', { length: 100 }),
    message: text('message'),
    status: inquiryStatusEnum('status').notNull().default('NEW'),
    assignedToUserId: uuid('assigned_to_user_id').references(() => users.id),
    grievanceCategory: grievanceCategoryEnum('grievance_category'),
    grievanceTicketCode: varchar('grievance_ticket_code', { length: 32 }),
    grievanceSlaDueAt: timestamptz('grievance_sla_due_at'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_inquiry_grievance_ticket_code')
      .on(table.grievanceTicketCode)
      .where(sql`${table.grievanceTicketCode} IS NOT NULL`),
    index('idx_inquiries_grievance_category')
      .on(table.grievanceCategory, table.createdAt.desc())
      .where(sql`${table.grievanceCategory} IS NOT NULL`),
  ],
);

export const dataRightsRequests = pgTable(
  'data_rights_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requesterUserId: uuid('requester_user_id')
      .notNull()
      .references(() => users.id),
    requesterRole: userRoleEnum('requester_role').notNull(),
    leadId: uuid('lead_id').references(() => leads.id),
    requestType: dataRightsRequestTypeEnum('request_type').notNull(),
    status: dataRightsRequestStatusEnum('status').notNull().default('PENDING'),
    notes: text('notes').notNull(),
    resolutionNotes: text('resolution_notes'),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id),
    reviewedAt: timestamptz('reviewed_at'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('idx_data_rights_requests_requester').on(table.requesterUserId, table.createdAt.desc()),
    index('idx_data_rights_requests_status').on(table.status, table.createdAt),
    index('idx_data_rights_requests_type').on(table.requestType, table.createdAt.desc()),
  ],
);

export const supportTickets = pgTable('support_tickets', {
  id: uuid('id').primaryKey().defaultRandom(),
  ticketCode: varchar('ticket_code', { length: 32 })
    .notNull()
    .unique()
    .default(
      sql`'PNX-T-' || TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-' || LPAD(nextval('seq_ticket_code')::TEXT, 6, '0')`,
    ),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id),
  subject: varchar('subject', { length: 200 }).notNull(),
  category: varchar('category', { length: 60 }).notNull(),
  description: text('description').notNull(),
  status: ticketStatusEnum('status').notNull().default('OPEN'),
  assignedAdminId: uuid('assigned_admin_id').references(() => users.id),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channel: notificationChannelEnum('channel').notNull(),
    templateKey: varchar('template_key', { length: 80 }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    body: text('body').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    status: notificationStatusEnum('status').notNull().default('QUEUED'),
    sentAt: timestamptz('sent_at'),
    readAt: timestamptz('read_at'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('idx_notifications_user_unread')
      .on(table.userId, table.createdAt.desc())
      .where(sql`${table.readAt} IS NULL`),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: bigint('id', { mode: 'bigint' }).generatedAlwaysAsIdentity().primaryKey(),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    actorRole: varchar('actor_role', { length: 40 }),
    action: varchar('action', { length: 100 }).notNull(),
    entityType: varchar('entity_type', { length: 60 }).notNull(),
    entityId: text('entity_id').notNull(),
    beforeJson: jsonb('before_json').$type<Record<string, unknown> | null>(),
    afterJson: jsonb('after_json').$type<Record<string, unknown> | null>(),
    requestId: varchar('request_id', { length: 64 }),
    ipAddress: inet('ip_address'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('idx_audit_entity').on(table.entityType, table.entityId, table.createdAt.desc()),
    index('idx_audit_actor').on(table.actorUserId, table.createdAt.desc()),
  ],
);

export const rateLimitBuckets = pgTable(
  'rate_limit_buckets',
  {
    bucketKey: text('bucket_key').primaryKey(),
    hitCount: integer('hit_count').notNull().default(1),
    expiresAt: timestamptz('expires_at').notNull(),
    blockedUntil: timestamptz('blocked_until'),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [index('idx_rate_limit_buckets_expires').on(table.expiresAt)],
);

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
export type RefreshSessionRow = typeof refreshSessions.$inferSelect;
export type OtpChallengeRow = typeof otpChallenges.$inferSelect;
export type PartnerProfileRow = typeof partnerProfiles.$inferSelect;
export type AuditLogInsert = typeof auditLogs.$inferInsert;
