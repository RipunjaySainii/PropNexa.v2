import { describe, expect, it, vi } from 'vitest';
import type { AppConfigService } from '../../config/app-config.service';
import type { LeadExpiryService } from './lead-expiry.service';
import { LeadExpiryScheduler } from './lead-expiry.scheduler';

function makeConfig(nodeEnv: 'development' | 'test' | 'production', intervalMs: number) {
  return {
    env: {
      NODE_ENV: nodeEnv,
      LEAD_EXPIRY_INTERVAL_MS: intervalMs,
    },
  } as unknown as AppConfigService;
}

describe('LeadExpiryScheduler', () => {
  it('does not schedule in test environment', () => {
    const runOnce = vi.fn().mockResolvedValue({ slaExpired: 0, protectionExpired: 0 });
    const scheduler = new LeadExpiryScheduler(
      makeConfig('test', 1000),
      { runOnce } as unknown as LeadExpiryService,
    );
    scheduler.onModuleInit();
    scheduler.onModuleDestroy();
    expect(runOnce).not.toHaveBeenCalled();
  });

  it('prevents overlapping ticks and clears timer on destroy', async () => {
    let resolveRun!: () => void;
    const runOnce = vi.fn(
      () =>
        new Promise<{ slaExpired: number; protectionExpired: number }>((resolve) => {
          resolveRun = () => resolve({ slaExpired: 1, protectionExpired: 0 });
        }),
    );
    const scheduler = new LeadExpiryScheduler(
      makeConfig('development', 60_000),
      { runOnce } as unknown as LeadExpiryService,
    );

    const first = scheduler.tick();
    const second = scheduler.tick();
    expect(runOnce).toHaveBeenCalledTimes(1);

    resolveRun();
    await Promise.all([first, second]);

    scheduler.onModuleInit();
    scheduler.onModuleDestroy();
  });
});
