import { describe, expect, it } from 'vitest';
import { resolvePartnerTier } from '@propnexa/shared';
import {
  computeCommissionBreakdown,
  resolveAppliedRetentionBps,
  resolveProvisionalRetentionBps,
} from './commission-math';

describe('partner tier resolution', () => {
  it('maps rolling verified booking boundaries to STANDARD / GOLD / PLATINUM', () => {
    expect(resolvePartnerTier(0)).toBe('STANDARD');
    expect(resolvePartnerTier(1)).toBe('STANDARD');
    expect(resolvePartnerTier(2)).toBe('STANDARD');
    expect(resolvePartnerTier(3)).toBe('GOLD');
    expect(resolvePartnerTier(4)).toBe('GOLD');
    expect(resolvePartnerTier(9)).toBe('GOLD');
    expect(resolvePartnerTier(10)).toBe('PLATINUM');
    expect(resolvePartnerTier(25)).toBe('PLATINUM');
  });
});

describe('applied platform retention', () => {
  it('always retains 0 bps for DIRECT mandates', () => {
    expect(
      resolveAppliedRetentionBps({
        route: 'DIRECT',
        tier: 'PLATINUM',
        tierDiscountsAllowed: true,
        basePlatformRetentionBps: 1000,
      }),
    ).toBe(0);
    expect(
      resolveAppliedRetentionBps({
        route: 'DIRECT',
        tier: 'GOLD',
        tierDiscountsAllowed: false,
        basePlatformRetentionBps: 900,
      }),
    ).toBe(0);
  });

  it('applies tier retention when tier discounts are allowed on PLATFORM mandates', () => {
    expect(
      resolveAppliedRetentionBps({
        route: 'PLATFORM',
        tier: 'STANDARD',
        tierDiscountsAllowed: true,
        basePlatformRetentionBps: 900,
      }),
    ).toBe(1000);
    expect(
      resolveAppliedRetentionBps({
        route: 'PLATFORM',
        tier: 'GOLD',
        tierDiscountsAllowed: true,
        basePlatformRetentionBps: 900,
      }),
    ).toBe(750);
    expect(
      resolveAppliedRetentionBps({
        route: 'PLATFORM',
        tier: 'PLATINUM',
        tierDiscountsAllowed: true,
        basePlatformRetentionBps: 900,
      }),
    ).toBe(500);
  });

  it('honors the immutable snapshot base retention when tier discounts are disallowed', () => {
    expect(
      resolveAppliedRetentionBps({
        route: 'PLATFORM',
        tier: 'GOLD',
        tierDiscountsAllowed: false,
        basePlatformRetentionBps: 900,
      }),
    ).toBe(900);
    expect(
      resolveAppliedRetentionBps({
        route: 'PLATFORM',
        tier: 'PLATINUM',
        tierDiscountsAllowed: false,
        basePlatformRetentionBps: 1100,
      }),
    ).toBe(1100);
  });

  it('uses the conservative STANDARD ceiling for provisional estimates', () => {
    expect(
      resolveProvisionalRetentionBps({
        route: 'PLATFORM',
        tierDiscountsAllowed: true,
        basePlatformRetentionBps: 900,
      }),
    ).toBe(1000);
    expect(
      resolveProvisionalRetentionBps({
        route: 'PLATFORM',
        tierDiscountsAllowed: false,
        basePlatformRetentionBps: 900,
      }),
    ).toBe(900);
    expect(
      resolveProvisionalRetentionBps({
        route: 'DIRECT',
        tierDiscountsAllowed: true,
        basePlatformRetentionBps: 1000,
      }),
    ).toBe(0);
  });
});

describe('exact blueprint commission math at Rs 1 Cr', () => {
  const SALE_VALUE_PAISE = 1_000_000_000n; // Rs 1,00,00,000

  it('computes 350 bps PLATFORM at STANDARD (1000 bps): Rs 3,15,000 partner / Rs 35,000 platform', () => {
    const breakdown = computeCommissionBreakdown({
      saleValuePaise: SALE_VALUE_PAISE,
      builderCommissionBps: 350,
      route: 'PLATFORM',
      appliedRetentionBps: 1000,
    });
    expect(breakdown.grossCommissionPaise).toBe(35_000_000n);
    expect(breakdown.platformSharePaise).toBe(3_500_000n);
    expect(breakdown.partnerGrossSharePaise).toBe(31_500_000n);
  });

  it('computes 350 bps PLATFORM at GOLD (750 bps): Rs 3,23,750 partner / Rs 26,250 platform', () => {
    const breakdown = computeCommissionBreakdown({
      saleValuePaise: SALE_VALUE_PAISE,
      builderCommissionBps: 350,
      route: 'PLATFORM',
      appliedRetentionBps: 750,
    });
    expect(breakdown.grossCommissionPaise).toBe(35_000_000n);
    expect(breakdown.platformSharePaise).toBe(2_625_000n);
    expect(breakdown.partnerGrossSharePaise).toBe(32_375_000n);
  });

  it('computes 350 bps PLATFORM at PLATINUM (500 bps): Rs 3,32,500 partner / Rs 17,500 platform', () => {
    const breakdown = computeCommissionBreakdown({
      saleValuePaise: SALE_VALUE_PAISE,
      builderCommissionBps: 350,
      route: 'PLATFORM',
      appliedRetentionBps: 500,
    });
    expect(breakdown.grossCommissionPaise).toBe(35_000_000n);
    expect(breakdown.platformSharePaise).toBe(1_750_000n);
    expect(breakdown.partnerGrossSharePaise).toBe(33_250_000n);
  });

  it('computes 250 bps DIRECT: Rs 2,50,000 partner / Rs 0 platform', () => {
    const breakdown = computeCommissionBreakdown({
      saleValuePaise: SALE_VALUE_PAISE,
      builderCommissionBps: 250,
      route: 'DIRECT',
      appliedRetentionBps: 0,
    });
    expect(breakdown.grossCommissionPaise).toBe(25_000_000n);
    expect(breakdown.platformSharePaise).toBe(0n);
    expect(breakdown.partnerGrossSharePaise).toBe(25_000_000n);
  });

  it('splits integer paise exactly without floating point drift', () => {
    const breakdown = computeCommissionBreakdown({
      saleValuePaise: 99_999_999n,
      builderCommissionBps: 333,
      route: 'PLATFORM',
      appliedRetentionBps: 777,
    });
    expect(
      breakdown.platformSharePaise + breakdown.partnerGrossSharePaise,
    ).toBe(breakdown.grossCommissionPaise);
  });
});
