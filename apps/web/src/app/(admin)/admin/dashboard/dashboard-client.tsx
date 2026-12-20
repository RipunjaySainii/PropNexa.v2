'use client';

import Link from 'next/link';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  FileText,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { PortalEmptyState, PortalErrorState, PortalLoadingState } from '@/components/portal-states';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  formatDate,
  formatDateTime,
  formatInrFromPaise,
} from '@/lib/format';
import type { AdminDashboardResponse } from '@/lib/milestone4-types';
import { usePortalData } from '@/lib/use-portal-data';

export function AdminDashboardClient() {
  const { data, error, loading, reload } =
    usePortalData<AdminDashboardResponse>('/admin/dashboard');

  if (loading && !data) {
    return <PortalLoadingState message="Loading operations dashboard…" />;
  }

  if (error && !data) {
    return <PortalErrorState error={error} onRetry={reload} />;
  }

  if (!data) {
    return (
      <PortalEmptyState
        title="Operations metrics are unavailable"
        description="No dashboard response was returned. Reload to try again."
      >
        <Button type="button" variant="outline" onClick={reload}>
          Reload dashboard
        </Button>
      </PortalEmptyState>
    );
  }

  const { counts, pendingBookings, meta } = data;

  const queueCards = [
    {
      label: 'Pending KYC',
      value: counts.pendingKyc,
      href: '/admin/partners',
      hint: 'Partner KYC submissions in PENDING_REVIEW',
      icon: <UserCheck className="h-4 w-4" />,
      tone: counts.pendingKyc > 0 ? 'warning' : 'default',
    },
    {
      label: 'Pending builders',
      value: counts.pendingBuilders,
      href: '/admin/builders',
      hint: 'Builder verification awaiting review',
      icon: <Building2 className="h-4 w-4" />,
      tone: counts.pendingBuilders > 0 ? 'warning' : 'default',
    },
    {
      label: 'Pending projects',
      value: counts.pendingProjects,
      href: '/admin/projects',
      hint: 'Projects submitted for approval',
      icon: <FileText className="h-4 w-4" />,
      tone: counts.pendingProjects > 0 ? 'warning' : 'default',
    },
    {
      label: 'SLA-breached leads',
      value: counts.slaBreachedLeads,
      href: '/admin/leads',
      hint: 'SUBMITTED leads past 48h builder SLA',
      icon: <ShieldAlert className="h-4 w-4" />,
      tone: counts.slaBreachedLeads > 0 ? 'danger' : 'default',
    },
    {
      label: 'Open disputes',
      value: counts.openDisputes,
      href: '/admin/disputes',
      hint: 'Disputes in OPEN or UNDER_REVIEW',
      icon: <AlertTriangle className="h-4 w-4" />,
      tone: counts.openDisputes > 0 ? 'danger' : 'default',
    },
    {
      label: 'Bookings awaiting verification',
      value: counts.bookingsAwaitingVerification,
      href: '/admin/bookings?status=SUBMITTED',
      hint: 'SUBMITTED bookings pending tier lock & ledger approval',
      icon: <CheckCircle2 className="h-4 w-4" />,
      tone: counts.bookingsAwaitingVerification > 0 ? 'warning' : 'default',
    },
    {
      label: 'Expiring compliance (<= 30d)',
      value: counts.expiringDocs,
      href: '/admin/compliance',
      hint: `${meta.expiringComplianceDocs} document${meta.expiringComplianceDocs === 1 ? '' : 's'} · ${meta.expiringProjectReras} project RERA${meta.expiringProjectReras === 1 ? '' : 's'}`,
      icon: <Clock className="h-4 w-4" />,
      tone: counts.expiringDocs > 0 ? 'warning' : 'default',
    },
  ] as const;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-navy/5 text-navy">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-semibold text-navy">Pending operations queues</p>
            <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
              Generated {formatDateTime(meta.generatedAt)} · expiring cutoff{' '}
              {formatDate(meta.expiringCutoffDate)}
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="button" variant="outline" onClick={reload} className="w-full sm:w-auto">
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
          <Link
            href="/admin/bookings?status=SUBMITTED"
            className={buttonVariants({ variant: 'accent', className: 'w-full sm:w-auto' })}
          >
            Review booking queue
          </Link>
        </div>
      </div>

      {error ? <ApiErrorAlert error={error} /> : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {queueCards.map((card) => (
          <Link key={card.label} href={card.href} className="group">
            <Card
              className={
                card.tone === 'danger'
                  ? 'h-full border-danger/30 bg-danger/5 transition-shadow group-hover:shadow-md'
                  : card.tone === 'warning'
                    ? 'h-full border-warning/30 bg-warning/5 transition-shadow group-hover:shadow-md'
                    : 'h-full transition-shadow group-hover:shadow-md'
              }
            >
              <CardContent className="p-4">
                <div
                  className={
                    card.tone === 'danger'
                      ? 'flex items-center justify-between text-danger'
                      : card.tone === 'warning'
                        ? 'flex items-center justify-between text-warning'
                        : 'flex items-center justify-between text-navy'
                  }
                >
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                    {card.label}
                  </p>
                  {card.icon}
                </div>
                <p className="mt-2 text-2xl font-semibold text-navy tabular-nums">{card.value}</p>
                <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{card.hint}</p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="text-base">Bookings awaiting verification</CardTitle>
              <CardDescription className="mt-1 text-xs">
                Oldest SUBMITTED bookings first (up to 10 shown). Verify locks the tier and
                commission snapshot permanently inside a row-locked transaction.
              </CardDescription>
            </div>
            <Link
              href="/admin/bookings?status=SUBMITTED"
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              Open bookings queue
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          {pendingBookings.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border py-8 text-center">
              <p className="text-sm font-medium text-navy">No bookings awaiting verification.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Newly recorded builder bookings will appear here for tier lock and ledger approval.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[980px] border-collapse text-left text-xs">
                <thead className="bg-background/70 text-[11px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Booking</th>
                    <th className="px-3 py-2.5 font-medium">Buyer / lead</th>
                    <th className="px-3 py-2.5 font-medium">Project / builder</th>
                    <th className="px-3 py-2.5 font-medium">Partner</th>
                    <th className="px-3 py-2.5 text-right font-medium">Sale value</th>
                    <th className="px-3 py-2.5 font-medium">Submitted</th>
                    <th className="px-3 py-2.5 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-white">
                  {pendingBookings.map((booking) => (
                    <tr key={booking.id} className="align-top">
                      <td className="px-3 py-3">
                        <p className="font-mono font-semibold text-navy tabular-nums">
                          {booking.bookingCode}
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          Unit {booking.unitIdentifier}
                        </p>
                        <div className="mt-1">
                          <StatusBadge status={booking.status} />
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-navy">{booking.buyerFullName ?? '—'}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                          {booking.leadCode ?? '—'}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-navy">{booking.projectTitle ?? '—'}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {booking.builderBrandName ?? '—'}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-navy">{booking.partnerFullName ?? '—'}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {booking.partnerEmail ?? '—'}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right">
                        <p className="font-semibold text-navy tabular-nums">
                          {formatInrFromPaise(booking.saleValuePaise)}
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                          {booking.saleValuePaise} paise
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-muted-foreground tabular-nums">
                        {formatDateTime(booking.createdAt)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <Link
                          href="/admin/bookings?status=SUBMITTED"
                          className={buttonVariants({ variant: 'outline', size: 'sm' })}
                        >
                          Review &amp; verify
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
