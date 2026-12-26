'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  MapPin,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { PortalEmptyState, PortalErrorState, PortalLoadingState } from '@/components/portal-states';
import { SlaCountdown } from '@/components/sla-countdown';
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
import { formatDateTime } from '@/lib/format';
import type { BuilderDashboardResponse } from '@/lib/lead-types';
import { usePortalData } from '@/lib/use-portal-data';

export function BuilderDashboardClient() {
  const { data, error, loading, reload } =
    usePortalData<BuilderDashboardResponse>('/builder/dashboard');

  if (loading && !data) {
    return <PortalLoadingState message="Loading builder dashboard metrics…" />;
  }

  if (error && !data) {
    return <PortalErrorState error={error} onRetry={reload} />;
  }

  if (!data) {
    return (
      <PortalEmptyState
        title="Builder metrics are unavailable"
        description="No dashboard metrics were returned for your builder workspace. Reload to try again."
      >
        <Button type="button" variant="outline" onClick={reload}>
          Reload dashboard
        </Button>
      </PortalEmptyState>
    );
  }

  const { metrics, slaAlerts, projectAnalytics = [], partnerPerformance = [], generatedAt } = data;

  const metricCards: Array<{
    label: string;
    value: number;
    hint: string;
    icon: ReactNode;
    tone?: 'danger' | 'warning' | 'emerald' | 'default';
  }> = [
    {
      label: 'Pending SLA leads',
      value: metrics.pendingSlaLeads,
      hint: 'SUBMITTED — awaiting accept or reject',
      icon: <Clock className="h-4 w-4" />,
      tone: metrics.pendingSlaLeads > 0 ? 'warning' : 'default',
    },
    {
      label: 'Overdue SLA leads',
      value: metrics.overdueSlaLeads,
      hint: 'SUBMITTED past the 48h SLA due time',
      icon: <ShieldAlert className="h-4 w-4" />,
      tone: metrics.overdueSlaLeads > 0 ? 'danger' : 'default',
    },
    {
      label: 'Accepted leads',
      value: metrics.acceptedLeads,
      hint: 'Protection window active',
      icon: <CheckCircle2 className="h-4 w-4" />,
    },
    {
      label: 'Site-visit stage',
      value: metrics.siteVisitLeads,
      hint: 'Currently at SITE_VISIT',
      icon: <MapPin className="h-4 w-4" />,
    },
    {
      label: 'Negotiation stage',
      value: metrics.negotiationLeads,
      hint: 'Currently at NEGOTIATION',
      icon: <FileText className="h-4 w-4" />,
    },
    {
      label: 'Total site visits',
      value: metrics.totalSiteVisits,
      hint: 'Leads that reached SITE_VISIT',
      icon: <MapPin className="h-4 w-4" />,
    },
    {
      label: 'Bookings awaiting verification',
      value: metrics.bookingsAwaitingVerification,
      hint: 'Submitted bookings pending operations review',
      icon: <CheckCircle2 className="h-4 w-4" />,
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald/10 text-emerald">
            <Clock className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-semibold text-navy">Lead SLA &amp; pipeline overview</p>
            <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
              Live counts generated {formatDateTime(generatedAt)}
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            onClick={reload}
            className="w-full sm:w-auto"
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
          <Link
            href="/builder/leads"
            className={buttonVariants({
              variant: 'accent',
              className: 'w-full sm:w-auto',
            })}
          >
            Open lead inbox
          </Link>
        </div>
      </div>

      {error ? <ApiErrorAlert error={error} /> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {metricCards.map((card) => (
          <Card
            key={card.label}
            className={
              card.tone === 'danger'
                ? 'border-danger/30 bg-danger/5'
                : card.tone === 'warning'
                  ? 'border-warning/30 bg-warning/5'
                  : undefined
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
              <p className="mt-2 text-2xl font-semibold text-navy tabular-nums">
                {card.value}
              </p>
              <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{card.hint}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-warning/10 text-warning">
              <AlertTriangle className="h-4 w-4" />
            </span>
            <div>
              <CardTitle className="text-base">SLA alerts — leads awaiting action</CardTitle>
              <CardDescription className="mt-1 text-xs">
                Submitted leads ordered by SLA due time. Accept or reject before the SLA deadline
                to keep your response record clean.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {slaAlerts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border py-8 text-center">
              <p className="text-sm font-medium text-navy">No leads awaiting SLA action.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                New consented buyer leads will appear here as soon as partners submit them.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {slaAlerts.map((alert) => (
                <div
                  key={alert.leadId}
                  className={
                    alert.overdue
                      ? 'flex flex-col gap-3 rounded-xl border border-danger/25 bg-danger/5 p-4 sm:flex-row sm:items-center sm:justify-between'
                      : 'flex flex-col gap-3 rounded-xl border border-border bg-white p-4 sm:flex-row sm:items-center sm:justify-between'
                  }
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-navy tabular-nums">
                        {alert.leadCode}
                      </span>
                      {alert.overdue ? (
                        <Badge variant="danger">Overdue</Badge>
                      ) : (
                        <Badge variant="amber">Awaiting response</Badge>
                      )}
                    </div>
                    <p className="mt-1 truncate text-sm font-medium text-navy">
                      {alert.buyerFullName}
                    </p>
                    <p className="text-xs text-muted-foreground">{alert.projectTitle}</p>
                  </div>
                  <div className="flex flex-col items-start gap-2 sm:items-end">
                    <SlaCountdown slaDueAt={alert.slaDueAt} status="SUBMITTED" />
                    <Link
                      href="/builder/leads"
                      className={buttonVariants({
                        variant: 'outline',
                        size: 'sm',
                        className: 'w-full sm:w-auto',
                      })}
                    >
                      Open lead inbox
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Project Analytics</CardTitle>
            <CardDescription>
              Lead funnel and booking conversion across your projects.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {projectAnalytics.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border bg-muted/40 p-4 text-sm text-muted-foreground">
                No projects found yet for this builder account.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="py-2 pr-3 font-medium">Project</th>
                      <th className="px-2 py-2 text-right font-medium">Leads</th>
                      <th className="px-2 py-2 text-right font-medium">Accepted</th>
                      <th className="px-2 py-2 text-right font-medium">Booked</th>
                      <th className="pl-2 py-2 text-right font-medium">Conv.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {projectAnalytics.map((project) => (
                      <tr key={project.projectId}>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-navy">{project.projectTitle}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {project.approvalStatus}
                          </div>
                        </td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-navy">
                          {project.totalLeads}
                        </td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-navy">
                          {project.acceptedLeads}
                        </td>
                        <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-emerald">
                          {project.bookedLeads}
                        </td>
                        <td className="pl-2 py-2.5 text-right tabular-nums text-navy">
                          {(project.conversionRateBps / 100).toFixed(2)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Partner Performance</CardTitle>
            <CardDescription>
              Top registered partners ranked by verified pipeline and lead volume.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {partnerPerformance.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border bg-muted/40 p-4 text-sm text-muted-foreground">
                No partner leads have been submitted to your projects yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="py-2 pr-3 font-medium">Partner</th>
                      <th className="px-2 py-2 text-right font-medium">Leads</th>
                      <th className="px-2 py-2 text-right font-medium">Accepted</th>
                      <th className="px-2 py-2 text-right font-medium">Booked</th>
                      <th className="pl-2 py-2 text-right font-medium">Conv.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {partnerPerformance.map((partner) => (
                      <tr key={partner.partnerUserId}>
                        <td className="py-2.5 pr-3 font-medium text-navy">
                          {partner.partnerName}
                        </td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-navy">
                          {partner.totalLeads}
                        </td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-navy">
                          {partner.acceptedLeads}
                        </td>
                        <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-emerald">
                          {partner.bookedLeads}
                        </td>
                        <td className="pl-2 py-2.5 text-right tabular-nums text-navy">
                          {(partner.conversionRateBps / 100).toFixed(2)}%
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
    </div>
  );
}
