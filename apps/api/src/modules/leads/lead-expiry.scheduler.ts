import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { LeadExpiryService } from './lead-expiry.service';

@Injectable()
export class LeadExpiryScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LeadExpiryScheduler.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(
    private readonly config: AppConfigService,
    private readonly leadExpiryService: LeadExpiryService,
  ) {}

  onModuleInit(): void {
    const intervalMs = this.config.env.LEAD_EXPIRY_INTERVAL_MS;
    if (this.config.env.NODE_ENV === 'test' || intervalMs <= 0) {
      return;
    }

    this.timer = setInterval(() => {
      void this.tick();
    }, intervalMs);
    this.timer.unref?.();
    this.logger.log(`Lead expiry scheduler enabled (intervalMs=${intervalMs}).`);
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.leadExpiryService.runOnce();
    } catch (error) {
      this.logger.error(`Scheduled lead expiry sweep failed: ${String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
