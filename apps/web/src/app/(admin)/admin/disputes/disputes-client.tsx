'use client';

import { useState, type FormEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Scale,
  ShieldAlert,
} from 'lucide-react';
import {
  DISPUTE_CATEGORIES,
  DISPUTE_RESOLUTION_STATUSES,
  DISPUTE_STATUSES,
  type DisputeCategory,
  type DisputeResolutionStatus,
  type DisputeStatus,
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
import { apiRequest } from '@/lib/api-client';
import { formatDateTime, humanizeEnum } from '@/lib/format';
import type { DisputeDto, DisputeListResponse } from '@/lib/lead-types';
import { usePortalData } from '@/lib/use-portal-data';

const RESULTING_LEAD_STATUSES = [
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
  'CANCELLED',
] as const;
type ResultingLeadStatus = (typeof RESULTING_LEAD_STATUSES)[number];

export function AdminDisputesClient() {
  const [status, setStatus] = useState<DisputeStatus | ''>('');
  const [category, setCategory] = useState<DisputeCategory | ''>('');
  const [page, setPage] = useState(1);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const queryParams = new URLSearchParams();
  if (status) queryParams.set('status', status);
  if (category) queryParams.set('category', category);
  queryParams.set('page', String(page));
  queryParams.set('limit', '20');
  const { data, error, loading, reload } = usePortalData<DisputeListResponse>(
    `/admin/disputes?${queryParams.toString()}`,
  );

  const disputes = data?.data ?? [];
  const meta = data?.meta;

  function handleResolved(updated: DisputeDto) {
    setSuccessMessage(
      `Dispute ${updated.disputeCode} resolved as ${humanizeEnum(updated.status)}. Lead ${updated.leadCode} is now ${humanizeEnum(updated.leadStatus)}.`,
    );
    reload();
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-warning/10 text-warning">
          <Scale className="h-5 w-5" />
        </span>
        <div>
          <p className="text-sm font-semibold text-navy">Dispute resolution</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Review partner disputes, record a mandatory resolution note and choose the resulting
            lead status when the lead is DISPUTED.
          </p>
        </div>
      </div>

      {successMessage ? <Alert variant="success">{successMessage}</Alert> : null}

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="text-base">Disputes</CardTitle>
              <CardDescription>
                Open cases appear first. Resolving a case updates the dispute, optionally moves the
                lead, notifies the partner and writes immutable audit entries.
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
          <div className="flex flex-col gap-2 sm:flex-row">
            <Select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as DisputeStatus | '');
                setPage(1);
              }}
              aria-label="Filter disputes by status"
              className="w-full sm:w-56"
            >
              <option value="">All statuses</option>
              {DISPUTE_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {humanizeEnum(value)}
                </option>
              ))}
            </Select>
            <Select
              value={category}
              onChange={(event) => {
                setCategory(event.target.value as DisputeCategory | '');
                setPage(1);
              }}
              aria-label="Filter disputes by category"
              className="w-full sm:w-56"
            >
              <option value="">All categories</option>
              {DISPUTE_CATEGORIES.map((value) => (
                <option key={value} value={value}>
                  {humanizeEnum(value)}
                </option>
              ))}
            </Select>
          </div>

          {loading && !data ? (
            <div className="py-8 text-center text-sm text-muted-foreground" aria-busy="true">
              Loading disputes…
            </div>
          ) : error && !data ? (
            <div className="space-y-3">
              <ApiErrorAlert error={error} />
              <Button type="button" variant="outline" onClick={reload}>
                Retry
              </Button>
            </div>
          ) : disputes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border py-10 text-center">
              <p className="text-sm font-medium text-navy">No disputes found.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Disputes raised by partners will appear here for review and resolution.
              </p>
            </div>
          ) : (
            <>
              {error ? <ApiErrorAlert error={error} /> : null}
              <div className="space-y-4">
                {disputes.map((dispute) => (
                  <AdminDisputeCard
                    key={dispute.id}
                    dispute={dispute}
                    onResolved={handleResolved}
                  />
                ))}
              </div>

              {meta ? (
                <div className="flex flex-col gap-3 border-t border-border pt-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                  <span className="tabular-nums">
                    Page {meta.page} of {Math.max(meta.totalPages, 1)} · {meta.total} dispute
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

function AdminDisputeCard({
  dispute,
  onResolved,
}: {
  dispute: DisputeDto;
  onResolved: (updated: DisputeDto) => void;
}) {
  const resolvable = dispute.status === 'OPEN' || dispute.status === 'UNDER_REVIEW';
  const [resolveStatus, setResolveStatus] =
    useState<DisputeResolutionStatus>('RESOLVED_UPHELD');
  const [resolutionNote, setResolutionNote] = useState('');
  const [resultingLeadStatus, setResultingLeadStatus] = useState<ResultingLeadStatus | ''>('');
  const [saving, setSaving] = useState(false);
  const [resolveError, setResolveError] = useState<unknown>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const leadIsDisputed = dispute.leadStatus === 'DISPUTED';

  async function handleResolve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setResolveError(null);
    setLocalError(null);
    if (!resolutionNote.trim()) {
      setLocalError('A resolution note is mandatory.');
      return;
    }
    if (leadIsDisputed && !resultingLeadStatus) {
      setLocalError('Select the resulting lead status for this disputed lead.');
      return;
    }
    setSaving(true);
    try {
      const updated = await apiRequest<DisputeDto>(
        `/admin/disputes/${dispute.id}/resolve`,
        {
          method: 'POST',
          body: {
            status: resolveStatus,
            resolutionNote: resolutionNote.trim(),
            ...(resultingLeadStatus ? { leadStatus: resultingLeadStatus } : {}),
          },
        },
      );
      setResolutionNote('');
      setResultingLeadStatus('');
      onResolved(updated);
    } catch (err) {
      setResolveError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-xl border border-border bg-white p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold text-navy tabular-nums">
              {dispute.disputeCode}
            </span>
            <StatusBadge status={dispute.status} />
            <Badge variant="outline">{humanizeEnum(dispute.category)}</Badge>
            <Badge variant={leadIsDisputed ? 'amber' : 'outline'}>
              Lead {humanizeEnum(dispute.leadStatus)}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Lead{' '}
            <span className="font-mono font-medium text-navy tabular-nums">
              {dispute.leadCode}
            </span>{' '}
            · {dispute.leadBuyerName} ·{' '}
            <span className="tabular-nums">{dispute.leadBuyerPhoneE164}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {dispute.projectTitle} · {dispute.builderBrandName}
          </p>
          <p className="text-xs text-muted-foreground">
            Raised by {dispute.raisedByFullName}
            {dispute.raisedByEmail ? ` (${dispute.raisedByEmail})` : ''} ·{' '}
            <span className="tabular-nums">{dispute.raisedByPhoneE164}</span>
          </p>
        </div>
        <div className="text-[11px] text-muted-foreground sm:text-right tabular-nums">
          <p>Opened {formatDateTime(dispute.createdAt)}</p>
          {dispute.resolvedAt ? <p>Resolved {formatDateTime(dispute.resolvedAt)}</p> : null}
        </div>
      </div>

      <div className="mt-3 space-y-2 border-t border-border pt-3">
        <div>
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Description</p>
          <p className="mt-1 whitespace-pre-line rounded-lg border border-border bg-background/50 p-3 text-xs leading-relaxed text-navy">
            {dispute.description}
          </p>
        </div>

        {dispute.competingLeadId ? (
          <p className="text-[11px] text-muted-foreground">
            Competing lead ID:{' '}
            <span className="break-all font-mono tabular-nums">{dispute.competingLeadId}</span>
          </p>
        ) : null}

        {dispute.evidenceStorageKeys.length > 0 ? (
          <div>
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Evidence</p>
            <ul className="mt-1 space-y-1">
              {dispute.evidenceStorageKeys.map((key) => (
                <li
                  key={key}
                  className="break-all rounded-md border border-border bg-white px-2 py-1 font-mono text-[11px] text-navy tabular-nums"
                >
                  {key}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {dispute.resolutionNote ? (
          <div className="rounded-lg border border-emerald/20 bg-emerald/5 p-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-emerald">
              Resolution note
            </p>
            <p className="mt-1 whitespace-pre-line text-xs text-navy">{dispute.resolutionNote}</p>
            <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
              Resolved {formatDateTime(dispute.resolvedAt)}
            </p>
          </div>
        ) : null}
      </div>

      {resolvable ? (
        <form
          onSubmit={handleResolve}
          className="mt-4 space-y-3 rounded-xl border border-navy/10 bg-background/40 p-3"
        >
          <p className="flex items-center gap-2 text-xs font-semibold text-navy">
            <ShieldAlert className="h-4 w-4 text-warning" />
            Resolve dispute
          </p>
          {resolveError ? <ApiErrorAlert error={resolveError} /> : null}
          {localError ? <Alert variant="error">{localError}</Alert> : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`resolve-status-${dispute.id}`} className="text-xs">
                Resolution status
              </Label>
              <Select
                id={`resolve-status-${dispute.id}`}
                value={resolveStatus}
                onChange={(event) =>
                  setResolveStatus(event.target.value as DisputeResolutionStatus)
                }
              >
                {DISPUTE_RESOLUTION_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {humanizeEnum(value)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`resolve-lead-status-${dispute.id}`} className="text-xs">
                Resulting lead status{leadIsDisputed ? ' (required)' : ' (optional)'}
              </Label>
              <Select
                id={`resolve-lead-status-${dispute.id}`}
                value={resultingLeadStatus}
                onChange={(event) =>
                  setResultingLeadStatus(event.target.value as ResultingLeadStatus | '')
                }
                required={leadIsDisputed}
              >
                {leadIsDisputed ? (
                  <option value="" disabled>
                    Select resulting lead status
                  </option>
                ) : (
                  <option value="">
                    Keep current ({humanizeEnum(dispute.leadStatus)})
                  </option>
                )}
                {RESULTING_LEAD_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {humanizeEnum(value)}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`resolve-note-${dispute.id}`} className="text-xs">
              Resolution note (mandatory)
            </Label>
            <Textarea
              id={`resolve-note-${dispute.id}`}
              value={resolutionNote}
              onChange={(event) => setResolutionNote(event.target.value)}
              placeholder="Document the evidence reviewed and the decision rationale."
              maxLength={4000}
              className="min-h-20 bg-white"
            />
          </div>
          <Button type="submit" disabled={saving} className="w-full sm:w-auto">
            {saving ? 'Resolving dispute…' : 'Resolve dispute'}
          </Button>
        </form>
      ) : null}
    </div>
  );
}
