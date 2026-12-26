import type { DataRightsRequestDto } from '@propnexa/shared';

export interface DataRightsListResponse {
  data: DataRightsRequestDto[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}
