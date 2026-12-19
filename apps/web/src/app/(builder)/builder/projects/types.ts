export interface BuilderProjectSummary {
  id: string;
  slug: string;
  title: string;
  cityId: string;
  categoryId: string;
  locality: string;
  approvalStatus: string;
  isFeatured: boolean;
  featuredUntil: string | null;
  possessionStatus: string;
  expectedPossessionDate: string | null;
  priceMinPaise: string;
  priceMaxPaise: string;
  isReraExempt: boolean;
  reraRegistrationNumber: string | null;
  reraShortCode: string | null;
  reraAuthorityName: string | null;
  reraPortalUrl: string | null;
  reraValidUntil: string | null;
  rejectionReason: string | null;
  inventoryUpdatedAt: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BuilderUnit {
  id: string;
  projectId: string;
  unitLabel: string;
  carpetAreaSqft: string | null;
  superAreaSqft: string | null;
  basePricePaise: string;
  totalUnits: number;
  availableUnits: number;
  availabilityStatus: string;
  updatedAt: string;
}

export interface BuilderMedia {
  id: string;
  projectId: string;
  mediaType: string;
  title: string | null;
  isPublic: boolean;
  isApproved: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface BuilderProjectDetail extends BuilderProjectSummary {
  description: string;
  reraExemptionReason: string | null;
  primaryImageUrl: string | null;
  units: BuilderUnit[];
  media: BuilderMedia[];
}

export interface BuilderMandate {
  id: string;
  projectId: string;
  route: 'DIRECT' | 'PLATFORM';
  versionNumber: number;
  isActive: boolean;
  builderCommissionBps: number;
  basePlatformRetentionBps: number;
  tierDiscountsAllowed: boolean;
  qualifyingEvent: string;
  paymentTimelineDays: number;
  deductionsNote: string | null;
  leadProtectionDays: number;
  builderSlaHours: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  createdAt: string;
}

export interface BuilderUploadResponse {
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  originalFilename: string;
}
