'use client';

import Link from 'next/link';
import {
  CheckCircle2,
  Clock,
  FileText,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { PortalEmptyState, PortalErrorState, PortalLoadingState } from '@/components/portal-states';
import { StatusBadge } from '@/components/status-badge';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { formatBps, formatInrFromPaise, humanizeEnum } from '@/lib/format';
import type { PartnerDashboardResponse } from '@/lib/milestone4-types';
import { usePortalData } from '@/lib/use-portal-data';

const TIER_BADGE: Record<string, 'slate' | 'amber' | 'emerald'> = {
  STANDARD: 'slate',
  GOLD: 'amber',
  PLATINUM: 'emerald',
};

export function PartnerDashboardClient() {
  const { data, error, loading, reload } =
    usePortalData<PartnerDashboardResponse>('/partner/dashboard');

  if (loading && !data) {
    return <PortalLoadingState message="Loading partner dashboard metrics…" />;
  }

  if (error && !data) {
    return <PortalErrorState error={error} onRetry={reload} />;
  }

  if (!data) {
    return (
      <PortalEmptyState
        title="Dashboard data is unavailable"
        description="No dashboard metrics were returned for your account. Reload to try again."
      >
        <Button type="button" variant="outline" onClick={reload}>
          Reload dashboard
        </Button>
      </PortalEmptyState>
    );
  }

  const { kpis, tier, ledgerSummary, kycStatus } = data;
  const progressWidth = `${Math.min(100, Math.max(0, tier.progressPercent))}%`;

  const kpiCards = [
    {
      label: 'Active leads',
      value: String(kpis.activeLeads),
      hint: 'Open leads across submitted, accepted, visit, negotiation and booked',
      icon: <Clock className="h-4 w-4" />,
    },
    {
      label: 'Rolling verified bookings',
      value: String(kpis.rollingVerifiedBookings),
      hint: `VERIFIED bookings in the trailing ${tier.windowDays} days`,
      icon: <CheckCircle2 className="h-4 w-4" />,
    },
    {
      label: 'Total bookings',
      value: String(kpis.totalBookings),
      hint: 'All bookings recorded by builders for your leads',
      icon: <FileText className="h-4 w-4" />,
    },
    {
      label: 'Total leads',
      value: String(kpis.totalLeads),
      hint: 'All consented buyer leads registered by you',
      icon: <ShieldCheck className="h-4 w-4" />,
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald/10 text-emerald">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-semibold text-navy">Commercial snapshot</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Tier progress uses strictly prior verified bookings; each booking locks its tier
              permanently at verification.
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="button" variant="outline" onClick={reload} className="w-full sm:w-auto">
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
          <Link
            href="/partner/earnings"
            className={buttonVariants({ variant: 'accent', className: 'w-full sm:w-auto' })}
          >
            View earnings
          </Link>
        </div>
      </div>

      {error ? <ApiErrorAlert error={error} /> : null}

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-white px-4 py-3 text-xs text-muted-foreground">
        <span>KYC status:</span>
        <StatusBadge status={kycStatus} />
        <span className="hidden sm:inline">·</span>
        <span>
          Current computed tier:{' '}
          <Badge variant={TIER_BADGE[tier.currentTier] ?? 'outline'} className="tabular-nums">
            {tier.currentTier}
          </Badge>
        </span>
        {tier.cachedTier ? (
          <span className="tabular-nums">· Cached display tier: {tier.cachedTier}</span>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {kpiCards.map((card) => (
          <Card key={card.label}>
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-navy">
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  {card.label}
                </p>
                {card.icon}
              </div>
              <p className="mt-2 text-2xl font-semibold text-navy tabular-nums">{card.value}</p>
              <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{card.hint}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">Rolling 90-day tier progress</CardTitle>
                <CardDescription className="mt-1 text-xs">
                  Tier for a booking is computed from strictly prior VERIFIED bookings in the
                  trailing {tier.windowDays} days and locked forever at BOOKING_VERIFIED.
                </CardDescription>
              </div>
              <Badge
                variant={TIER_BADGE[tier.currentTier] ?? 'outline'}
                className="font-mono text-[11px] tabular-nums"
              >
                {tier.currentTier}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
              <div className="rounded-lg border border-border bg-background/40 p-3">
                <dt className="text-muted-foreground">Current tier</dt>
                <dd className="mt-1 font-semibold text-navy tabular-nums">
                  {tier.currentTier} · {formatBps(tier.currentRetentionBps)} platform retention (
                  {tier.currentRetentionBps} bps)
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-background/40 p-3">
                <dt className="text-muted-foreground">Rolling verified bookings</dt>
                <dd className="mt-1 font-semibold text-navy tabular-nums">
                  {tier.rollingVerifiedBookings}
                  {tier.nextTierThreshold !== null ? ` / ${tier.nextTierThreshold}` : ''}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-background/40 p-3">
                <dt className="text-muted-foreground">Next tier</dt>
                <dd className="mt-1 font-semibold text-navy tabular-nums">
                  {tier.nextTier
                    ? `${tier.nextTier} · ${formatBps(tier.nextTierRetentionBps ?? 0)} retention`
                    : 'Top tier reached'}
                </dd>
              </div>
            </dl>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  {tier.nextTier
                    ? `${tier.bookingsToNextTier} more verified booking${tier.bookingsToNextTier === 1 ? '' : 's'} to ${tier.nextTier}`
                    : 'PLATINUM tier unlocked for your next verified booking'}
                </span>
                <span className="font-semibold text-navy tabular-nums">
                  {tier.progressPercent}%
                </span>
              </div>
              <div
                className="h-3 w-full overflow-hidden rounded-full bg-background"
                role="progressbar"
                aria-label="Rolling 90-day tier progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={tier.progressPercent}
              >
                <div
                  className="h-full rounded-full bg-emerald transition-all"
                  style={{ width: progressWidth }}
                />
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                STANDARD 1000 bps retention at 0+ verified bookings, GOLD 750 bps at 3+ and
                PLATINUM 500 bps at 10+. DIRECT route mandates always carry 0 bps platform
                retention.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Commission ledger summary</CardTitle>
            <CardDescription className="text-xs">
              Derived strictly from the append-only ledger view. No mutable wallet balance exists.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="rounded-xl border border-emerald/20 bg-emerald/5 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wide text-emerald">
                Net open receivable
              </p>
              <p className="mt-1 text-2xl font-semibold text-navy tabular-nums">
                {formatInrFromPaise(ledgerSummary.netOpenBalancePaise)}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                {ledgerSummary.netOpenBalancePaise} paise
              </p>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
              <div>
                <dt className="text-muted-foreground">Approved receivable</dt>
                <dd className="mt-0.5 font-medium text-navy tabular-nums">
                  {formatInrFromPaise(ledgerSummary.approvedPaise)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Estimated (raw)</dt>
                <dd className="mt-0.5 font-medium text-navy tabular-nums">
                  {formatInrFromPaise(ledgerSummary.estimatedRawPaise)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">TDS deductions</dt>
                <dd className="mt-0.5 font-medium text-navy tabular-nums">
                  {formatInrFromPaise(ledgerSummary.taxDeductionsPaise)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Paid out</dt>
                <dd className="mt-0.5 font-medium text-navy tabular-nums">
                  {formatInrFromPaise(ledgerSummary.paidOutPaise)}
                </dd>
              </div>
            </dl>
            <Link
              href="/partner/earnings"
              className={buttonVariants({
                variant: 'outline',
                size: 'sm',
                className: 'w-full',
              })}
            >
              Open earnings &amp; statement
            </Link>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Lead pipeline breakdown</CardTitle>
          <CardDescription className="text-xs">
            Live counts across your consented buyer leads.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {kpis.totalLeads === 0 ? (
            <Alert variant="info">
              No leads registered yet.{' '}
              <Link href="/partner/leads" className="font-medium underline">
                Register your first consented buyer lead
              </Link>
              .
            </Alert>
          ) : (
            <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
              {[
                ['Submitted', kpis.submittedLeads],
                ['Accepted', kpis.acceptedLeads],
                ['Site visit', kpis.siteVisitLeads],
                ['Negotiation', kpis.negotiationLeads],
                ['Booked', kpis.bookedLeads],
                ['Total leads', kpis.totalLeads],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg border border-border bg-white p-3">
                  <dt className="text-muted-foreground">{humanizeEnum(String(label))}</dt>
                  <dd className="mt-1 text-lg font-semibold text-navy tabular-nums">
                    {String(value)}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
