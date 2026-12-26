import type {
  CommissionRoute,
  LeadCommercialTermsDto,
  LeadHistoryEntryDto,
  LeadStatus,
} from '@propnexa/shared';

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ConsentSummaryDto {
  id: string;
  consentVersion: string;
  purposeTextSnapshot: string;
  noticeLanguage: string;
  verifiedVia: string;
  consentedAt: string;
  withdrawnAt: string | null;
}

export interface LeadBaseDto {
  id: string;
  leadCode: string;
  projectId: string;
  builderId: string;
  partnerUserId: string;
  commissionRoute: CommissionRoute;
  buyerFullName: string;
  buyerPhoneE164: string;
  buyerEmail: string | null;
  buyerNotes: string | null;
  isSameBuilderExistingLead: boolean;
  status: LeadStatus;
  submittedAt: string;
  slaDueAt: string;
  builderRespondedAt: string | null;
  builderRejectionReason: string | null;
  protectionExpiresAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PartnerLeadListItemDto extends LeadBaseDto {
  projectTitle: string;
  projectSlug: string;
  builderBrandName: string;
  commercialTerms: LeadCommercialTermsDto | null;
}

export interface PartnerLeadListResponse {
  data: PartnerLeadListItemDto[];
  meta: PageMeta;
}

export interface PartnerLeadDetailDto extends LeadBaseDto {
  projectTitle: string;
  projectSlug: string;
  builderBrandName: string;
  commercialTerms: LeadCommercialTermsDto | null;
  consent: ConsentSummaryDto | null;
  history: LeadHistoryEntryDto[];
}

export interface PartnerMandateProjection {
  id: string;
  projectId: string;
  route: CommissionRoute;
  versionNumber: number;
  builderCommissionBps: number;
  basePlatformRetentionBps: number;
  tierDiscountsAllowed: boolean;
  qualifyingEvent: string;
  paymentTimelineDays: number;
  deductionsNote: string | null;
  leadProtectionDays: number;
  builderSlaHours: number;
  effectiveFrom: string;
  appliedRetentionBps: number;
  tierUsedForProjection: string;
  projectedGrossCommissionMinPaise: string;
  projectedGrossCommissionMaxPaise: string;
  projectedPlatformShareMinPaise: string;
  projectedPlatformShareMaxPaise: string;
  projectedPartnerShareMinPaise: string;
  projectedPartnerShareMaxPaise: string;
}

export interface PartnerProject {
  id: string;
  slug: string;
  title: string;
  description: string;
  builderBrandName: string;
  city: string;
  state: string;
  stateCode: string;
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
  inventoryUpdatedAt: string | null;
  isSaved?: boolean;
  commissionMandates: PartnerMandateProjection[];
}

export interface PartnerProjectsResponse {
  data: PartnerProject[];
  partnerTier: {
    tier: string;
    retentionBps: number;
    rollingVerifiedBookings: number;
  };
}

export interface BuilderLeadListItemDto extends PartnerLeadListItemDto {
  consent: ConsentSummaryDto | null;
}

export interface BuilderLeadListResponse {
  data: BuilderLeadListItemDto[];
  meta: PageMeta;
}

export interface BuilderDashboardResponse {
  generatedAt: string;
  metrics: {
    pendingSlaLeads: number;
    overdueSlaLeads: number;
    acceptedLeads: number;
    siteVisitLeads: number;
    negotiationLeads: number;
    totalSiteVisits: number;
    bookingsAwaitingVerification: number;
  };
  slaAlerts: Array<{
    leadId: string;
    leadCode: string;
    projectTitle: string;
    buyerFullName: string;
    slaDueAt: string;
    overdue: boolean;
    minutesRemaining: number;
  }>;
  projectAnalytics?: Array<{
    projectId: string;
    projectTitle: string;
    projectSlug: string;
    approvalStatus: string;
    totalLeads: number;
    acceptedLeads: number;
    bookedLeads: number;
    rejectedOrExpiredLeads: number;
    conversionRateBps: number;
  }>;
  partnerPerformance?: Array<{
    partnerUserId: string;
    partnerName: string;
    totalLeads: number;
    acceptedLeads: number;
    bookedLeads: number;
    conversionRateBps: number;
  }>;
}

export interface AdminLeadListItemDto extends PartnerLeadListItemDto {
  partnerFullName: string;
  partnerEmail: string | null;
  partnerPhoneE164: string;
  slaBreached: boolean;
  consent: ConsentSummaryDto | null;
}

export interface AdminLeadListResponse {
  data: AdminLeadListItemDto[];
  meta: PageMeta;
}

export interface AdminLeadDetailDto extends AdminLeadListItemDto {
  history: LeadHistoryEntryDto[];
  disputes: Array<{
    id: string;
    disputeCode: string;
    category: string;
    status: string;
    description: string;
    resolutionNote: string | null;
    resolvedAt: string | null;
    createdAt: string;
  }>;
}

export interface DisputeDto {
  id: string;
  disputeCode: string;
  leadId: string;
  leadCode: string;
  leadStatus: LeadStatus;
  leadBuyerName: string;
  leadBuyerPhoneE164: string;
  competingLeadId: string | null;
  projectId: string;
  projectTitle: string;
  builderId: string;
  builderBrandName: string;
  raisedByUserId: string;
  raisedByFullName: string;
  raisedByEmail: string | null;
  raisedByPhoneE164: string;
  category: string;
  description: string;
  evidenceStorageKeys: string[];
  status: string;
  assignedAdminId: string | null;
  resolutionNote: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DisputeListResponse {
  data: DisputeDto[];
  meta: PageMeta;
}

export interface TicketDto {
  id: string;
  ticketCode: string;
  subject: string;
  category: string;
  description: string;
  status: string;
  assignedAdminId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TicketListResponse {
  data: TicketDto[];
  meta: PageMeta;
}
