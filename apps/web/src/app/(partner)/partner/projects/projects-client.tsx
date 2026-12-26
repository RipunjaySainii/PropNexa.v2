'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Bookmark, Lock, MapPin, ShieldCheck } from 'lucide-react';
import { PortalEmptyState, PortalErrorState, PortalLoadingState } from '@/components/portal-states';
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
import { ApiError, apiRequest } from '@/lib/api-client';
import {
  formatBps,
  formatDate,
  formatInrFromPaise,
  humanizeEnum,
} from '@/lib/format';
import { usePortalData } from '@/lib/use-portal-data';

interface PartnerMandateProjection {
  id: string;
  projectId: string;
  route: 'DIRECT' | 'PLATFORM';
  versionNumber: number;
  builderCommissionBps: number;
  basePlatformRetentionBps: number;
  tierDiscountsAllowed: boolean;
  qualifyingEvent: string;
  paymentTimelineDays: number;
  deductionsNote: string | null;
  leadProtectionDays: number;
  builderSlaHours: number;
  effectiveFrom: string;
  appliedRetentionBps: number;
  tierUsedForProjection: string;
  projectedGrossCommissionMinPaise: string;
  projectedGrossCommissionMaxPaise: string;
  projectedPlatformShareMinPaise: string;
  projectedPlatformShareMaxPaise: string;
  projectedPartnerShareMinPaise: string;
  projectedPartnerShareMaxPaise: string;
}

interface PartnerProject {
  id: string;
  slug: string;
  title: string;
  description: string;
  builderBrandName: string;
  city: string;
  state: string;
  stateCode: string;
  category: string;
  locality: string;
  possessionStatus: string;
  expectedPossessionDate: string | null;
  priceMinPaise: string;
  priceMaxPaise: string;
  reraRegistrationNumber: string | null;
  reraShortCode: string | null;
  reraAuthorityName: string | null;
  reraPortalUrl: string | null;
  reraValidUntil: string | null;
  isReraExempt: boolean;
  inventoryUpdatedAt: string | null;
  isSaved?: boolean;
  commissionMandates: PartnerMandateProjection[];
}

interface PartnerProjectsResponse {
  data: PartnerProject[];
  partnerTier: {
    tier: string;
    retentionBps: number;
    rollingVerifiedBookings: number;
  };
}

export function PartnerProjectsClient() {
  const { data, error, loading, reload } =
    usePortalData<PartnerProjectsResponse>('/partner/projects');
  const [savedOnly, setSavedOnly] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<unknown>(null);

  async function handleToggleSave(project: PartnerProject) {
    setSaveError(null);
    setSavingId(project.id);
    try {
      await apiRequest(`/partner/projects/${project.id}/save`, {
        method: project.isSaved ? 'DELETE' : 'POST',
      });
      await reload();
    } catch (err) {
      setSaveError(err);
    } finally {
      setSavingId(null);
    }
  }

  if (loading && !data) {
    return <PortalLoadingState message="Loading live projects and mandate terms…" />;
  }

  if (error instanceof ApiError && error.code === 'PARTNER_KYC_REQUIRED') {
    return (
      <Card>
        <CardHeader>
          <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-warning/10 text-warning">
            <Lock className="h-5 w-5" />
          </span>
          <CardTitle>KYC approval required</CardTitle>
          <CardDescription>
            Partner KYC must be APPROVED before commercial commission terms can be viewed.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Link href="/partner/profile" className={buttonVariants({ variant: 'accent' })}>
            Go to profile & KYC
          </Link>
        </CardContent>
      </Card>
    );
  }

  if (error && !data) {
    return <PortalErrorState error={error} onRetry={reload} />;
  }

  if (!data) {
    return (
      <PortalEmptyState
        title="Project terms are unavailable"
        description="No live project response was returned for your account. Reload to try again."
      >
        <Button type="button" variant="outline" onClick={reload}>
          Reload projects
        </Button>
      </PortalEmptyState>
    );
  }

  const savedCount = data.data.filter((project) => project.isSaved).length;
  const visibleProjects = savedOnly
    ? data.data.filter((project) => project.isSaved)
    : data.data;

  return (
    <div className="space-y-6">
      <Card className="border-emerald/25">
        <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald/10 text-emerald">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-navy">
                Your current tier: {data.partnerTier.tier}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Platform retention{' '}
                <span className="font-medium text-navy tabular-nums">
                  {formatBps(data.partnerTier.retentionBps)} ({data.partnerTier.retentionBps} bps)
                </span>{' '}
                · Verified bookings in trailing 90 days:{' '}
                <span className="font-medium text-navy tabular-nums">
                  {data.partnerTier.rollingVerifiedBookings}
                </span>
              </p>
            </div>
          </div>
          <p className="max-w-xs text-[11px] leading-relaxed text-muted-foreground">
            Projections apply your current tier only to PLATFORM mandates that allow tier
            discounts. DIRECT routes always carry 0 bps platform retention.
          </p>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-border bg-white p-1">
          <button
            type="button"
            onClick={() => setSavedOnly(false)}
            className={
              !savedOnly
                ? 'rounded-md bg-navy px-3 py-1.5 text-xs font-medium text-white'
                : 'rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-navy'
            }
          >
            All Live Projects ({data.data.length})
          </button>
          <button
            type="button"
            onClick={() => setSavedOnly(true)}
            className={
              savedOnly
                ? 'rounded-md bg-navy px-3 py-1.5 text-xs font-medium text-white'
                : 'rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-navy'
            }
          >
            Saved Projects ({savedCount})
          </button>
        </div>
      </div>

      {saveError ? (
        <Alert variant="error">
          {saveError instanceof Error ? saveError.message : 'Unable to update saved project.'}
        </Alert>
      ) : null}

      {visibleProjects.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center">
            <p className="text-sm font-medium text-navy">
              {savedOnly ? 'No saved projects yet.' : 'No live projects are available yet.'}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {savedOnly
                ? 'Bookmark projects from the live catalogue to keep your active selling shortlist here.'
                : 'Approved projects will appear here with their active commission mandates.'}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-5">
          {visibleProjects.map((project) => (
            <Card key={project.id}>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-xl">{project.title}</CardTitle>
                      <Badge variant="outline">{project.category}</Badge>
                      <Button
                        type="button"
                        size="sm"
                        variant={project.isSaved ? 'accent' : 'outline'}
                        disabled={savingId === project.id}
                        onClick={() => void handleToggleSave(project)}
                      >
                        <Bookmark className="h-3.5 w-3.5" />
                        {project.isSaved ? 'Saved' : 'Save'}
                      </Button>
                    </div>
                    <p className="mt-1.5 text-sm text-muted-foreground">
                      {project.builderBrandName} ·{' '}
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" />
                        {project.locality}, {project.city}, {project.state}
                      </span>
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold text-navy tabular-nums">
                      {formatInrFromPaise(project.priceMinPaise)} –{' '}
                      {formatInrFromPaise(project.priceMaxPaise)}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                      {project.isReraExempt
                        ? 'RERA exempt'
                        : `RERA ${project.reraRegistrationNumber ?? '—'}`}
                    </p>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                  {project.description}
                </p>

                <div className="grid gap-4 lg:grid-cols-2">
                  {project.commissionMandates.length === 0 ? (
                    <Alert variant="warning" className="lg:col-span-2">
                      No active commission mandate is published for this project yet.
                    </Alert>
                  ) : (
                    project.commissionMandates.map((mandate) => (
                      <div
                        key={mandate.id}
                        className="rounded-xl border border-border bg-background/50 p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant={mandate.route === 'DIRECT' ? 'amber' : 'emerald'}>
                              {mandate.route}
                            </Badge>
                            <span className="text-xs text-muted-foreground tabular-nums">
                              Mandate v{mandate.versionNumber}
                            </span>
                          </div>
                          <span className="text-[11px] text-muted-foreground tabular-nums">
                            Effective {formatDate(mandate.effectiveFrom)}
                          </span>
                        </div>

                        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                          <div>
                            <dt className="text-muted-foreground">Builder commission</dt>
                            <dd className="mt-0.5 font-semibold text-navy tabular-nums">
                              {formatBps(mandate.builderCommissionBps)} ({mandate.builderCommissionBps} bps)
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Applied retention</dt>
                            <dd className="mt-0.5 font-semibold text-navy tabular-nums">
                              {formatBps(mandate.appliedRetentionBps)} ({mandate.appliedRetentionBps} bps)
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Base retention</dt>
                            <dd className="mt-0.5 text-navy tabular-nums">
                              {formatBps(mandate.basePlatformRetentionBps)} · tier discounts{' '}
                              {mandate.tierDiscountsAllowed ? 'allowed' : 'not applied'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Tier used for projection</dt>
                            <dd className="mt-0.5 text-navy tabular-nums">
                              {mandate.route === 'DIRECT'
                                ? 'Not applicable (DIRECT)'
                                : mandate.tierUsedForProjection}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Qualifying event</dt>
                            <dd className="mt-0.5 text-navy">
                              {humanizeEnum(mandate.qualifyingEvent)}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Payment timeline</dt>
                            <dd className="mt-0.5 text-navy tabular-nums">
                              {mandate.paymentTimelineDays} days
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Lead protection</dt>
                            <dd className="mt-0.5 text-navy tabular-nums">
                              {mandate.leadProtectionDays} days
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Builder SLA</dt>
                            <dd className="mt-0.5 text-navy tabular-nums">
                              {mandate.builderSlaHours} hours
                            </dd>
                          </div>
                        </dl>

                        <div className="mt-4 space-y-2 rounded-lg border border-emerald/20 bg-emerald/5 p-3">
                          <div>
                            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                              Projected partner share (gross, before tax/deductions)
                            </p>
                            <p className="mt-0.5 text-sm font-semibold text-navy tabular-nums">
                              {formatInrFromPaise(mandate.projectedPartnerShareMinPaise)} –{' '}
                              {formatInrFromPaise(mandate.projectedPartnerShareMaxPaise)}
                            </p>
                          </div>
                          <div className="grid gap-2 sm:grid-cols-2">
                            <div>
                              <p className="text-[11px] text-muted-foreground">
                                Gross commission to partner pool
                              </p>
                              <p className="text-xs font-medium text-navy tabular-nums">
                                {formatInrFromPaise(mandate.projectedGrossCommissionMinPaise)} –{' '}
                                {formatInrFromPaise(mandate.projectedGrossCommissionMaxPaise)}
                              </p>
                            </div>
                            <div>
                              <p className="text-[11px] text-muted-foreground">
                                Projected platform share
                              </p>
                              <p className="text-xs font-medium text-navy tabular-nums">
                                {formatInrFromPaise(mandate.projectedPlatformShareMinPaise)} –{' '}
                                {formatInrFromPaise(mandate.projectedPlatformShareMaxPaise)}
                              </p>
                            </div>
                          </div>
                          {mandate.deductionsNote ? (
                            <p className="text-[11px] leading-relaxed text-muted-foreground">
                              Deductions note: {mandate.deductionsNote}
                            </p>
                          ) : null}
                        </div>

                        <div className="mt-3">
                          <Link
                            href={`/partner/leads?projectId=${project.id}&route=${mandate.route}`}
                            className={buttonVariants({
                              variant: 'accent',
                              size: 'sm',
                              className: 'w-full sm:w-auto',
                            })}
                          >
                            Register buyer lead via {mandate.route}
                          </Link>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="flex flex-wrap gap-3 border-t border-border pt-3">
                  <Link
                    href={`/projects/${project.slug}`}
                    className={buttonVariants({ variant: 'outline', size: 'sm' })}
                  >
                    View public project page
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
