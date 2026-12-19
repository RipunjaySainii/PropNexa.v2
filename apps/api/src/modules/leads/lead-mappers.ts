import type { LeadCommercialTermsDto, LeadHistoryEntryDto } from '@propnexa/shared';
import type {
  buyerConsents,
  leadCommercialTerms,
  leadStatusHistory,
  leads,
} from '../../db/schema';

export type LeadRow = typeof leads.$inferSelect;
export type LeadCommercialTermsRow = typeof leadCommercialTerms.$inferSelect;
export type LeadHistoryRow = typeof leadStatusHistory.$inferSelect;
export type BuyerConsentRow = typeof buyerConsents.$inferSelect;

export function toLeadCommercialTermsDto(
  row: LeadCommercialTermsRow | null | undefined,
): LeadCommercialTermsDto | null {
  if (!row) return null;
  return {
    id: row.id,
    leadId: row.leadId,
    mandateId: row.mandateId,
    mandateVersionNumber: row.mandateVersionNumber,
    commissionRoute: row.commissionRoute,
    builderCommissionBps: row.builderCommissionBps,
    basePlatformRetentionBps: row.basePlatformRetentionBps,
    tierDiscountsAllowed: row.tierDiscountsAllowed,
    qualifyingEventSnapshot: row.qualifyingEventSnapshot,
    paymentTimelineDays: row.paymentTimelineDays,
    deductionsNoteSnapshot: row.deductionsNoteSnapshot,
    leadProtectionDays: row.leadProtectionDays,
    builderSlaHours: row.builderSlaHours,
    snapshottedAt: row.snapshottedAt.toISOString(),
  };
}

export function toLeadHistoryDto(row: LeadHistoryRow): LeadHistoryEntryDto {
  return {
    id: row.id.toString(),
    fromStatus: row.fromStatus,
    toStatus: row.toStatus,
    actorUserId: row.actorUserId,
    actorRole: row.actorRole,
    reason: row.reason,
    metadata: row.metadata,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toConsentSummaryDto(row: BuyerConsentRow | null | undefined) {
  if (!row) return null;
  return {
    id: row.id,
    consentVersion: row.consentVersion,
    purposeTextSnapshot: row.purposeTextSnapshot,
    noticeLanguage: row.noticeLanguage,
    verifiedVia: row.verifiedVia,
    consentedAt: row.consentedAt.toISOString(),
    withdrawnAt: row.withdrawnAt?.toISOString() ?? null,
  };
}

export function toLeadBaseDto(row: LeadRow) {
  return {
    id: row.id,
    leadCode: row.leadCode,
    projectId: row.projectId,
    builderId: row.builderId,
    partnerUserId: row.partnerUserId,
    commissionRoute: row.commissionRoute,
    buyerFullName: row.buyerFullName,
    buyerPhoneE164: row.buyerPhoneE164,
    buyerEmail: row.buyerEmail,
    buyerNotes: row.buyerNotes,
    isSameBuilderExistingLead: row.isSameBuilderExistingLead,
    status: row.status,
    submittedAt: row.submittedAt.toISOString(),
    slaDueAt: row.slaDueAt.toISOString(),
    builderRespondedAt: row.builderRespondedAt?.toISOString() ?? null,
    builderRejectionReason: row.builderRejectionReason,
    protectionExpiresAt: row.protectionExpiresAt?.toISOString() ?? null,
    closedAt: row.closedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function timestamp(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}
