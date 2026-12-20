import {
  mulBps,
  resolvePartnerTier,
  TIER_PLATFORM_RETENTION_BPS,
  type CommissionRoute,
  type PartnerTierCode,
} from '@propnexa/shared';

export { resolvePartnerTier };

export interface AppliedRetentionInput {
  route: CommissionRoute;
  tier: PartnerTierCode;
  tierDiscountsAllowed: boolean;
  basePlatformRetentionBps: number;
}

export interface CommissionBreakdown {
  grossCommissionPaise: bigint;
  platformSharePaise: bigint;
  partnerGrossSharePaise: bigint;
}

/**
 * Resolves the platform retention applied to a verified booking.
 * DIRECT mandates never retain platform share. When tier discounts are
 * disallowed, the immutable snapshot's base retention is used directly while
 * the computed tier is still recorded for analytics.
 */
export function resolveAppliedRetentionBps(input: AppliedRetentionInput): number {
  if (input.route === 'DIRECT') return 0;
  if (!input.tierDiscountsAllowed) return input.basePlatformRetentionBps;
  return TIER_PLATFORM_RETENTION_BPS[input.tier];
}

/**
 * Provisional estimate uses the conservative retention ceiling (STANDARD
 * 1000 bps) for discount-enabled PLATFORM mandates, or the fixed base
 * retention when discounts are disallowed. DIRECT always uses 0 bps.
 */
export function resolveProvisionalRetentionBps(input: {
  route: CommissionRoute;
  tierDiscountsAllowed: boolean;
  basePlatformRetentionBps: number;
}): number {
  if (input.route === 'DIRECT') return 0;
  if (!input.tierDiscountsAllowed) return input.basePlatformRetentionBps;
  return TIER_PLATFORM_RETENTION_BPS.STANDARD;
}

export function computeCommissionBreakdown(input: {
  saleValuePaise: bigint;
  builderCommissionBps: number;
  route: CommissionRoute;
  appliedRetentionBps: number;
}): CommissionBreakdown {
  const grossCommissionPaise = mulBps(input.saleValuePaise, input.builderCommissionBps);
  const platformSharePaise =
    input.route === 'DIRECT' ? 0n : mulBps(grossCommissionPaise, input.appliedRetentionBps);
  const partnerGrossSharePaise = grossCommissionPaise - platformSharePaise;
  if (platformSharePaise + partnerGrossSharePaise !== grossCommissionPaise) {
    throw new Error('Commission split invariant violated');
  }
  return { grossCommissionPaise, platformSharePaise, partnerGrossSharePaise };
}
