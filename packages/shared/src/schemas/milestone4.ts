import { z } from 'zod';
import {
  BOOKING_PAYMENT_PROOF_STATUSES,
  BOOKING_STATUSES,
  COMMISSION_ROUTES,
  LEDGER_BUCKETS,
  LEDGER_ENTRY_TYPES,
  MANUAL_LEDGER_ENTRY_TYPES,
} from '../enums.js';
import { uuidSchema } from './common.js';

const emptyToUndefined = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    schema.optional(),
  );

const optionalTrimmedString = (max: number) =>
  z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z.string().trim().max(max).optional(),
  );

const dateOnlySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format');

const positivePaiseSchema = z
  .union([
    z.string().trim().regex(/^\d+$/, 'Must be an integer paise string'),
    z.number().int().safe().min(0),
  ])
  .transform((value) => String(value))
  .refine((value) => {
    try {
      const parsed = BigInt(value);
      return parsed > 0n && parsed <= 9_223_372_036_854_775_807n;
    } catch {
      return false;
    }
  }, 'Paise amount must be a positive integer');

const nonNegativePaiseSchema = z
  .union([
    z.string().trim().regex(/^\d+$/, 'Must be an integer paise string'),
    z.number().int().safe().min(0),
  ])
  .transform((value) => String(value))
  .refine((value) => {
    try {
      const parsed = BigInt(value);
      return parsed >= 0n && parsed <= 9_223_372_036_854_775_807n;
    } catch {
      return false;
    }
  }, 'Paise amount is out of range');

const signedPaiseSchema = z
  .union([
    z.string().trim().regex(/^-?\d+$/, 'Must be a signed integer paise string'),
    z.number().int().safe(),
  ])
  .transform((value) => String(value))
  .refine((value) => {
    try {
      const parsed = BigInt(value);
      return parsed !== 0n && parsed >= -9_223_372_036_854_775_808n && parsed <= 9_223_372_036_854_775_807n;
    } catch {
      return false;
    }
  }, 'Paise amount must be a non-zero BIGINT integer');

export const createBookingSchema = z.strictObject({
  leadId: uuidSchema,
  unitIdentifier: z.string().trim().min(1, 'Unit identifier is required').max(120),
  saleValuePaise: positivePaiseSchema,
  bookingAmountPaise: z.preprocess(
    (value) => (value === '' || value === null || value === undefined ? undefined : value),
    nonNegativePaiseSchema.optional(),
  ),
  bookingDate: dateOnlySchema,
  evidenceStorageKey: optionalTrimmedString(512),
});
export type CreateBookingInput = z.infer<typeof createBookingSchema>;

export const confirmPayableSchema = z.strictObject({
  paymentUtrReference: optionalTrimmedString(120),
  invoiceReference: optionalTrimmedString(120),
  evidenceStorageKey: optionalTrimmedString(512),
  note: optionalTrimmedString(2000),
});
export type ConfirmPayableInput = z.infer<typeof confirmPayableSchema>;

export const paymentProofSubmitSchema = z.strictObject({
  amountPaise: positivePaiseSchema,
  paymentDate: dateOnlySchema,
  paymentMode: z.string().trim().min(1, 'Payment mode is required').max(40),
  utrReference: z.string().trim().min(1, 'UTR reference is required').max(120),
  invoiceReference: z.string().trim().min(1, 'Invoice reference is required').max(120),
  idempotencyKey: z.string().trim().min(1, 'Idempotency key is required').max(128),
});
export type PaymentProofSubmitInput = z.infer<typeof paymentProofSubmitSchema>;

export const rejectPaymentProofSchema = z.strictObject({
  reason: z.string().trim().min(1, 'Rejection reason is required').max(2000),
});
export type RejectPaymentProofInput = z.infer<typeof rejectPaymentProofSchema>;

export const bookingPaymentProofListQuerySchema = z.strictObject({
  status: emptyToUndefined(z.enum(BOOKING_PAYMENT_PROOF_STATUSES)),
});
export type BookingPaymentProofListQueryInput = z.infer<
  typeof bookingPaymentProofListQuerySchema
>;

export const bookingListQuerySchema = z.strictObject({
  status: emptyToUndefined(z.enum(BOOKING_STATUSES)),
  search: emptyToUndefined(z.string().trim().max(200)),
  page: emptyToUndefined(z.coerce.number().int().min(1)),
  limit: emptyToUndefined(z.coerce.number().int().min(1).max(100)),
});
export type BookingListQueryInput = z.infer<typeof bookingListQuerySchema>;

export const adminBookingListQuerySchema = z.strictObject({
  status: emptyToUndefined(z.enum(BOOKING_STATUSES)),
  builderId: emptyToUndefined(uuidSchema),
  partnerUserId: emptyToUndefined(uuidSchema),
  search: emptyToUndefined(z.string().trim().max(200)),
  page: emptyToUndefined(z.coerce.number().int().min(1)),
  limit: emptyToUndefined(z.coerce.number().int().min(1).max(100)),
});
export type AdminBookingListQueryInput = z.infer<typeof adminBookingListQuerySchema>;

export const cancelBookingSchema = z
  .strictObject({
    reason: z.string().trim().min(1).max(2000).optional(),
    cancellationReason: z.string().trim().min(1).max(2000).optional(),
  })
  .refine((value) => Boolean(value.reason || value.cancellationReason), {
    message: 'Cancellation reason is required',
    path: ['reason'],
  });
export type CancelBookingInput = z.infer<typeof cancelBookingSchema>;

export const manualLedgerEntrySchema = z
  .strictObject({
    bookingId: uuidSchema,
    entryType: z.enum(MANUAL_LEDGER_ENTRY_TYPES),
    amountPaise: signedPaiseSchema,
    reason: z.string().trim().min(1, 'Reason is required').max(2000),
    idempotencyKey: z.string().trim().min(1, 'Idempotency key is required').max(128),
    invoiceReference: optionalTrimmedString(120),
    paymentUtrReference: optionalTrimmedString(120),
    paymentEvidenceStorageKey: optionalTrimmedString(512),
  })
  .superRefine((value, ctx) => {
    const amount = BigInt(value.amountPaise);
    if (value.entryType === 'PAID_TO_PARTNER') {
      if (amount >= 0n) {
        ctx.addIssue({
          code: 'custom',
          path: ['amountPaise'],
          message: 'PAID_TO_PARTNER entries must have a negative amount.',
        });
      }
      if (!value.paymentUtrReference) {
        ctx.addIssue({
          code: 'custom',
          path: ['paymentUtrReference'],
          message: 'paymentUtrReference is mandatory for PAID_TO_PARTNER entries.',
        });
      }
      if (!value.invoiceReference) {
        ctx.addIssue({
          code: 'custom',
          path: ['invoiceReference'],
          message: 'invoiceReference is mandatory for PAID_TO_PARTNER entries.',
        });
      }
      if (!value.paymentEvidenceStorageKey) {
        ctx.addIssue({
          code: 'custom',
          path: ['paymentEvidenceStorageKey'],
          message: 'paymentEvidenceStorageKey is mandatory for PAID_TO_PARTNER entries.',
        });
      }
    }
    if (value.entryType === 'TDS_DEDUCTION' && amount >= 0n) {
      ctx.addIssue({
        code: 'custom',
        path: ['amountPaise'],
        message: 'TDS_DEDUCTION entries must have a negative amount.',
      });
    }
    if (value.entryType === 'RECEIVED_FROM_BUILDER' && amount <= 0n) {
      ctx.addIssue({
        code: 'custom',
        path: ['amountPaise'],
        message: 'RECEIVED_FROM_BUILDER entries must have a positive amount.',
      });
    }
    if (value.entryType === 'GST_COMPONENT' && amount <= 0n) {
      ctx.addIssue({
        code: 'custom',
        path: ['amountPaise'],
        message: 'GST_COMPONENT entries must have a positive amount.',
      });
    }
  });
export type ManualLedgerEntryInput = z.infer<typeof manualLedgerEntrySchema>;

const ledgerCommonQueryFields = {
  bookingId: emptyToUndefined(uuidSchema),
  entryType: emptyToUndefined(z.enum(LEDGER_ENTRY_TYPES)),
  bucket: emptyToUndefined(z.enum(LEDGER_BUCKETS)),
  search: emptyToUndefined(z.string().trim().max(200)),
  page: emptyToUndefined(z.coerce.number().int().min(1)),
  limit: emptyToUndefined(z.coerce.number().int().min(1).max(100)),
};

export const adminLedgerListQuerySchema = z.strictObject({
  ...ledgerCommonQueryFields,
  partnerUserId: emptyToUndefined(uuidSchema),
  route: emptyToUndefined(z.enum(COMMISSION_ROUTES)),
});
export type AdminLedgerListQueryInput = z.infer<typeof adminLedgerListQuerySchema>;

export const partnerLedgerListQuerySchema = z.strictObject({
  ...ledgerCommonQueryFields,
});
export type PartnerLedgerListQueryInput = z.infer<typeof partnerLedgerListQuerySchema>;

export const auditLogListQuerySchema = z.strictObject({
  actorUserId: emptyToUndefined(uuidSchema),
  action: emptyToUndefined(z.string().trim().max(100)),
  entityType: emptyToUndefined(z.string().trim().max(60)),
  entityId: emptyToUndefined(z.string().trim().max(200)),
  dateFrom: emptyToUndefined(dateOnlySchema),
  dateTo: emptyToUndefined(dateOnlySchema),
  search: emptyToUndefined(z.string().trim().max(200)),
  page: emptyToUndefined(z.coerce.number().int().min(1)),
  limit: emptyToUndefined(z.coerce.number().int().min(1).max(100)),
});
export type AuditLogListQueryInput = z.infer<typeof auditLogListQuerySchema>;
