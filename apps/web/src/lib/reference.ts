import { fetchPublicApi } from './public-api';

export interface ReferenceCity {
  id: string;
  slug: string;
  name: string;
  stateCode: string;
  isHub: boolean;
}

export interface ReferenceRegion {
  id: string;
  slug: string;
  name: string;
  cities: ReferenceCity[];
}

export interface ReferenceState {
  code: string;
  name: string;
  reraAuthorityName: string;
  reraPortalUrl: string;
  requiresQrOnAds: boolean;
}

export interface ReferenceResponse {
  languages: Array<{ code: string; name: string }>;
  states: ReferenceState[];
  regions: ReferenceRegion[];
  propertyCategories: Array<{
    id: string;
    slug: string;
    name: string;
    description: string | null;
  }>;
}

export function fetchReference(): Promise<ReferenceResponse | null> {
  return fetchPublicApi<ReferenceResponse>('/public/reference');
}

export function flattenReferenceCities(reference: ReferenceResponse | null): ReferenceCity[] {
  if (!reference) return [];
  return reference.regions.flatMap((region) => region.cities);
}
