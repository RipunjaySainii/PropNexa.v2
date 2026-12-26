export interface BrandConfig {
  /** User-facing product name. */
  readonly name: string;
  /** Short user-facing tagline. */
  readonly tagline: string;
  /** Public marketing domain. */
  readonly domain: string;
  /** Lowercase filename/identifier slug for user-facing exports. */
  readonly slug: string;
}

export const BRAND: BrandConfig = {
  name: 'DealKarta',
  tagline: 'Real Estate Freelancer Portal',
  domain: 'dealkarta.com',
  slug: 'dealkarta',
};
