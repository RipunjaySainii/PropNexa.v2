import { z } from 'zod';
import {
  DATA_RIGHTS_REQUEST_STATUSES,
  DATA_RIGHTS_REQUEST_TYPES,
} from '../enums.js';
import { isValidDateOnly } from '../export-range.js';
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

export const dateOnlyQuerySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format')
  .refine(isValidDateOnly, 'Invalid calendar date');

export const csvExportQuerySchema = z
  .strictObject({
    from: emptyToUndefined(dateOnlyQuerySchema),
    to: emptyToUndefined(dateOnlyQuerySchema),
  })
  .superRefine((value, ctx) => {
    if (value.from && value.to && value.from > value.to) {
      ctx.addIssue({
        code: 'custom',
        path: ['from'],
        message: '"from" must be on or before "to".',
      });
    }
  });
export type CsvExportQueryInput = z.infer<typeof csvExportQuerySchema>;

export const withdrawConsentSchema = z.strictObject({
  reason: optionalTrimmedString(500),
});
export type WithdrawConsentInput = z.infer<typeof withdrawConsentSchema>;

export const createDataRightsRequestSchema = z.strictObject({
  requestType: z.enum(DATA_RIGHTS_REQUEST_TYPES),
  leadId: emptyToUndefined(uuidSchema),
  notes: z.string().trim().min(3, 'Please add brief notes for the request.').max(4000),
});
export type CreateDataRightsRequestInput = z.infer<typeof createDataRightsRequestSchema>;

export const dataRightsListQuerySchema = z.strictObject({
  status: emptyToUndefined(z.enum(DATA_RIGHTS_REQUEST_STATUSES)),
  requestType: emptyToUndefined(z.enum(DATA_RIGHTS_REQUEST_TYPES)),
  page: emptyToUndefined(z.coerce.number().int().min(1)),
  limit: emptyToUndefined(z.coerce.number().int().min(1).max(100)),
});
export type DataRightsListQueryInput = z.infer<typeof dataRightsListQuerySchema>;

export const adminDataRightsListQuerySchema = z.strictObject({
  status: emptyToUndefined(z.enum(DATA_RIGHTS_REQUEST_STATUSES)),
  requestType: emptyToUndefined(z.enum(DATA_RIGHTS_REQUEST_TYPES)),
  search: emptyToUndefined(z.string().trim().max(200)),
  page: emptyToUndefined(z.coerce.number().int().min(1)),
  limit: emptyToUndefined(z.coerce.number().int().min(1).max(100)),
});
export type AdminDataRightsListQueryInput = z.infer<typeof adminDataRightsListQuerySchema>;

export const updateDataRightsRequestSchema = z
  .strictObject({
    status: z.enum(DATA_RIGHTS_REQUEST_STATUSES),
    resolutionNotes: optionalTrimmedString(4000),
  })
  .superRefine((value, ctx) => {
    if (value.status === 'REJECTED' && !value.resolutionNotes) {
      ctx.addIssue({
        code: 'custom',
        path: ['resolutionNotes'],
        message: 'Resolution notes are required when rejecting a request.',
      });
    }
  });
export type UpdateDataRightsRequestInput = z.infer<typeof updateDataRightsRequestSchema>;

export interface GrievanceSummaryDto {
  grievanceCategory: string | null;
  grievanceTicketCode: string | null;
  grievanceSlaDueAt: string | null;
}

export interface InquiryCreatedResponse {
  id: string;
  inquiryType: string;
  status: string;
  createdAt: string;
  grievanceCategory: string | null;
  grievanceTicketCode: string | null;
  grievanceSlaDueAt: string | null;
}
