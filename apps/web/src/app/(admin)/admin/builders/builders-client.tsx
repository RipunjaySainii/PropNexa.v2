'use client';

import { useState, type FormEvent } from 'react';
import { Building2, Download, RefreshCw } from 'lucide-react';
import {
  VERIFICATION_STATUSES,
  type BuilderReviewDecision,
} from '@propnexa/shared';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { StatusBadge } from '@/components/status-badge';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { apiRequest, downloadApiFile } from '@/lib/api-client';
import { formatDateTime, humanizeEnum } from '@/lib/format';
import { usePortalData } from '@/lib/use-portal-data';
import type { AdminDocumentSummary, PaginatedMeta } from '../admin-types';

interface BuilderRow {
  id: string;
  legalName: string;
  brandName: string;
  cinOrLlpin: string | null;
  gstin: string | null;
  authorizedSignatoryName: string;
  authorizedSignatoryEmail: string;
  registeredAddress: string;
  hqCityId: string | null;
  verificationStatus: string;
  rejectionReason: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
  documents: AdminDocumentSummary[];
}

interface BuilderListResponse {
  data: BuilderRow[];
  meta: PaginatedMeta;
}

const ALLOWED_DECISIONS: Record<string, BuilderReviewDecision[]> = {
  PENDING_REVIEW: ['APPROVE', 'REJECT', 'SUSPEND'],
  APPROVED: ['SUSPEND'],
};

export function AdminBuildersClient() {
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const query = new URLSearchParams();
  if (statusFilter) query.set('status', statusFilter);
  if (page > 1) query.set('page', String(page));
  const queryString = query.toString();

  const { data, error, loading, reload } = usePortalData<BuilderListResponse>(
    `/admin/builders${queryString ? `?${queryString}` : ''}`,
  );

  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [decision, setDecision] = useState<BuilderReviewDecision>('APPROVE');
  const [reason, setReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<unknown>(null);
  const [reviewSuccess, setReviewSuccess] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<unknown>(null);

  function startReview(row: BuilderRow) {
    const allowed = ALLOWED_DECISIONS[row.verificationStatus] ?? [];
    setReviewingId(row.id);
    setDecision(allowed[0] ?? 'APPROVE');
    setReason('');
    setReviewError(null);
    setReviewSuccess(null);
  }

  async function handleReview(event: FormEvent<HTMLFormElement>, row: BuilderRow) {
    event.preventDefault();
    setReviewError(null);
    setReviewSuccess(null);
    setBusyId(row.id);
    try {
      await apiRequest(`/admin/builders/${row.id}/review`, {
        method: 'POST',
        body: {
          decision,
          reason: reason.trim() || undefined,
        },
      });
      setReviewSuccess(`${row.brandName} review applied: ${humanizeEnum(decision)}.`);
      setReviewingId(null);
      setReason('');
      reload();
    } catch (err) {
      setReviewError(err);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDownload(doc: AdminDocumentSummary) {
    setDownloadError(null);
    setDownloadingId(doc.id);
    try {
      await downloadApiFile(`/documents/${doc.id}/download`, doc.originalFilename);
    } catch (err) {
      setDownloadError(err);
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="flex flex-wrap items-end gap-4 p-4">
          <div className="space-y-1">
            <Label htmlFor="builder-status-filter">Verification status</Label>
            <Select
              id="builder-status-filter"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value);
                setPage(1);
              }}
              className="w-52"
            >
              <option value="">All statuses</option>
              {VERIFICATION_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </Select>
          </div>
          <Button type="button" variant="outline" onClick={reload}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
          {data ? (
            <p className="ml-auto text-xs text-muted-foreground tabular-nums">
              {data.meta.total} builder{data.meta.total === 1 ? '' : 's'} · page {data.meta.page} of{' '}
              {Math.max(data.meta.totalPages, 1)}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {reviewSuccess ? <Alert variant="success">{reviewSuccess}</Alert> : null}
      {downloadError ? <ApiErrorAlert error={downloadError} /> : null}

      {loading && !data ? (
        <Card aria-busy="true">
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Loading builder verification queue…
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
            No builder records match this filter.
          </CardContent>
        </Card>
      ) : null}

      {data?.data.map((row) => {
        const allowed = ALLOWED_DECISIONS[row.verificationStatus] ?? [];
        const isReviewing = reviewingId === row.id;
        return (
          <Card key={row.id}>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="flex items-center gap-2 text-lg">
                      <Building2 className="h-5 w-5 text-emerald" />
                      {row.brandName}
                    </CardTitle>
                    <StatusBadge status={row.verificationStatus} />
                  </div>
                  <CardDescription className="mt-1">
                    {row.legalName} · Signatory {row.authorizedSignatoryName} ({row.authorizedSignatoryEmail})
                  </CardDescription>
                </div>
                <div className="text-right text-[11px] text-muted-foreground tabular-nums">
                  <p>Updated {formatDateTime(row.updatedAt)}</p>
                  <p>Created {formatDateTime(row.createdAt)}</p>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {row.rejectionReason ? (
                <Alert variant="warning">
                  <span className="font-medium">Current review note:</span> {row.rejectionReason}
                </Alert>
              ) : null}

              <dl className="grid gap-x-4 gap-y-2.5 text-xs sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <dt className="text-muted-foreground">CIN / LLPIN / GSTIN</dt>
                  <dd className="mt-0.5 font-mono text-navy tabular-nums">
                    {row.cinOrLlpin ?? '—'} · {row.gstin ?? '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Registered address</dt>
                  <dd className="mt-0.5 text-navy">{row.registeredAddress}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Verified at</dt>
                  <dd className="mt-0.5 text-navy tabular-nums">
                    {row.verifiedAt ? formatDateTime(row.verifiedAt) : '—'}
                  </dd>
                </div>
              </dl>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Compliance documents ({row.documents.length})
                </p>
                {row.documents.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No documents uploaded.</p>
                ) : (
                  <ul className="space-y-2">
                    {row.documents.map((doc) => (
                      <li
                        key={doc.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background/40 p-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-navy">
                            {doc.docType.replaceAll('_', ' ')}
                            {doc.docNumber ? (
                              <span className="ml-2 font-mono text-xs text-muted-foreground tabular-nums">
                                {doc.docNumber}
                              </span>
                            ) : null}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {doc.originalFilename}
                            {doc.sizeBytes ? ` · ${doc.sizeBytes} bytes` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge status={doc.verificationStatus} />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={downloadingId === doc.id}
                            onClick={() => void handleDownload(doc)}
                          >
                            <Download className="h-3.5 w-3.5" />
                            {downloadingId === doc.id ? 'Downloading…' : 'Download'}
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {allowed.length > 0 ? (
                isReviewing ? (
                  <form
                    onSubmit={(event) => void handleReview(event, row)}
                    className="space-y-3 rounded-xl border border-border bg-background/40 p-4"
                  >
                    {reviewError ? <ApiErrorAlert error={reviewError} /> : null}
                    <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
                      <div className="space-y-1">
                        <Label htmlFor={`builder-decision-${row.id}`}>Decision</Label>
                        <Select
                          id={`builder-decision-${row.id}`}
                          value={decision}
                          onChange={(event) =>
                            setDecision(event.target.value as BuilderReviewDecision)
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
                        <Label htmlFor={`builder-reason-${row.id}`}>
                          Reason {decision === 'APPROVE' ? '(optional)' : '(recommended)'}
                        </Label>
                        <Textarea
                          id={`builder-reason-${row.id}`}
                          value={reason}
                          onChange={(event) => setReason(event.target.value)}
                          className="min-h-16"
                          maxLength={2000}
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="submit"
                        variant="accent"
                        size="sm"
                        disabled={busyId === row.id}
                      >
                        {busyId === row.id ? 'Applying…' : `Apply ${decision}`}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busyId === row.id}
                        onClick={() => setReviewingId(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                ) : (
                  <Button type="button" variant="outline" size="sm" onClick={() => startReview(row)}>
                    Review builder
                  </Button>
                )
              ) : (
                <p className="text-xs text-muted-foreground">
                  No review transitions are available from status{' '}
                  {row.verificationStatus.replaceAll('_', ' ')}.
                </p>
              )}

              {row.verificationStatus === 'APPROVED' ? (
                <Badge variant="emerald">Verified builder</Badge>
              ) : null}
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
