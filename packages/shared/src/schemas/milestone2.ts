import { z } from 'zod';
import { GRIEVANCE_CATEGORIES, INQUIRY_STATUSES } from '../enums.js';
import { e164PhoneSchema, uuidSchema } from './common.js';

export const POSSESSION_STATUSES = [
  'NEW_LAUNCH',
  'UNDER_CONSTRUCTION',
  'READY_TO_MOVE',
] as const;
export type PossessionStatus = (typeof POSSESSION_STATUSES)[number];

export const PROJECT_APPROVAL_STATUSES = [
  'DRAFT',
  'PENDING_REVIEW',
  'LIVE',
  'PAUSED',
  'REJECTED',
  'ARCHIVED',
] as const;
export type ProjectApprovalStatus = (typeof PROJECT_APPROVAL_STATUSES)[number];

export const PROJECT_MEDIA_TYPES = ['IMAGE', 'BROCHURE', 'FLOOR_PLAN', 'VIDEO'] as const;
export type ProjectMediaType = (typeof PROJECT_MEDIA_TYPES)[number];

export const AVAILABILITY_STATUSES = ['AVAILABLE', 'LIMITED', 'SOLD_OUT'] as const;
export type AvailabilityStatus = (typeof AVAILABILITY_STATUSES)[number];

export const INQUIRY_TYPES = ['BUILDER', 'DEALER', 'FREELANCER', 'GENERAL'] as const;
export type InquiryType = (typeof INQUIRY_TYPES)[number];

export const DOCUMENT_OWNER_TYPES = [
  'USER',
  'AGENCY',
  'BUILDER',
  'PROJECT',
  'BOOKING',
  'DISPUTE',
] as const;
export type DocumentOwnerType = (typeof DOCUMENT_OWNER_TYPES)[number];

export const PARTNER_REVIEW_DECISIONS = [
  'APPROVE',
  'REJECT',
  'NEEDS_REUPLOAD',
  'SUSPEND',
] as const;
export type PartnerReviewDecision = (typeof PARTNER_REVIEW_DECISIONS)[number];

export const BUILDER_REVIEW_DECISIONS = ['APPROVE', 'REJECT', 'SUSPEND'] as const;
export type BuilderReviewDecision = (typeof BUILDER_REVIEW_DECISIONS)[number];

export const PROJECT_REVIEW_DECISIONS = ['APPROVE', 'REJECT', 'PAUSE', 'RESUME', 'ARCHIVE'] as const;
export type ProjectReviewDecision = (typeof PROJECT_REVIEW_DECISIONS)[number];

const dateOnlySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format');

export const paiseInputSchema = z
  .union([z.string().regex(/^\d+$/, 'Must be an integer paise string'), z.number().int().min(0)])
  .transform((value) => String(value))
  .refine((value) => {
    try {
      const parsed = BigInt(value);
      return parsed >= 0n && parsed <= 9_223_372_036_854_775_807n;
    } catch {
      return false;
    }
  }, 'Paise amount is out of range');

const optionalTrimmedString = (max: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().max(max).optional(),
  );

const optionalDateOnly = z.preprocess(
  (value) => (value === '' || value === undefined ? undefined : value),
  dateOnlySchema.nullable().optional(),
);

const optionalUuid = z.preprocess(
  (value) => (value === '' || value === undefined ? undefined : value),
  uuidSchema.optional(),
);

const emptyToUndefined = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value) => (value === '' || value === undefined ? undefined : value), schema.optional());

export const publicProjectsQuerySchema = z.strictObject({
  region: emptyToUndefined(z.string().trim().max(120)),
  city: emptyToUndefined(z.string().trim().max(120)),
  category: emptyToUndefined(z.string().trim().max(120)),
  possessionStatus: emptyToUndefined(z.enum(POSSESSION_STATUSES)),
  minPricePaise: emptyToUndefined(z.string().regex(/^\d+$/)),
  maxPricePaise: emptyToUndefined(z.string().regex(/^\d+$/)),
  search: emptyToUndefined(z.string().trim().max(200)),
  featured: emptyToUndefined(z.string().trim()),
  page: emptyToUndefined(z.coerce.number().int().min(1)),
  limit: emptyToUndefined(z.coerce.number().int().min(1).max(100)),
});
export type PublicProjectsQueryInput = z.infer<typeof publicProjectsQuerySchema>;

export const createInquirySchema = z
  .strictObject({
    inquiryType: z.enum(INQUIRY_TYPES),
    fullName: z.string().trim().min(2).max(160),
    companyName: z.preprocess(
      (value) => (value === '' || value === undefined ? undefined : value),
      z.string().trim().max(200).optional(),
    ),
    phone: e164PhoneSchema,
    email: z.preprocess(
      (value) => (value === '' || value === undefined ? undefined : value),
      z.email().max(320).optional(),
    ),
    cityName: z.preprocess(
      (value) => (value === '' || value === undefined ? undefined : value),
      z.string().trim().max(100).optional(),
    ),
    message: z.preprocess(
      (value) => (value === '' || value === undefined ? undefined : value),
      z.string().trim().max(4000).optional(),
    ),
    grievanceCategory: emptyToUndefined(z.enum(GRIEVANCE_CATEGORIES)),
  })
  .superRefine((value, ctx) => {
    if (value.grievanceCategory && value.inquiryType !== 'GENERAL') {
      ctx.addIssue({
        code: 'custom',
        path: ['grievanceCategory'],
        message: 'Grievance categories are only accepted on GENERAL inquiries.',
      });
    }
  });
export type CreateInquiryInput = z.infer<typeof createInquirySchema>;

export const updateInquirySchema = z.strictObject({
  status: z.enum(INQUIRY_STATUSES).optional(),
  assignedToUserId: z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    uuidSchema.nullable().optional(),
  ),
});
export type UpdateInquiryInput = z.infer<typeof updateInquirySchema>;

export const partnerProfilePatchSchema = z.strictObject({
  fullName: z.string().trim().min(2).max(160).optional(),
  email: z.preprocess(
    (value) => (value === '' || value === undefined ? null : value),
    z.email().max(320).nullable().optional(),
  ),
  yearsExperience: z.number().int().min(0).max(80).nullable().optional(),
  primaryCityId: uuidSchema.nullable().optional(),
  reraAgentNumber: z.string().trim().max(140).nullable().optional(),
  reraStateCode: z.string().trim().length(2).nullable().optional(),
  reraValidUntil: optionalDateOnly,
  payoutAccountHolder: z.string().trim().max(160).nullable().optional(),
  payoutAccountNumber: z.string().trim().min(6).max(34).nullable().optional(),
  payoutIfsc: z.string().trim().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Invalid IFSC code').nullable().optional(),
});
export type PartnerProfilePatchInput = z.infer<typeof partnerProfilePatchSchema>;

export const partnerKycSubmitSchema = z.strictObject({
  documents: z.array(uuidSchema).optional(),
});
export type PartnerKycSubmitInput = z.infer<typeof partnerKycSubmitSchema>;

export const builderProfilePatchSchema = z.strictObject({
  legalName: z.string().trim().min(2).max(220).optional(),
  brandName: z.string().trim().min(2).max(160).optional(),
  cinOrLlpin: z.string().trim().max(32).nullable().optional(),
  gstin: z.string().trim().max(15).nullable().optional(),
  authorizedSignatoryName: z.string().trim().min(2).max(160).optional(),
  authorizedSignatoryEmail: z.email().max(320).optional(),
  registeredAddress: z.string().trim().min(5).max(1000).optional(),
  hqCityId: uuidSchema.nullable().optional(),
});
export type BuilderProfilePatchInput = z.infer<typeof builderProfilePatchSchema>;

const projectBaseFields = {
  cityId: uuidSchema.optional(),
  categoryId: uuidSchema.optional(),
  title: z.string().trim().min(3).max(220).optional(),
  locality: z.string().trim().min(2).max(180).optional(),
  description: z.string().trim().min(10).max(20000).optional(),
  possessionStatus: z.enum(POSSESSION_STATUSES).optional(),
  expectedPossessionDate: optionalDateOnly,
  priceMinPaise: paiseInputSchema.optional(),
  priceMaxPaise: paiseInputSchema.optional(),
  isReraExempt: z.boolean().optional(),
  reraExemptionReason: z.string().trim().max(2000).nullable().optional(),
  reraRegistrationNumber: z.string().trim().max(160).nullable().optional(),
  reraShortCode: z.string().trim().max(80).nullable().optional(),
  reraValidUntil: optionalDateOnly,
};

export const projectCreateSchema = z.strictObject({
  cityId: uuidSchema,
  categoryId: uuidSchema,
  title: z.string().trim().min(3).max(220),
  locality: z.string().trim().min(2).max(180),
  description: z.string().trim().min(10).max(20000),
  possessionStatus: z.enum(POSSESSION_STATUSES),
  expectedPossessionDate: optionalDateOnly,
  priceMinPaise: paiseInputSchema,
  priceMaxPaise: paiseInputSchema,
  isReraExempt: z.boolean().default(false),
  reraExemptionReason: z.string().trim().max(2000).nullable().optional(),
  reraRegistrationNumber: z.string().trim().max(160).nullable().optional(),
  reraShortCode: z.string().trim().max(80).nullable().optional(),
  reraValidUntil: optionalDateOnly,
});
export type ProjectCreateInput = z.infer<typeof projectCreateSchema>;

export const projectPatchSchema = z.strictObject(projectBaseFields);
export type ProjectPatchInput = z.infer<typeof projectPatchSchema>;

export const unitCreateSchema = z.strictObject({
  unitLabel: z.string().trim().min(1).max(100),
  carpetAreaSqft: z.union([z.string(), z.number()]).nullable().optional(),
  superAreaSqft: z.union([z.string(), z.number()]).nullable().optional(),
  basePricePaise: paiseInputSchema,
  totalUnits: z.number().int().min(0),
  availableUnits: z.number().int().min(0),
  availabilityStatus: z.enum(AVAILABILITY_STATUSES).default('AVAILABLE'),
});
export type UnitCreateInput = z.infer<typeof unitCreateSchema>;

export const unitPatchSchema = z.strictObject({
  unitLabel: z.string().trim().min(1).max(100).optional(),
  carpetAreaSqft: z.union([z.string(), z.number()]).nullable().optional(),
  superAreaSqft: z.union([z.string(), z.number()]).nullable().optional(),
  basePricePaise: paiseInputSchema.optional(),
  totalUnits: z.number().int().min(0).optional(),
  availableUnits: z.number().int().min(0).optional(),
  availabilityStatus: z.enum(AVAILABILITY_STATUSES).optional(),
});
export type UnitPatchInput = z.infer<typeof unitPatchSchema>;

export const mediaAttachSchema = z.strictObject({
  mediaType: z.enum(PROJECT_MEDIA_TYPES),
  title: z.string().trim().max(160).optional(),
  storageKey: z.string().trim().min(1).max(512),
  isPublic: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(10000).optional(),
});
export type MediaAttachInput = z.infer<typeof mediaAttachSchema>;

export const mediaReviewSchema = z.strictObject({
  decision: z.enum(['APPROVE', 'REJECT']),
});
export type MediaReviewInput = z.infer<typeof mediaReviewSchema>;

export const mandateCreateSchema = z.strictObject({
  route: z.enum(['DIRECT', 'PLATFORM']),
  builderCommissionBps: z.number().int().min(1).max(2500),
  basePlatformRetentionBps: z.number().int().min(0).max(10000),
  tierDiscountsAllowed: z.boolean(),
  qualifyingEvent: z.string().trim().min(1).max(200),
  paymentTimelineDays: z.number().int().min(1).max(3650),
  deductionsNote: z.string().trim().max(4000).nullable().optional(),
  leadProtectionDays: z.number().int().min(1).max(3650).default(60),
  builderSlaHours: z.number().int().min(1).max(8760).default(48),
  mandateDocId: uuidSchema.nullable().optional(),
});
export type MandateCreateInput = z.infer<typeof mandateCreateSchema>;

export const partnerReviewSchema = z.strictObject({
  decision: z.enum(PARTNER_REVIEW_DECISIONS),
  reason: z.string().trim().max(2000).optional(),
});
export type PartnerReviewInput = z.infer<typeof partnerReviewSchema>;

export const builderReviewSchema = z.strictObject({
  decision: z.enum(BUILDER_REVIEW_DECISIONS),
  reason: z.string().trim().max(2000).optional(),
});
export type BuilderReviewInput = z.infer<typeof builderReviewSchema>;

export const projectReviewSchema = z.strictObject({
  decision: z.enum(PROJECT_REVIEW_DECISIONS),
  reason: z.string().trim().max(2000).optional(),
  approvePublicMediaIds: z.array(uuidSchema).optional(),
  rejectPublicMediaIds: z.array(uuidSchema).optional(),
  isFeatured: z.boolean().optional(),
  featuredUntil: z.string().datetime().nullable().optional(),
});
export type ProjectReviewInput = z.infer<typeof projectReviewSchema>;

export const documentRegisterSchema = z.strictObject({
  ownerType: z.enum(DOCUMENT_OWNER_TYPES),
  ownerId: uuidSchema,
  docType: z.string().trim().min(2).max(60),
  stateCode: z.string().trim().length(2).nullable().optional(),
  docNumber: z.string().trim().max(140).nullable().optional(),
  storageKey: z.string().trim().min(1).max(512),
  originalFilename: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(3).max(100),
  sizeBytes: z.number().int().min(1),
  expiresOn: optionalDateOnly,
});
export type DocumentRegisterInput = z.infer<typeof documentRegisterSchema>;

export interface PublicProjectUnitDto {
  id: string;
  unitLabel: string;
  carpetAreaSqft: string | null;
  superAreaSqft: string | null;
  basePricePaise: string;
  totalUnits: number;
  availableUnits: number;
  availabilityStatus: string;
}

export interface PublicProjectMediaDto {
  id: string;
  mediaType: string;
  title: string | null;
  url: string;
  sortOrder: number;
}

export interface PublicProjectListItemDto {
  id: string;
  slug: string;
  title: string;
  builderBrandName: string;
  city: string;
  state: string;
  category: string;
  locality: string;
  possessionStatus: string;
  expectedPossessionDate: string | null;
  priceMinPaise: string;
  priceMaxPaise: string;
  reraRegistrationNumber: string | null;
  reraShortCode: string | null;
  reraAuthorityName: string | null;
  reraPortalUrl: string | null;
  reraValidUntil: string | null;
  isReraExempt: boolean;
  isFeatured: boolean;
  primaryImageUrl: string | null;
  inventoryUpdatedAt: string | null;
}

export interface PublicProjectDetailDto extends PublicProjectListItemDto {
  description: string;
  requiresQrOnAds: boolean;
  reraQrUrl: string | null;
  units: PublicProjectUnitDto[];
  media: PublicProjectMediaDto[];
}
