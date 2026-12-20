import { Lock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { formatBps, formatDateTime, formatInrFromPaise } from '@/lib/format';
import type { BookingDto } from '@/lib/milestone4-types';

const TIER_BADGE: Record<string, 'slate' | 'amber' | 'emerald'> = {
  STANDARD: 'slate',
  GOLD: 'amber',
  PLATINUM: 'emerald',
};

export function BookingSnapshot({ booking }: { booking: BookingDto }) {
  if (!booking.lockedPartnerTier) {
    return (
      <div className="mt-3 rounded-lg border border-dashed border-border bg-background/40 px-3 py-2.5 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5 font-medium text-navy">
          <Lock className="h-3.5 w-3.5" />
          Tier &amp; commission pending verification
        </span>
        <p className="mt-1 leading-relaxed">
          The provisional ESTIMATED ledger entry uses the conservative STANDARD retention ceiling.
          On admin verification the tier and commission snapshot lock permanently onto this
          booking.
        </p>
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-lg border border-border bg-background/40 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy">
          <Lock className="h-3.5 w-3.5" />
          Locked commission snapshot
        </span>
        <Badge
          variant={TIER_BADGE[booking.lockedPartnerTier] ?? 'outline'}
          className="font-mono text-[11px] tabular-nums"
        >
          {booking.lockedPartnerTier}
        </Badge>
        <Badge variant={booking.lockedCommissionRoute === 'DIRECT' ? 'amber' : 'emerald'}>
          {booking.lockedCommissionRoute}
        </Badge>
      </div>
      <dl className="mt-2.5 grid grid-cols-1 gap-x-4 gap-y-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">Builder commission</dt>
          <dd className="mt-0.5 font-medium text-navy tabular-nums">
            {booking.lockedBuilderCommissionBps !== null
              ? `${formatBps(booking.lockedBuilderCommissionBps)} (${booking.lockedBuilderCommissionBps} bps)`
              : '—'}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Platform retention</dt>
          <dd className="mt-0.5 font-medium text-navy tabular-nums">
            {booking.lockedPlatformRetentionBps !== null
              ? `${formatBps(booking.lockedPlatformRetentionBps)} (${booking.lockedPlatformRetentionBps} bps)`
              : '—'}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Prior verified (90d)</dt>
          <dd className="mt-0.5 font-medium text-navy tabular-nums">
            {booking.lockedRollingBookingsCount ?? '—'}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Tier locked at</dt>
          <dd className="mt-0.5 font-medium text-navy tabular-nums">
            {formatDateTime(booking.tierLockedAt)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Gross commission</dt>
          <dd className="mt-0.5 font-medium text-navy tabular-nums">
            {formatInrFromPaise(booking.lockedGrossCommissionPaise)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Platform share</dt>
          <dd className="mt-0.5 font-medium text-navy tabular-nums">
            {formatInrFromPaise(booking.lockedPlatformSharePaise)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Partner gross share</dt>
          <dd className="mt-0.5 font-medium text-navy tabular-nums">
            {formatInrFromPaise(booking.lockedPartnerGrossSharePaise)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Partner gross share (paise)</dt>
          <dd className="mt-0.5 break-all font-mono text-[11px] font-medium text-navy tabular-nums">
            {booking.lockedPartnerGrossSharePaise ?? '—'}
          </dd>
        </div>
      </dl>
    </div>
  );
}
