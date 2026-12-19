'use client';

import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  LEAD_STATUSES,
  type LeadStatus,
} from '@propnexa/shared';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { SlaCountdown } from '@/components/sla-countdown';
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
import {
  formatBps,
  formatDateTime,
  humanizeEnum,
} from '@/lib/format';
import type {
  BuilderLeadListResponse,
  BuilderLeadListItemDto,
  PartnerLeadDetailDto,
} from '@/lib/lead-types';
import { usePortalData } from '@/lib/use-portal-data';

function verifiedViaLabel(value: string): string {
  if (value === 'OTP_SMS') return 'OTP SMS';
  if (value === 'OTP_WHATSAPP') return 'OTP WhatsApp';
  if (value === 'WEB_CONSENT_LINK') return 'Web consent link';
  return humanizeEnum(value);
}

export function BuilderLeadsClient() {
  const [status, setStatus] = useState<LeadStatus | ''>('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [busyLeadId, setBusyLeadId] = useState<string | null>(null);
  const [rejectingLeadId, setRejectingLeadId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectLocalError, setRejectLocalError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const queryParams = new URLSearchParams();
  if (status) queryParams.set('status', status);
  if (search) queryParams.set('search', search);
  queryParams.set('page', String(page));
  queryParams.set('limit', '20');
  const { data, error, loading, reload } = usePortalData<BuilderLeadListResponse>(
    `/builder/leads?${queryParams.toString()}`,
  );

  function handleApplyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch(searchInput.trim());
    setPage(1);
  }

  function handleClearFilters() {
    setStatus('');
    setSearchInput('');
    setSearch('');
    setPage(1);
  }

  function handleOpenReject(leadId: string) {
    setActionError(null);
    setActionSuccess(null);
    setRejectLocalError(null);
    if (rejectingLeadId === leadId) {
      setRejectingLeadId(null);
      setRejectReason('');
      return;
    }
    setRejectingLeadId(leadId);
    setRejectReason('');
  }

  async function handleAccept(lead: BuilderLeadListItemDto) {
    setBusyLeadId(lead.id);
    setActionError(null);
    setActionSuccess(null);
    try {
      const updated = await apiRequest<PartnerLeadDetailDto>(
        `/builder/leads/${lead.id}/accept`,
        { method: 'POST' },
      );
      setActionSuccess(
        `Accepted ${lead.leadCode}. Protection window active until ${formatDateTime(updated.protectionExpiresAt)}.`,
      );
      setRejectingLeadId(null);
      reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusyLeadId(null);
    }
  }

  async function handleRejectSubmit(
    event: FormEvent<HTMLFormElement>,
    lead: BuilderLeadListItemDto,
  ) {
    event.preventDefault();
    setActionError(null);
    setActionSuccess(null);
    setRejectLocalError(null);
    const reason = rejectReason.trim();
    if (!reason) {
      setRejectLocalError('A rejection reason is mandatory.');
      return;
    }
    setBusyLeadId(lead.id);
    try {
      await apiRequest<PartnerLeadDetailDto>(`/builder/leads/${lead.id}/reject`, {
        method: 'POST',
        body: { reason },
      });
      setActionSuccess(
        `Rejected ${lead.leadCode}. The duplicate slot is now released for re-submission.`,
      );
      setRejectingLeadId(null);
      setRejectReason('');
      reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusyLeadId(null);
    }
  }

  async function handleMilestone(
    lead: BuilderLeadListItemDto,
    target: 'SITE_VISIT' | 'NEGOTIATION',
  ) {
    setBusyLeadId(lead.id);
    setActionError(null);
    setActionSuccess(null);
    try {
      await apiRequest<PartnerLeadDetailDto>(`/builder/leads/${lead.id}/milestone`, {
        method: 'POST',
        body: { status: target },
      });
      setActionSuccess(`Moved ${lead.leadCode} to ${humanizeEnum(target)}.`);
      reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusyLeadId(null);
    }
  }

  const leads = data?.data ?? [];
  const meta = data?.meta;

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald/10 text-emerald">
          <ShieldCheck className="h-5 w-5" />
        </span>
        <div>
          <p className="text-sm font-semibold text-navy">Lead inbox</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Leads strictly scoped to your builder organisation. Respond before the SLA deadline and
            advance accepted leads through SITE_VISIT to NEGOTIATION.
          </p>
        </div>
      </div>

      {actionError ? <ApiErrorAlert error={actionError} /> : null}
      {actionSuccess ? <Alert variant="success">{actionSuccess}</Alert> : null}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Leads for your projects</CardTitle>
          <CardDescription>
            Each lead shows its live SLA countdown, buyer consent timestamp and same-builder
            soft-warning badge.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            onSubmit={handleApplyFilters}
            className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center"
          >
            <div className="relative w-full sm:flex-1 sm:min-w-52">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search lead code, buyer, phone or project"
                className="pl-9"
                aria-label="Search builder leads"
              />
            </div>
            <Select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as LeadStatus | '');
                setPage(1);
              }}
              aria-label="Filter leads by status"
              className="w-full sm:w-44"
            >
              <option value="">All statuses</option>
              {LEAD_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {humanizeEnum(value)}
                </option>
              ))}
            </Select>
            <div className="flex gap-2">
              <Button type="submit" className="flex-1 sm:flex-none">
                Apply
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleClearFilters}
                className="flex-1 sm:flex-none"
              >
                Clear
              </Button>
            </div>
          </form>

          {loading && !data ? (
            <div className="py-8 text-center text-sm text-muted-foreground" aria-busy="true">
              Loading builder leads…
            </div>
          ) : error && !data ? (
            <div className="space-y-3">
              <ApiErrorAlert error={error} />
              <Button type="button" variant="outline" onClick={reload}>
                <RefreshCw className="h-4 w-4" />
                Retry
              </Button>
            </div>
          ) : leads.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border py-10 text-center">
              <p className="text-sm font-medium text-navy">No leads found.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {status || search
                  ? 'Try clearing the filters or searching a different buyer.'
                  : 'Consented buyer leads submitted by partners will appear here.'}
              </p>
            </div>
          ) : (
            <>
              {error ? <ApiErrorAlert error={error} /> : null}
              <div className="space-y-3">
                {leads.map((lead) => {
                  const terms = lead.commercialTerms;
                  const consent = lead.consent;
                  const busy = busyLeadId === lead.id;
                  const rejecting = rejectingLeadId === lead.id;
                  return (
                    <div
                      key={lead.id}
                      className="rounded-xl border border-border bg-white p-4 transition-shadow hover:shadow-sm"
                    >
                      <div className="flex flex-col gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-semibold text-navy tabular-nums">
                            {lead.leadCode}
                          </span>
                          <StatusBadge status={lead.status} />
                          <Badge
                            variant={lead.commissionRoute === 'DIRECT' ? 'amber' : 'emerald'}
                          >
                            {lead.commissionRoute}
                          </Badge>
                          <SlaCountdown slaDueAt={lead.slaDueAt} status={lead.status} />
                          {lead.isSameBuilderExistingLead ? (
                            <Badge variant="amber" className="gap-1">
                              <AlertTriangle className="h-3 w-3" />
                              Same builder existing lead
                            </Badge>
                          ) : null}
                          {consent ? (
                            <Badge variant="emerald" className="gap-1 tabular-nums">
                              <ShieldCheck className="h-3 w-3" />
                              Consent {formatDateTime(consent.consentedAt)} ·{' '}
                              {verifiedViaLabel(consent.verifiedVia)}
                            </Badge>
                          ) : (
                            <Badge variant="slate">No consent proof</Badge>
                          )}
                        </div>

                        <div className="min-w-0">
                          <p className="text-sm font-medium text-navy">
                            {lead.buyerFullName}{' '}
                            <span className="font-normal text-muted-foreground tabular-nums">
                              · {lead.buyerPhoneE164}
                            </span>
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {lead.projectTitle} · {lead.builderBrandName}
                            {lead.buyerEmail ? ` · ${lead.buyerEmail}` : ''}
                          </p>
                        </div>

                        {lead.buyerNotes ? (
                          <p className="whitespace-pre-line rounded-lg border border-border bg-background/50 p-2.5 text-xs text-navy">
                            {lead.buyerNotes}
                          </p>
                        ) : null}

                        <dl className="grid grid-cols-1 gap-x-4 gap-y-2 border-t border-border pt-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                          <div>
                            <dt className="text-muted-foreground">Submitted</dt>
                            <dd className="mt-0.5 font-medium text-navy tabular-nums">
                              {formatDateTime(lead.submittedAt)}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Locked commission</dt>
                            <dd className="mt-0.5 font-medium text-navy tabular-nums">
                              {terms
                                ? `${formatBps(terms.builderCommissionBps)} (${terms.builderCommissionBps} bps)`
                                : '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Mandate version</dt>
                            <dd className="mt-0.5 font-medium text-navy tabular-nums">
                              {terms ? `v${terms.mandateVersionNumber}` : '—'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Protection expires</dt>
                            <dd className="mt-0.5 font-medium text-navy tabular-nums">
                              {formatDateTime(lead.protectionExpiresAt)}
                            </dd>
                          </div>
                        </dl>

                        {lead.builderRejectionReason ? (
                          <p className="rounded-lg border border-danger/20 bg-danger/5 px-3 py-2 text-xs text-danger">
                            Rejection reason: {lead.builderRejectionReason}
                          </p>
                        ) : null}

                        <div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:flex-wrap sm:items-center">
                          {lead.status === 'SUBMITTED' ? (
                            <>
                              <Button
                                type="button"
                                variant="accent"
                                size="sm"
                                onClick={() => void handleAccept(lead)}
                                disabled={busy}
                                className="w-full sm:w-auto"
                              >
                                <CheckCircle2 className="h-4 w-4" />
                                {busy ? 'Accepting…' : 'Accept lead'}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleOpenReject(lead.id)}
                                disabled={busy}
                                className="w-full sm:w-auto"
                              >
                                <X className="h-4 w-4" />
                                {rejecting ? 'Cancel rejection' : 'Reject lead'}
                              </Button>
                            </>
                          ) : lead.status === 'ACCEPTED' ? (
                            <Button
                              type="button"
                              variant="accent"
                              size="sm"
                              onClick={() => void handleMilestone(lead, 'SITE_VISIT')}
                              disabled={busy}
                              className="w-full sm:w-auto"
                            >
                              <MapPin className="h-4 w-4" />
                              {busy ? 'Updating…' : 'Mark site visit completed'}
                            </Button>
                          ) : lead.status === 'SITE_VISIT' ? (
                            <Button
                              type="button"
                              variant="accent"
                              size="sm"
                              onClick={() => void handleMilestone(lead, 'NEGOTIATION')}
                              disabled={busy}
                              className="w-full sm:w-auto"
                            >
                              <FileText className="h-4 w-4" />
                              {busy ? 'Updating…' : 'Move to negotiation'}
                            </Button>
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              No further builder milestone action is available for status{' '}
                              {humanizeEnum(lead.status)}.
                            </p>
                          )}
                        </div>

                        {rejecting ? (
                          <form
                            onSubmit={(event) => void handleRejectSubmit(event, lead)}
                            className="space-y-2 rounded-lg border border-danger/20 bg-danger/5 p-3"
                          >
                            <Label
                              htmlFor={`reject-reason-${lead.id}`}
                              className="text-xs"
                            >
                              Rejection reason (required)
                            </Label>
                            <Textarea
                              id={`reject-reason-${lead.id}`}
                              value={rejectReason}
                              onChange={(event) => setRejectReason(event.target.value)}
                              placeholder="Explain why this lead is being rejected."
                              maxLength={2000}
                              className="min-h-20 bg-white"
                            />
                            {rejectLocalError ? (
                              <p className="text-xs text-danger">{rejectLocalError}</p>
                            ) : null}
                            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setRejectingLeadId(null);
                                  setRejectReason('');
                                  setRejectLocalError(null);
                                }}
                                disabled={busy}
                              >
                                Cancel
                              </Button>
                              <Button
                                type="submit"
                                variant="destructive"
                                size="sm"
                                disabled={busy}
                              >
                                {busy ? 'Rejecting…' : 'Confirm rejection'}
                              </Button>
                            </div>
                          </form>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              {meta ? (
                <div className="flex flex-col gap-3 border-t border-border pt-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                  <span className="tabular-nums">
                    Page {meta.page} of {Math.max(meta.totalPages, 1)} · {meta.total} lead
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
