export interface PaginatedMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AdminDocumentSummary {
  id: string;
  ownerType?: string;
  ownerId?: string;
  docType: string;
  stateCode: string | null;
  docNumber: string | null;
  originalFilename: string;
  mimeType?: string;
  sizeBytes?: string;
  expiresOn: string | null;
  verificationStatus: string;
  createdAt: string;
}
