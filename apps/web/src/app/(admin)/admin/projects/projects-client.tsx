'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Eye, Image as ImageIcon, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import {
  PROJECT_APPROVAL_STATUSES,
  type ProjectApprovalStatus,
  type ProjectReviewDecision,
} from '@propnexa/shared';
import { ApiErrorAlert } from '@/components/api-error-alert';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { apiRequest } from '@/lib/api-client';
import {
  formatBps,
  formatDate,
  formatDateTime,
  formatInrFromPaise,
  humanizeEnum,
} from '@/lib/format';
import { usePortalData } from '@/lib/use-portal-data';
import type { PaginatedMeta } from '../admin-types';

interface AdminProjectMedia {
  id: string;
  mediaType: string;
  title: string | null;
  isPublic: boolean;
  isApproved: boolean;
  sortOrder: number;
  createdAt: string;
}

interface AdminProjectMandate {
  id: string;
  route: string;
  versionNumber: number;
  isActive: boolean;
  builderCommissionBps: number;
  basePlatformRetentionBps: number;
  tierDiscountsAllowed: boolean;
  effectiveFrom: string;
  effectiveTo: string | null;
}

interface AdminProjectRow {
  id: string;
  slug: string;
  title: string;
  approvalStatus: ProjectApprovalStatus;
  isFeatured: boolean;
  featuredUntil: string | null;
  builderId: string;
  builderBrandName: string;
  city: string;
  state: string;
  stateCode: string;
  locality: string;
  possessionStatus: string;
  expectedPossessionDate: string | null;
  priceMinPaise: string;
  priceMaxPaise: string;
  isReraExempt: boolean;
  reraExemptionReason: string | null;
  reraRegistrationNumber: string | null;
  reraShortCode: string | null;
  reraAuthorityName: string | null;
  reraPortalUrl: string | null;
  reraValidUntil: string | null;
  rejectionReason: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  inventoryUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  media: AdminProjectMedia[];
  mandates: AdminProjectMandate[];
}

interface ProjectListResponse {
  data: AdminProjectRow[];
  meta: PaginatedMeta;
}

const ALLOWED_DECISIONS: Record<ProjectApprovalStatus, ProjectReviewDecision[]> = {
  DRAFT: [],
  PENDING_REVIEW: ['APPROVE', 'REJECT'],
  LIVE: ['PAUSE', 'ARCHIVE'],
  PAUSED: ['RESUME', 'ARCHIVE'],
  REJECTED: ['ARCHIVE'],
  ARCHIVED: [],
};

export function AdminProjectsClient() {
  const [statusFilter, setStatusFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);

  const query = new URLSearchParams();
  if (statusFilter) query.set('status', statusFilter);
  if (appliedSearch.trim()) query.set('search', appliedSearch.trim());
  if (page > 1) query.set('page', String(page));
  const queryString = query.toString();

  const { data, error, loading, reload } = usePortalData<ProjectListResponse>(
    `/admin/projects${queryString ? `?${queryString}` : ''}`,
  );

  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [decision, setDecision] = useState<ProjectReviewDecision>('APPROVE');
  const [reason, setReason] = useState('');
  const [featured, setFeatured] = useState(false);
  const [featuredUntilDate, setFeaturedUntilDate] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState<unknown>(null);
  const [reviewSuccess, setReviewSuccess] = useState<string | null>(null);

  const [mediaBusyId, setMediaBusyId] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<unknown>(null);
  const [mediaSuccess, setMediaSuccess] = useState<string | null>(null);

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput);
  }

  function startReview(row: AdminProjectRow) {
    const allowed = ALLOWED_DECISIONS[row.approvalStatus] ?? [];
    setReviewingId(row.id);
    setDecision(allowed[0] ?? 'APPROVE');
    setReason('');
    setFeatured(row.isFeatured);
    setFeaturedUntilDate(row.featuredUntil ? row.featuredUntil.slice(0, 10) : '');
    setReviewError(null);
    setReviewSuccess(null);
  }

  async function handleReview(event: FormEvent<HTMLFormElement>, row: AdminProjectRow) {
    event.preventDefault();
    setReviewError(null);
    setReviewSuccess(null);
    setReviewBusy(true);
    try {
      await apiRequest(`/admin/projects/${row.id}/review`, {
        method: 'POST',
        body: {
          decision,
          reason: reason.trim() || undefined,
          isFeatured: featured,
          featuredUntil:
            featured && featuredUntilDate ? `${featuredUntilDate}T23:59:59.000Z` : null,
        },
      });
      setReviewSuccess(
        `${row.title}: ${humanizeEnum(decision)} applied${decision === 'APPROVE' || decision === 'RESUME' ? ' and status moved to LIVE' : ''}.`,
      );
      setReviewingId(null);
      setReason('');
      reload();
    } catch (err) {
      setReviewError(err);
    } finally {
      setReviewBusy(false);
    }
  }

  async function handleMediaDecision(
    project: AdminProjectRow,
    media: AdminProjectMedia,
    nextDecision: 'APPROVE' | 'REJECT',
  ) {
    setMediaError(null);
    setMediaSuccess(null);
    setMediaBusyId(media.id);
    try {
      await apiRequest(`/admin/projects/${project.id}/media/${media.id}`, {
        method: 'PATCH',
        body: { decision: nextDecision },
      });
      setMediaSuccess(
        `${media.title || humanizeEnum(media.mediaType)}: ${
          nextDecision === 'APPROVE' ? 'approved for public display' : 'approval revoked'
        }.`,
      );
      reload();
    } catch (err) {
      setMediaError(err);
    } finally {
      setMediaBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="flex flex-wrap items-end gap-4 p-4">
          <div className="space-y-1">
            <Label htmlFor="project-status-filter">Approval status</Label>
            <Select
              id="project-status-filter"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value);
                setPage(1);
              }}
              className="w-48"
            >
              <option value="">All statuses</option>
              {PROJECT_APPROVAL_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </Select>
          </div>
          <form onSubmit={applySearch} className="flex flex-1 flex-wrap items-end gap-2">
            <div className="min-w-48 flex-1 space-y-1">
              <Label htmlFor="project-search">Search</Label>
              <Input
                id="project-search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Title, locality or builder brand"
                maxLength={200}
              />
            </div>
            <Button type="submit" variant="default">
              <Search className="h-4 w-4" />
              Apply
            </Button>
          </form>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSearchInput('');
              setAppliedSearch('');
              setStatusFilter('');
              setPage(1);
              reload();
            }}
          >
            <RefreshCw className="h-4 w-4" />
            Reset
          </Button>
          {data ? (
            <p className="ml-auto text-xs text-muted-foreground tabular-nums">
              {data.meta.total} project{data.meta.total === 1 ? '' : 's'} · page {data.meta.page} of{' '}
              {Math.max(data.meta.totalPages, 1)}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {reviewSuccess ? <Alert variant="success">{reviewSuccess}</Alert> : null}
      {mediaSuccess ? <Alert variant="success">{mediaSuccess}</Alert> : null}
      {mediaError ? <ApiErrorAlert error={mediaError} /> : null}

      {loading && !data ? (
        <Card aria-busy="true">
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Loading project approval queue…
          </CardContent>
        </Card>
      ) : null}

      {error && !data ? (
        <div className="space-y-3">
          <ApiErrorAlert error={error} />
          <Button type="button" variant="outline" onClick={reload}>
            Retry
          </Button>
        </div>
      ) : null}

      {data && data.data.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No projects match the current filters.
          </CardContent>
        </Card>
      ) : null}

      {data?.data.map((row) => {
        const allowed = ALLOWED_DECISIONS[row.approvalStatus] ?? [];
        const isReviewing = reviewingId === row.id;
        return (
          <Card key={row.id}>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="text-lg">{row.title}</CardTitle>
                    <StatusBadge status={row.approvalStatus} />
                    {row.isFeatured ? (
                      <Badge variant="emerald">
                        Featured
                        {row.featuredUntil ? ` until ${formatDate(row.featuredUntil)}` : ''}
                      </Badge>
                    ) : null}
                    <Badge variant="outline">{humanizeEnum(row.possessionStatus)}</Badge>
                  </div>
                  <CardDescription className="mt-1">
                    {row.builderBrandName} · {row.locality}, {row.city}, {row.state} ({row.stateCode})
                  </CardDescription>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold text-navy tabular-nums">
                    {formatInrFromPaise(row.priceMinPaise)} – {formatInrFromPaise(row.priceMaxPaise)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                    Updated {formatDateTime(row.updatedAt)}
                  </p>
                  {row.submittedAt ? (
                    <p className="text-[11px] text-muted-foreground tabular-nums">
                      Submitted {formatDateTime(row.submittedAt)}
                    </p>
                  ) : null}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {row.rejectionReason ? (
                <Alert variant="warning">
                  <span className="font-medium">Review note:</span> {row.rejectionReason}
                </Alert>
              ) : null}

              <div className="rounded-lg border border-border bg-background/40 p-3">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-navy">
                  <ShieldCheck className="h-4 w-4 text-emerald" />
                  RERA compliance
                </p>
                {row.isReraExempt ? (
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    Exempt: {row.reraExemptionReason || 'No exemption reason recorded.'}
                  </p>
                ) : (
                  <dl className="mt-1.5 grid gap-x-4 gap-y-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <dt className="text-muted-foreground">Registration number</dt>
                      <dd className="mt-0.5 font-mono text-navy tabular-nums">
                        {row.reraRegistrationNumber ?? 'Missing'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Short code (Order 108)</dt>
                      <dd className="mt-0.5 font-mono text-navy tabular-nums">
                        {row.reraShortCode ?? '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Authority</dt>
                      <dd className="mt-0.5 text-navy">{row.reraAuthorityName ?? '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Valid until</dt>
                      <dd className="mt-0.5 text-navy tabular-nums">
                        {formatDate(row.reraValidUntil)}
                      </dd>
                    </div>
                  </dl>
                )}
              </div>

              <div>
                <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <ImageIcon className="h-3.5 w-3.5" />
                  Media items ({row.media.length}) — explicit approval required before public display
                </p>
                {row.media.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No media uploaded for this project.</p>
                ) : (
                  <ul className="space-y-2">
                    {row.media.map((media) => (
                      <li
                        key={media.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-white p-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-sm font-medium text-navy">
                              {media.title || `${humanizeEnum(media.mediaType)} #${media.sortOrder}`}
                            </p>
                            <Badge variant="outline">{humanizeEnum(media.mediaType)}</Badge>
                            {media.isApproved ? (
                              <Badge variant="emerald">Approved</Badge>
                            ) : (
                              <Badge variant="amber">Pending approval</Badge>
                            )}
                            <Badge variant={media.isPublic ? 'outline' : 'slate'}>
                              Public flag {media.isPublic ? 'on' : 'off'}
                            </Badge>
                          </div>
                          <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                            Added {formatDate(media.createdAt)} · sort {media.sortOrder}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {media.isApproved ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={mediaBusyId === media.id}
                              onClick={() => void handleMediaDecision(row, media, 'REJECT')}
                            >
                              Revoke approval
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              variant="accent"
                              size="sm"
                              disabled={mediaBusyId === media.id}
                              onClick={() => void handleMediaDecision(row, media, 'APPROVE')}
                            >
                              {mediaBusyId === media.id ? 'Approving…' : 'Approve public'}
                            </Button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Commission mandates ({row.mandates.length})
                </p>
                {row.mandates.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No mandate versions configured yet. Manage them from the Mandates tab.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {row.mandates.map((mandate) => (
                      <div
                        key={mandate.id}
                        className="rounded-lg border border-border bg-background/40 px-3 py-2 text-[11px]"
                      >
                        <span className="font-semibold text-navy tabular-nums">
                          {mandate.route} v{mandate.versionNumber}
                        </span>{' '}
                        <Badge variant={mandate.isActive ? 'emerald' : 'slate'}>
                          {mandate.isActive ? 'Active' : 'Closed'}
                        </Badge>
                        <p className="mt-1 text-muted-foreground tabular-nums">
                          Builder {formatBps(mandate.builderCommissionBps)} · Base retention{' '}
                          {formatBps(mandate.basePlatformRetentionBps)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {allowed.length > 0 ? (
                isReviewing ? (
                  <form
                    onSubmit={(event) => void handleReview(event, row)}
                    className="space-y-4 rounded-xl border border-border bg-background/40 p-4"
                  >
                    {reviewError ? <ApiErrorAlert error={reviewError} /> : null}
                    <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
                      <div className="space-y-1">
                        <Label htmlFor={`project-decision-${row.id}`}>Decision</Label>
                        <Select
                          id={`project-decision-${row.id}`}
                          value={decision}
                          onChange={(event) =>
                            setDecision(event.target.value as ProjectReviewDecision)
                          }
                        >
                          {allowed.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`project-reason-${row.id}`}>
                          Reason {decision === 'APPROVE' || decision === 'RESUME' ? '(optional)' : '(recommended)'}
                        </Label>
                        <Textarea
                          id={`project-reason-${row.id}`}
                          value={reason}
                          onChange={(event) => setReason(event.target.value)}
                          className="min-h-16"
                          maxLength={2000}
                        />
                      </div>
                    </div>

                    <div className="rounded-lg border border-border bg-white p-3">
                      <p className="text-xs font-semibold text-navy">Featured placement</p>
                      <div className="mt-2 flex flex-wrap items-end gap-4">
                        <label className="flex items-center gap-2 text-xs font-medium text-navy">
                          <input
                            type="checkbox"
                            checked={featured}
                            onChange={(event) => setFeatured(event.target.checked)}
                            className="h-4 w-4 rounded border-input accent-emerald"
                          />
                          Mark as featured
                        </label>
                        <div className="space-y-1">
                          <Label htmlFor={`featured-until-${row.id}`}>
                            Featured until (optional, expires end of day UTC)
                          </Label>
                          <Input
                            id={`featured-until-${row.id}`}
                            type="date"
                            value={featuredUntilDate}
                            onChange={(event) => setFeaturedUntilDate(event.target.value)}
                            disabled={!featured}
                            className="w-48"
                          />
                        </div>
                      </div>
                      <p className="mt-2 text-[11px] text-muted-foreground">
                        Leave the date blank for an open-ended featured placement. Expired featured
                        windows are excluded from the public featured filter automatically.
                      </p>
                    </div>

                    {decision === 'APPROVE' ? (
                      <Alert variant="info">
                        Approving requires a valid RERA registration number (or documented exemption
                        reason) and moves the project to LIVE. Only media explicitly approved above
                        is exposed publicly.
                      </Alert>
                    ) : null}

                    <div className="flex flex-wrap gap-2">
                      <Button type="submit" variant="accent" size="sm" disabled={reviewBusy}>
                        {reviewBusy ? 'Applying…' : `Apply ${decision}`}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={reviewBusy}
                        onClick={() => setReviewingId(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <Button type="button" variant="outline" size="sm" onClick={() => startReview(row)}>
                      <Eye className="h-3.5 w-3.5" />
                      Review project
                    </Button>
                    {row.approvalStatus === 'LIVE' ? (
                      <Link
                        href={`/projects/${row.slug}`}
                        className={buttonVariants({ variant: 'ghost', size: 'sm' })}
                      >
                        View public page
                      </Link>
                    ) : null}
                  </div>
                )
              ) : (
                <p className="text-xs text-muted-foreground">
                  {row.approvalStatus === 'DRAFT'
                    ? 'Draft projects are not reviewable until the builder submits them.'
                    : `No review transitions are available from status ${row.approvalStatus.replaceAll('_', ' ')}.`}
                </p>
              )}
            </CardContent>
          </Card>
        );
      })}

      {data && data.meta.totalPages > 1 ? (
        <div className="flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
          >
            Previous
          </Button>
          <span className="text-xs text-muted-foreground tabular-nums">
            Page {data.meta.page} of {data.meta.totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page >= data.meta.totalPages}
            onClick={() => setPage((value) => value + 1)}
          >
            Next
          </Button>
        </div>
      ) : null}
    </div>
  );
}
