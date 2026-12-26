import { BRAND } from '@propnexa/shared';

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

export const BRAND_NAME = nonEmpty(process.env.NEXT_PUBLIC_BRAND_NAME) ?? BRAND.name;
export const BRAND_TAGLINE = nonEmpty(process.env.NEXT_PUBLIC_BRAND_TAGLINE) ?? BRAND.tagline;
export const BRAND_DOMAIN = BRAND.domain;
export const BRAND_SLUG = BRAND.slug;

export const BRAND_DESCRIPTION = `${BRAND_NAME} is a real estate partner marketplace connecting verified freelancers, dealers and builders with state-aware RERA disclosure and transparent, mandate-backed commission terms.`;
export const BRAND_LOGO_ALT = `${BRAND_NAME} — ${BRAND_TAGLINE}`;
export const BRAND_MARK_ALT = `${BRAND_NAME} logo`;
