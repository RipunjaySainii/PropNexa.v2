import { z } from 'zod';
import {
  COMMISSION_ROUTES,
  CONSENT_LANGUAGES,
  DISPUTE_CATEGORIES,
  DISPUTE_RESOLUTION_STATUSES,
  DISPUTE_STATUSES,
  LEAD_MILESTONE_STATUSES,
  LEAD_STATUSES,
  TICKET_STATUSES,
} from '../enums.js';
import { e164PhoneSchema, uuidSchema } from './common.js';

const emptyToUndefined = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    schema.optional(),
  );

const optionalEmail = z.preprocess(
  (value) => (value === '' || value === undefined ? undefined : value),
  z.email('Enter a valid email').max(320).optional(),
);

const optionalTrimmedString = (max: number) =>
  z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z.string().trim().max(max).optional(),
  );

export const consentOtpRequestSchema = z.strictObject({
  projectId: uuidSchema,
  buyerPhone: e164PhoneSchema,
  consentLanguage: z.enum(CONSENT_LANGUAGES).default('en'),
});
export type ConsentOtpRequestInput = z.infer<typeof consentOtpRequestSchema>;

export const createLeadSchema = z.strictObject({
  projectId: uuidSchema,
  commissionRoute: z.enum(COMMISSION_ROUTES),
  buyerFullName: z.string().trim().min(2, 'Buyer full name is required').max(160),
  buyerPhone: e164PhoneSchema,
  buyerEmail: optionalEmail,
  buyerNotes: optionalTrimmedString(2000),
  consentChallengeId: uuidSchema,
  consentOtpCode: z.string().regex(/^[0-9]{6}$/, 'OTP must be 6 digits'),
});
export type CreateLeadInput = z.infer<typeof createLeadSchema>;

export const leadListQuerySchema = z.strictObject({
  status: emptyToUndefined(z.enum(LEAD_STATUSES)),
  search: emptyToUndefined(z.string().trim().max(200)),
  page: emptyToUndefined(z.coerce.number().int().min(1)),
  limit: emptyToUndefined(z.coerce.number().int().min(1).max(100)),
});
export type LeadListQueryInput = z.infer<typeof leadListQuerySchema>;

export const adminLeadListQuerySchema = z.strictObject({
  status: emptyToUndefined(z.enum(LEAD_STATUSES)),
  route: emptyToUndefined(z.enum(COMMISSION_ROUTES)),
  search: emptyToUndefined(z.string().trim().max(200)),
  sameBuilder: emptyToUndefined(z.enum(['true', 'false'])),
  slaBreached: emptyToUndefined(z.enum(['true', 'false'])),
  page: emptyToUndefined(z.coerce.number().int().min(1)),
  limit: emptyToUndefined(z.coerce.number().int().min(1).max(100)),
});
export type AdminLeadListQueryInput = z.infer<typeof adminLeadListQuerySchema>;

export const rejectLeadSchema = z.strictObject({
  reason: z.string().trim().min(1, 'Rejection reason is required').max(2000),
});
export type RejectLeadInput = z.infer<typeof rejectLeadSchema>;

export const leadMilestoneSchema = z.strictObject({
  status: z.enum(LEAD_MILESTONE_STATUSES),
});
export type LeadMilestoneInput = z.infer<typeof leadMilestoneSchema>;

export const adminOverrideLeadSchema = z.strictObject({
  status: z.enum(LEAD_STATUSES),
  reason: z.string().trim().min(1, 'Override reason is required').max(2000),
});
export type AdminOverrideLeadInput = z.infer<typeof adminOverrideLeadSchema>;

export const disputeCreateSchema = z.strictObject({
  leadId: uuidSchema,
  competingLeadId: z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    uuidSchema.optional(),
  ),
  category: z.enum(DISPUTE_CATEGORIES),
  description: z.string().trim().min(5, 'Describe the dispute').max(5000),
  evidenceStorageKeys: z
    .array(z.string().trim().min(1).max(512))
    .max(5)
    .optional()
    .default([]),
});
export type DisputeCreateInput = z.infer<typeof disputeCreateSchema>;

export const disputeListQuerySchema = z.strictObject({
  status: emptyToUndefined(z.enum(DISPUTE_STATUSES)),
  category: emptyToUndefined(z.enum(DISPUTE_CATEGORIES)),
  page: emptyToUndefined(z.coerce.number().int().min(1)),
  limit: emptyToUndefined(z.coerce.number().int().min(1).max(100)),
});
export type DisputeListQueryInput = z.infer<typeof disputeListQuerySchema>;

export const disputeResolveSchema = z.strictObject({
  status: z.enum(DISPUTE_RESOLUTION_STATUSES),
  resolutionNote: z.string().trim().min(1, 'Resolution note is required').max(4000),
  leadStatus: z
    .enum(['ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED'])
    .optional(),
});
export type DisputeResolveInput = z.infer<typeof disputeResolveSchema>;

export const ticketCreateSchema = z.strictObject({
  subject: z.string().trim().min(3, 'Subject is required').max(200),
  category: z.string().trim().min(2).max(60),
  description: z.string().trim().min(5, 'Describe your request').max(5000),
});
export type TicketCreateInput = z.infer<typeof ticketCreateSchema>;

export const ticketListQuerySchema = z.strictObject({
  status: emptyToUndefined(z.enum(TICKET_STATUSES)),
  page: emptyToUndefined(z.coerce.number().int().min(1)),
  limit: emptyToUndefined(z.coerce.number().int().min(1).max(100)),
});
export type TicketListQueryInput = z.infer<typeof ticketListQuerySchema>;

export interface ConsentOtpResponse {
  challengeId: string;
  purposeTextSnapshot: string;
  consentVersion: string;
  expiresAt: string;
}

export interface LeadCommercialTermsDto {
  id: string;
  leadId: string;
  mandateId: string;
  mandateVersionNumber: number;
  commissionRoute: (typeof COMMISSION_ROUTES)[number];
  builderCommissionBps: number;
  basePlatformRetentionBps: number;
  tierDiscountsAllowed: boolean;
  qualifyingEventSnapshot: string;
  paymentTimelineDays: number;
  deductionsNoteSnapshot: string | null;
  leadProtectionDays: number;
  builderSlaHours: number;
  snapshottedAt: string;
}

export interface LeadHistoryEntryDto {
  id: string;
  fromStatus: (typeof LEAD_STATUSES)[number] | null;
  toStatus: (typeof LEAD_STATUSES)[number];
  actorUserId: string | null;
  actorRole: string | null;
  reason: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}
