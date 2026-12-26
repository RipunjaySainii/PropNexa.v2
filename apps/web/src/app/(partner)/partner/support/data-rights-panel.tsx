'use client';

import { useState, type FormEvent } from 'react';
import { Database, Plus, RefreshCw } from 'lucide-react';
import {
  DATA_RIGHTS_REQUEST_STATUSES,
  DATA_RIGHTS_REQUEST_TYPES,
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
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { apiRequest } from '@/lib/api-client';
import { formatDateTime, humanizeEnum } from '@/lib/format';
import type { DataRightsListResponse } from '@/lib/privacy-types';
import { usePortalData } from '@/lib/use-portal-data';

interface LeadOption {
  id: string;
  leadCode: string;
  buyerFullName: string;
}

export function PartnerDataRightsPanel({
  leads,
  leadsLoading,
}: {
  leads: LeadOption[];
  leadsLoading: boolean;
}) {
  const [statusFilter, setStatusFilter] = useState<DataRightsRequestStatus | ''>('');
  const query = new URLSearchParams();
  if (statusFilter) query.set('status', statusFilter);
  query.set('limit', '50');
  const requestsState = usePortalData<DataRightsListResponse>(
    `/partner/data-rights-requests?${query.toString()}`,
  );

  const [requestType, setRequestType] = useState<DataRightsRequestType>('CORRECTION');
  const [leadId, setLeadId] = useState('');
  const [notes, setNotes] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<unknown>(null);
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);
    setCreateSuccess(null);
    if (notes.trim().length < 3) {
      setCreateError(new Error('Please add brief notes describing your request.'));
      return;
    }
    setCreating(true);
    try {
      const created = await apiRequest<DataRightsRequestDto>('/partner/data-rights-requests', {
        method: 'POST',
        body: {
          requestType,
          notes: notes.trim(),
          ...(leadId ? { leadId } : {}),
        },
      });
      setCreateSuccess(
        `Request recorded (${humanizeEnum(created.requestType)} · ${humanizeEnum(created.status)}). Operations will review it in the data-rights queue.`,
      );
      setNotes('');
      setLeadId('');
      requestsState.reload();
    } catch (err) {
      setCreateError(err);
    } finally {
      setCreating(false);
    }
  }

  const requests = requestsState.data?.data ?? [];

  return (
    <section className="space-y-4">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-navy/5 text-navy">
          <Database className="h-5 w-5" />
        </span>
        <div>
          <h2 className="text-lg font-semibold text-navy">Privacy &amp; data-rights requests</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Request erasure, correction or consent withdrawal and track operations review. Requests
            never delete append-only commission ledger entries, commercial terms snapshots or audit
            logs. To withdraw buyer consent immediately on a lead, use the consent section on that
            lead&apos;s detail page.
          </p>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">New data-rights request</CardTitle>
            <CardDescription>
              Describe what should be corrected, erased where retention rules allow, or withdrawn.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {createError ? (
              <div className="mb-3">
                <ApiErrorAlert error={createError} />
              </div>
            ) : null}
            {createSuccess ? (
              <Alert variant="success" className="mb-3">
                {createSuccess}
              </Alert>
            ) : null}
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="data-rights-type">Request type</Label>
                <Select
                  id="data-rights-type"
                  value={requestType}
                  onChange={(event) =>
                    setRequestType(event.target.value as DataRightsRequestType)
                  }
                >
                  {DATA_RIGHTS_REQUEST_TYPES.map((value) => (
                    <option key={value} value={value}>
                      {humanizeEnum(value)}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="data-rights-lead">Related lead (optional)</Label>
                <Select
                  id="data-rights-lead"
                  value={leadId}
                  onChange={(event) => setLeadId(event.target.value)}
                  disabled={leadsLoading || leads.length === 0}
                >
                  <option value="">No specific lead</option>
                  {leads.map((lead) => (
                    <option key={lead.id} value={lead.id}>
                      {lead.leadCode} · {lead.buyerFullName}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="data-rights-notes">Notes</Label>
                <Textarea
                  id="data-rights-notes"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Tell operations which details need correction or erasure and why."
                  maxLength={4000}
                  required
                  className="min-h-24"
                />
              </div>
              <Button type="submit" variant="accent" disabled={creating} className="w-full">
                <Plus className="h-4 w-4" />
                {creating ? 'Submitting request…' : 'Submit data-rights request'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader className="pb-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <CardTitle className="text-base">Your requests</CardTitle>
                <CardDescription>Track status and operations resolution notes.</CardDescription>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={requestsState.reload}
                className="w-full sm:w-auto"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <Select
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as DataRightsRequestStatus | '')
              }
              aria-label="Filter data-rights requests by status"
              className="sm:w-56"
            >
              <option value="">All statuses</option>
              {DATA_RIGHTS_REQUEST_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {humanizeEnum(value)}
                </option>
              ))}
            </Select>

            {requestsState.loading && !requestsState.data ? (
              <p className="py-6 text-center text-sm text-muted-foreground" aria-busy="true">
                Loading data-rights requests…
              </p>
            ) : requestsState.error && !requestsState.data ? (
              <div className="space-y-2">
                <ApiErrorAlert error={requestsState.error} />
                <Button type="button" variant="outline" size="sm" onClick={requestsState.reload}>
                  Retry
                </Button>
              </div>
            ) : requests.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border py-8 text-center text-xs text-muted-foreground">
                No data-rights requests found.
              </p>
            ) : (
              <div className="space-y-3">
                {requests.map((request) => (
                  <div key={request.id} className="rounded-xl border border-border bg-white p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={request.status} />
                      <Badge variant="outline">{humanizeEnum(request.requestType)}</Badge>
                      {request.leadCode ? (
                        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                          {request.leadCode}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-navy">
                      {request.notes}
                    </p>
                    {request.resolutionNotes ? (
                      <div className="mt-2 rounded-lg border border-emerald/20 bg-emerald/5 p-3">
                        <p className="text-[11px] font-medium uppercase tracking-wide text-emerald">
                          Resolution note
                        </p>
                        <p className="mt-1 whitespace-pre-line text-xs text-navy">
                          {request.resolutionNotes}
                        </p>
                        <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                          Reviewed {formatDateTime(request.reviewedAt)}
                        </p>
                      </div>
                    ) : null}
                    <p className="mt-2 text-[11px] text-muted-foreground tabular-nums">
                      Created {formatDateTime(request.createdAt)} · Updated{' '}
                      {formatDateTime(request.updatedAt)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
