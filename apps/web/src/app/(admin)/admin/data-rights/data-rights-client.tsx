'use client';

import { useState, type FormEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Database,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import {
  DATA_RIGHTS_REQUEST_STATUSES,
  DATA_RIGHTS_REQUEST_TYPES,
  dataRightsAllowedNextStatuses,
  type DataRightsRequestDto,
  type DataRightsRequestStatus,
  type DataRightsRequestType,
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { apiRequest } from '@/lib/api-client';
import { formatDateTime, humanizeEnum } from '@/lib/format';
import type { DataRightsListResponse } from '@/lib/privacy-types';
import { usePortalData } from '@/lib/use-portal-data';

export function AdminDataRightsClient() {
  const [status, setStatus] = useState<DataRightsRequestStatus | ''>('');
  const [requestType, setRequestType] = useState<DataRightsRequestType | ''>('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const query = new URLSearchParams();
  if (status) query.set('status', status);
  if (requestType) query.set('requestType', requestType);
  if (search) query.set('search', search);
  query.set('page', String(page));
  query.set('limit', '20');

  const { data, error, loading, reload } = usePortalData<DataRightsListResponse>(
    `/admin/data-rights-requests?${query.toString()}`,
  );

  const requests = data?.data ?? [];
  const meta = data?.meta;

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch(searchInput.trim());
    setPage(1);
  }

  function handleClear() {
    setStatus('');
    setRequestType('');
    setSearchInput('');
    setSearch('');
    setPage(1);
  }

  function handleReviewed(updated: DataRightsRequestDto) {
    setSuccessMessage(
      `Data-rights request from ${updated.requesterFullName ?? 'partner'} (${humanizeEnum(updated.requestType)}) is now ${humanizeEnum(updated.status)}.`,
    );
    reload();
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-navy/5 text-navy">
          <Database className="h-5 w-5" />
        </span>
        <div>
          <p className="text-sm font-semibold text-navy">Data-rights request queue</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Review erasure, correction and consent-withdrawal requests. Allowed transitions: PENDING
            to IN_REVIEW or REJECTED; IN_REVIEW to COMPLETED or REJECTED. Rejections require
            resolution notes. Protected ledger, commercial terms, status history and audit records
            are never deleted.
          </p>
        </div>
      </div>

      {successMessage ? <Alert variant="success">{successMessage}</Alert> : null}

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="text-base">Partner requests</CardTitle>
              <CardDescription>
                Filter by status or request type, or search requester contact, lead code and notes.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={reload}
              className="w-full sm:w-auto"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleSearch} className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Requester, email, lead code, notes"
                className="pl-9"
                aria-label="Search data-rights requests"
              />
            </div>
            <Button type="submit">Search</Button>
            <Button type="button" variant="outline" onClick={handleClear}>
              Clear
            </Button>
          </form>

          <div className="flex flex-col gap-2 sm:flex-row">
            <Select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as DataRightsRequestStatus | '');
                setPage(1);
              }}
              aria-label="Filter requests by status"
              className="w-full sm:w-56"
            >
              <option value="">All statuses</option>
              {DATA_RIGHTS_REQUEST_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {humanizeEnum(value)}
                </option>
              ))}
            </Select>
            <Select
              value={requestType}
              onChange={(event) => {
                setRequestType(event.target.value as DataRightsRequestType | '');
                setPage(1);
              }}
              aria-label="Filter requests by type"
              className="w-full sm:w-56"
            >
              <option value="">All request types</option>
              {DATA_RIGHTS_REQUEST_TYPES.map((value) => (
                <option key={value} value={value}>
                  {humanizeEnum(value)}
                </option>
              ))}
            </Select>
          </div>

          {loading && !data ? (
            <div className="py-8 text-center text-sm text-muted-foreground" aria-busy="true">
              Loading data-rights requests…
            </div>
          ) : error && !data ? (
            <div className="space-y-3">
              <ApiErrorAlert error={error} />
              <Button type="button" variant="outline" onClick={reload}>
                Retry
              </Button>
            </div>
          ) : requests.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border py-10 text-center">
              <p className="text-sm font-medium text-navy">No data-rights requests found.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Partner requests submitted from the support page will appear here.
              </p>
            </div>
          ) : (
            <>
              {error ? <ApiErrorAlert error={error} /> : null}
              <div className="space-y-4">
                {requests.map((request) => (
                  <AdminDataRightsCard
                    key={`${request.id}:${request.status}`}
                    request={request}
                    onReviewed={handleReviewed}
                  />
                ))}
              </div>

              {meta ? (
                <div className="flex flex-col gap-3 border-t border-border pt-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                  <span className="tabular-nums">
                    Page {meta.page} of {Math.max(meta.totalPages, 1)} · {meta.total} request
                    {meta.total === 1 ? '' : 's'}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage((value) => Math.max(1, value - 1))}
                      className="flex-1 sm:flex-none"
                    >
                      <ChevronLeft className="h-4 w-4" />
                      Previous
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={page >= meta.totalPages}
                      onClick={() => setPage((value) => value + 1)}
                      className="flex-1 sm:flex-none"
                    >
                      Next
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function AdminDataRightsCard({
  request,
  onReviewed,
}: {
  request: DataRightsRequestDto;
  onReviewed: (updated: DataRightsRequestDto) => void;
}) {
  const currentStatus = request.status as DataRightsRequestStatus;
  const allowedNextStatuses = dataRightsAllowedNextStatuses(currentStatus);
  const [nextStatus, setNextStatus] = useState<DataRightsRequestStatus>(
    allowedNextStatuses[0] ?? currentStatus,
  );
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [reviewError, setReviewError] = useState<unknown>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  async function handleReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setReviewError(null);
    setLocalError(null);
    if (nextStatus === 'REJECTED' && resolutionNotes.trim().length < 3) {
      setLocalError('Resolution notes are required when rejecting a request.');
      return;
    }
    setSaving(true);
    try {
      const updated = await apiRequest<DataRightsRequestDto>(
        `/admin/data-rights-requests/${request.id}`,
        {
          method: 'PATCH',
          body: {
            status: nextStatus,
            ...(resolutionNotes.trim() ? { resolutionNotes: resolutionNotes.trim() } : {}),
          },
        },
      );
      setResolutionNotes('');
      onReviewed(updated);
    } catch (err) {
      setReviewError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-xl border border-border bg-white p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={request.status} />
            <Badge variant="outline">{humanizeEnum(request.requestType)}</Badge>
            {request.leadCode ? (
              <span className="font-mono text-xs font-medium text-navy tabular-nums">
                Lead {request.leadCode}
              </span>
            ) : null}
          </div>
          <p className="text-sm font-medium text-navy">
            {request.requesterFullName ?? 'Partner'}
            {request.requesterEmail ? (
              <span className="font-normal text-muted-foreground"> · {request.requesterEmail}</span>
            ) : null}
          </p>
          <p className="break-all font-mono text-[11px] text-muted-foreground tabular-nums">
            Request {request.id} · Requester {request.requesterUserId}
            {request.leadId ? ` · Lead ${request.leadId}` : ''}
          </p>
        </div>
        <div className="text-[11px] text-muted-foreground sm:text-right tabular-nums">
          <p>Submitted {formatDateTime(request.createdAt)}</p>
          <p>Updated {formatDateTime(request.updatedAt)}</p>
          {request.reviewedAt ? (
            <p>
              Reviewed {formatDateTime(request.reviewedAt)}
              {request.reviewedByUserId ? ` by ${request.reviewedByUserId}` : ''}
            </p>
          ) : null}
        </div>
      </div>

      <div className="mt-3 space-y-2 border-t border-border pt-3">
        <div>
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Requester notes</p>
          <p className="mt-1 whitespace-pre-line rounded-lg border border-border bg-background/50 p-3 text-xs leading-relaxed text-navy">
            {request.notes}
          </p>
        </div>

        {request.resolutionNotes ? (
          <div className="rounded-lg border border-emerald/20 bg-emerald/5 p-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-emerald">
              Resolution notes
            </p>
            <p className="mt-1 whitespace-pre-line text-xs text-navy">{request.resolutionNotes}</p>
          </div>
        ) : null}
      </div>

      {allowedNextStatuses.length > 0 ? (
        <form
          onSubmit={handleReview}
          className="mt-4 space-y-3 rounded-xl border border-navy/10 bg-background/40 p-3"
        >
          <p className="flex items-center gap-2 text-xs font-semibold text-navy">
            <ShieldAlert className="h-4 w-4 text-warning" />
            Review request
          </p>
          {reviewError ? <ApiErrorAlert error={reviewError} /> : null}
          {localError ? <Alert variant="error">{localError}</Alert> : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`rights-status-${request.id}`} className="text-xs">
                Next status
              </Label>
              <Select
                id={`rights-status-${request.id}`}
                value={nextStatus}
                onChange={(event) =>
                  setNextStatus(event.target.value as DataRightsRequestStatus)
                }
              >
                {allowedNextStatuses.map((value) => (
                  <option key={value} value={value}>
                    {humanizeEnum(value)}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`rights-notes-${request.id}`} className="text-xs">
              Resolution notes {nextStatus === 'REJECTED' ? '(required for rejection)' : '(optional)'}
            </Label>
            <Textarea
              id={`rights-notes-${request.id}`}
              value={resolutionNotes}
              onChange={(event) => setResolutionNotes(event.target.value)}
              placeholder="Document what was corrected, retained or why the request is rejected."
              maxLength={4000}
              className="min-h-20 bg-white"
            />
          </div>
          <Button type="submit" disabled={saving} className="w-full sm:w-auto">
            {saving ? 'Updating request…' : 'Update request'}
          </Button>
        </form>
      ) : (
        <p className="mt-3 text-[11px] text-muted-foreground">
          This request is in a terminal state and can no longer be changed.
        </p>
      )}
    </div>
  );
}
