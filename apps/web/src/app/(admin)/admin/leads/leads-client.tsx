'use client';

import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  COMMISSION_ROUTES,
  LEAD_STATUSES,
  type CommissionRoute,
  type LeadStatus,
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
import {
  formatBps,
  formatDateTime,
  humanizeEnum,
} from '@/lib/format';
import type {
  AdminLeadDetailDto,
  AdminLeadListResponse,
  AdminLeadListItemDto,
} from '@/lib/lead-types';
import { usePortalData } from '@/lib/use-portal-data';

const LEAD_TRANSITIONS: Record<LeadStatus, readonly LeadStatus[]> = {
  SUBMITTED: ['ACCEPTED', 'REJECTED', 'EXPIRED', 'DISPUTED'],
  ACCEPTED: ['SITE_VISIT', 'NEGOTIATION', 'BOOKED', 'EXPIRED', 'CANCELLED', 'DISPUTED'],
  SITE_VISIT: ['NEGOTIATION', 'BOOKED', 'EXPIRED', 'CANCELLED', 'DISPUTED'],
  NEGOTIATION: ['BOOKED', 'EXPIRED', 'CANCELLED', 'DISPUTED'],
  BOOKED: ['CANCELLED'],
  REJECTED: [],
  EXPIRED: [],
  CANCELLED: [],
  DISPUTED: ['ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED'],
};

function verifiedViaLabel(value: string): string {
  if (value === 'OTP_SMS') return 'OTP SMS';
  if (value === 'OTP_WHATSAPP') return 'OTP WhatsApp';
  if (value === 'WEB_CONSENT_LINK') return 'Web consent link';
  return humanizeEnum(value);
}

function languageLabel(value: string): string {
  if (value === 'en') return 'English';
  if (value === 'hi') return 'Hindi';
  return value;
}

export function AdminLeadsClient() {
  const [status, setStatus] = useState<LeadStatus | ''>('');
  const [route, setRoute] = useState<CommissionRoute | ''>('');
  const [sameBuilder, setSameBuilder] = useState('');
  const [slaBreached, setSlaBreached] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);

  const queryParams = new URLSearchParams();
  if (status) queryParams.set('status', status);
  if (route) queryParams.set('route', route);
  if (sameBuilder) queryParams.set('sameBuilder', sameBuilder);
  if (slaBreached) queryParams.set('slaBreached', slaBreached);
  if (search) queryParams.set('search', search);
  queryParams.set('page', String(page));
  queryParams.set('limit', '20');
  const { data, error, loading, reload } = usePortalData<AdminLeadListResponse>(
    `/admin/leads?${queryParams.toString()}`,
  );

  function handleApplyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch(searchInput.trim());
    setPage(1);
  }

  function handleClearFilters() {
    setStatus('');
    setRoute('');
    setSameBuilder('');
    setSlaBreached('');
    setSearchInput('');
    setSearch('');
    setPage(1);
  }

  const leads = data?.data ?? [];
  const meta = data?.meta;

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-navy/5 text-navy">
          <ShieldAlert className="h-5 w-5" />
        </span>
        <div>
          <p className="text-sm font-semibold text-navy">Lead oversight</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Global search across all partners, builders and projects. Inspect locked snapshots,
            dupes, SLA breaches and apply audited status overrides with a mandatory reason.
          </p>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Search &amp; filter leads</CardTitle>
          <CardDescription>
            Filter by status, commission route, same-builder soft warning or SLA breach.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            onSubmit={handleApplyFilters}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
          >
            <div className="space-y-1.5">
              <Label htmlFor="admin-lead-search" className="text-xs">
                Search
              </Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="admin-lead-search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Lead code, buyer, phone, project, builder, partner"
                  className="pl-9"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-lead-status" className="text-xs">
                Status
              </Label>
              <Select
                id="admin-lead-status"
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value as LeadStatus | '');
                  setPage(1);
                }}
              >
                <option value="">All statuses</option>
                {LEAD_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {humanizeEnum(value)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-lead-route" className="text-xs">
                Commission route
              </Label>
              <Select
                id="admin-lead-route"
                value={route}
                onChange={(event) => {
                  setRoute(event.target.value as CommissionRoute | '');
                  setPage(1);
                }}
              >
                <option value="">All routes</option>
                {COMMISSION_ROUTES.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-lead-same-builder" className="text-xs">
                Same-builder flag
              </Label>
              <Select
                id="admin-lead-same-builder"
                value={sameBuilder}
                onChange={(event) => {
                  setSameBuilder(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">Any</option>
                <option value="true">Flagged only</option>
                <option value="false">Not flagged</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-lead-sla" className="text-xs">
                SLA breach
              </Label>
              <Select
                id="admin-lead-sla"
                value={slaBreached}
                onChange={(event) => {
                  setSlaBreached(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">Any</option>
                <option value="true">Breached only</option>
                <option value="false">Not breached</option>
              </Select>
            </div>
            <div className="flex items-end gap-2">
              <Button type="submit" className="flex-1">
                Apply
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleClearFilters}
                className="flex-1"
              >
                Clear
              </Button>
            </div>
          </form>

          {loading && !data ? (
            <div className="py-8 text-center text-sm text-muted-foreground" aria-busy="true">
              Loading leads…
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
              <p className="text-sm font-medium text-navy">No leads match these filters.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Try clearing filters or searching a different buyer, partner or lead code.
              </p>
            </div>
          ) : (
            <>
              {error ? <ApiErrorAlert error={error} /> : null}
              <div className="space-y-3">
                {leads.map((lead) => (
                  <AdminLeadCard
                    key={lead.id}
                    lead={lead}
                    onInspect={() => setSelectedLeadId(lead.id)}
                  />
                ))}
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

      {selectedLeadId ? (
        <AdminLeadDetailDrawer
          leadId={selectedLeadId}
          onClose={() => setSelectedLeadId(null)}
          onLeadUpdated={reload}
        />
      ) : null}
    </div>
  );
}

function AdminLeadCard({
  lead,
  onInspect,
}: {
  lead: AdminLeadListItemDto;
  onInspect: () => void;
}) {
  const terms = lead.commercialTerms;
  const consent = lead.consent;
  return (
    <div className="rounded-xl border border-border bg-white p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold text-navy tabular-nums">
              {lead.leadCode}
            </span>
            <StatusBadge status={lead.status} />
            <Badge variant={lead.commissionRoute === 'DIRECT' ? 'amber' : 'emerald'}>
              {lead.commissionRoute}
            </Badge>
            {lead.isSameBuilderExistingLead ? (
              <Badge variant="amber" className="gap-1">
                <AlertTriangle className="h-3 w-3" />
                Same builder duplicate
              </Badge>
            ) : null}
            {lead.slaBreached ? (
              <Badge variant="danger" className="gap-1">
                <ShieldAlert className="h-3 w-3" />
                SLA breached
              </Badge>
            ) : null}
            {consent ? (
              <Badge variant="emerald" className="gap-1 tabular-nums">
                <ShieldCheck className="h-3 w-3" />
                Consent {formatDateTime(consent.consentedAt)}
              </Badge>
            ) : null}
          </div>
          <p className="text-sm font-medium text-navy">
            {lead.buyerFullName}{' '}
            <span className="font-normal text-muted-foreground tabular-nums">
              · {lead.buyerPhoneE164}
            </span>
            {lead.buyerEmail ? (
              <span className="font-normal text-muted-foreground"> · {lead.buyerEmail}</span>
            ) : null}
          </p>
          <p className="text-xs text-muted-foreground">
            {lead.projectTitle} · {lead.builderBrandName}
          </p>
          <p className="text-xs text-muted-foreground">
            Partner: {lead.partnerFullName}
            {lead.partnerEmail ? ` (${lead.partnerEmail})` : ''} ·{' '}
            <span className="tabular-nums">{lead.partnerPhoneE164}</span>
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onInspect}
          className="w-full shrink-0 sm:w-auto"
        >
          Inspect &amp; override
        </Button>
      </div>

      <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2 border-t border-border pt-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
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
          <dt className="text-muted-foreground">Submitted</dt>
          <dd className="mt-0.5 font-medium text-navy tabular-nums">
            {formatDateTime(lead.submittedAt)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">SLA due</dt>
          <dd className="mt-0.5 font-medium text-navy tabular-nums">
            {formatDateTime(lead.slaDueAt)}
          </dd>
        </div>
      </dl>

      {lead.builderRejectionReason ? (
        <p className="mt-3 rounded-lg border border-danger/20 bg-danger/5 px-3 py-2 text-xs text-danger">
          Rejection reason: {lead.builderRejectionReason}
        </p>
      ) : null}
    </div>
  );
}

function AdminLeadDetailDrawer({
  leadId,
  onClose,
  onLeadUpdated,
}: {
  leadId: string;
  onClose: () => void;
  onLeadUpdated: () => void;
}) {
  const { data, error, loading, reload } = usePortalData<AdminLeadDetailDto>(
    `/admin/leads/${leadId}`,
  );

  const [targetStatus, setTargetStatus] = useState<LeadStatus | ''>('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [overrideError, setOverrideError] = useState<unknown>(null);
  const [overrideLocalError, setOverrideLocalError] = useState<string | null>(null);
  const [overrideSuccess, setOverrideSuccess] = useState<string | null>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  useEffect(() => {
    setTargetStatus('');
    setReason('');
    setOverrideError(null);
    setOverrideLocalError(null);
    setOverrideSuccess(null);
  }, [leadId]);

  async function handleOverride(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setOverrideError(null);
    setOverrideLocalError(null);
    setOverrideSuccess(null);
    if (!targetStatus) {
      setOverrideLocalError('Select the target lead status.');
      return;
    }
    if (!reason.trim()) {
      setOverrideLocalError('An override reason is mandatory.');
      return;
    }
    setSaving(true);
    try {
      const updated = await apiRequest<AdminLeadDetailDto>(
        `/admin/leads/${leadId}/override-status`,
        {
          method: 'POST',
          body: { status: targetStatus, reason: reason.trim() },
        },
      );
      setOverrideSuccess(
        `Lead ${updated.leadCode} moved to ${humanizeEnum(updated.status)}. Partner was notified and the change is audited.`,
      );
      setTargetStatus('');
      setReason('');
      reload();
      onLeadUpdated();
    } catch (err) {
      setOverrideError(err);
    } finally {
      setSaving(false);
    }
  }

  const lead = data;
  const validTransitions = lead ? LEAD_TRANSITIONS[lead.status] : [];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-navy/40"
      role="dialog"
      aria-modal="true"
      aria-label="Admin lead detail"
    >
      <div className="flex h-full w-full max-w-2xl flex-col bg-background shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-border bg-white px-4 py-4 sm:px-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-navy tabular-nums">
                {lead ? `Lead ${lead.leadCode}` : 'Lead detail'}
              </h2>
              {lead ? <StatusBadge status={lead.status} /> : null}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Locked snapshot, consent proof, disputes, timeline and audited admin overrides.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close lead detail"
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-background hover:text-navy"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          {loading && !lead ? (
            <div className="py-10 text-center text-sm text-muted-foreground" aria-busy="true">
              Loading lead detail…
            </div>
          ) : error && !lead ? (
            <div className="space-y-3">
              <ApiErrorAlert error={error} />
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={reload}>
                  Retry
                </Button>
                <Button type="button" variant="ghost" onClick={onClose}>
                  Close
                </Button>
              </div>
            </div>
          ) : lead ? (
            <div className="space-y-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Buyer, partner &amp; project</CardTitle>
                </CardHeader>
                <CardContent>
                  <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 text-xs sm:grid-cols-2">
                    <div>
                      <dt className="text-muted-foreground">Buyer</dt>
                      <dd className="mt-0.5 font-medium text-navy">{lead.buyerFullName}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Buyer phone</dt>
                      <dd className="mt-0.5 font-medium text-navy tabular-nums">
                        {lead.buyerPhoneE164}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Buyer email</dt>
                      <dd className="mt-0.5 break-all font-medium text-navy">
                        {lead.buyerEmail ?? '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Partner</dt>
                      <dd className="mt-0.5 font-medium text-navy">
                        {lead.partnerFullName}
                        {lead.partnerEmail ? ` · ${lead.partnerEmail}` : ''} ·{' '}
                        <span className="tabular-nums">{lead.partnerPhoneE164}</span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Project</dt>
                      <dd className="mt-0.5 font-medium text-navy">
                        {lead.projectTitle} · {lead.builderBrandName}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Lead ID</dt>
                      <dd className="mt-0.5 break-all font-mono text-[11px] text-navy tabular-nums">
                        {lead.id}
                      </dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="text-muted-foreground">Buyer notes</dt>
                      <dd className="mt-0.5 whitespace-pre-line text-navy">
                        {lead.buyerNotes ?? '—'}
                      </dd>
                    </div>
                  </dl>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Lock className="h-4 w-4 text-navy" />
                    Locked commercial snapshot
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {lead.commercialTerms ? (
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                      <div>
                        <dt className="text-muted-foreground">Route</dt>
                        <dd className="mt-0.5 font-medium text-navy">
                          {lead.commercialTerms.commissionRoute}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Builder commission</dt>
                        <dd className="mt-0.5 font-medium text-navy tabular-nums">
                          {formatBps(lead.commercialTerms.builderCommissionBps)} (
                          {lead.commercialTerms.builderCommissionBps} bps)
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Mandate version</dt>
                        <dd className="mt-0.5 font-medium text-navy tabular-nums">
                          v{lead.commercialTerms.mandateVersionNumber}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Base retention</dt>
                        <dd className="mt-0.5 font-medium text-navy tabular-nums">
                          {formatBps(lead.commercialTerms.basePlatformRetentionBps)} (
                          {lead.commercialTerms.basePlatformRetentionBps} bps)
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Tier discounts</dt>
                        <dd className="mt-0.5 font-medium text-navy">
                          {lead.commercialTerms.tierDiscountsAllowed ? 'Allowed' : 'Not allowed'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Qualifying event</dt>
                        <dd className="mt-0.5 font-medium text-navy">
                          {humanizeEnum(lead.commercialTerms.qualifyingEventSnapshot)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Payment timeline</dt>
                        <dd className="mt-0.5 font-medium text-navy tabular-nums">
                          {lead.commercialTerms.paymentTimelineDays} days
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Protection / SLA</dt>
                        <dd className="mt-0.5 font-medium text-navy tabular-nums">
                          {lead.commercialTerms.leadProtectionDays}d /{' '}
                          {lead.commercialTerms.builderSlaHours}h
                        </dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-muted-foreground">Snapshotted at</dt>
                        <dd className="mt-0.5 font-medium text-navy tabular-nums">
                          {formatDateTime(lead.commercialTerms.snapshottedAt)}
                        </dd>
                      </div>
                      {lead.commercialTerms.deductionsNoteSnapshot ? (
                        <div className="col-span-2">
                          <dt className="text-muted-foreground">Deductions note snapshot</dt>
                          <dd className="mt-0.5 text-navy">
                            {lead.commercialTerms.deductionsNoteSnapshot}
                          </dd>
                        </div>
                      ) : null}
                    </dl>
                  ) : (
                    <Alert variant="warning">No commercial snapshot found.</Alert>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <ShieldCheck className="h-4 w-4 text-emerald" />
                    Buyer consent proof
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {lead.consent ? (
                    <div className="space-y-2.5 text-xs">
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                        <div>
                          <dt className="text-muted-foreground">Version</dt>
                          <dd className="mt-0.5 font-medium text-navy tabular-nums">
                            {lead.consent.consentVersion}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Language</dt>
                          <dd className="mt-0.5 font-medium text-navy">
                            {languageLabel(lead.consent.noticeLanguage)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Verified via</dt>
                          <dd className="mt-0.5 font-medium text-navy">
                            {verifiedViaLabel(lead.consent.verifiedVia)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Consented at</dt>
                          <dd className="mt-0.5 font-medium text-navy tabular-nums">
                            {formatDateTime(lead.consent.consentedAt)}
                          </dd>
                        </div>
                      </dl>
                      <div>
                        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                          Purpose text shown to buyer
                        </p>
                        <p className="mt-1 whitespace-pre-line rounded-lg border border-border bg-background/50 p-2.5 text-[11px] leading-relaxed text-navy">
                          {lead.consent.purposeTextSnapshot}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <Alert variant="warning">No buyer consent proof recorded.</Alert>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Lifecycle &amp; SLA</CardTitle>
                </CardHeader>
                <CardContent>
                  <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 text-xs sm:grid-cols-2">
                    <div>
                      <dt className="text-muted-foreground">Submitted at</dt>
                      <dd className="mt-0.5 font-medium text-navy tabular-nums">
                        {formatDateTime(lead.submittedAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">SLA due at</dt>
                      <dd className="mt-0.5 font-medium text-navy tabular-nums">
                        {formatDateTime(lead.slaDueAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Builder responded</dt>
                      <dd className="mt-0.5 font-medium text-navy tabular-nums">
                        {formatDateTime(lead.builderRespondedAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Protection expires</dt>
                      <dd className="mt-0.5 font-medium text-navy tabular-nums">
                        {formatDateTime(lead.protectionExpiresAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Closed at</dt>
                      <dd className="mt-0.5 font-medium text-navy tabular-nums">
                        {formatDateTime(lead.closedAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Same-builder flag</dt>
                      <dd className="mt-0.5 font-medium text-navy">
                        {lead.isSameBuilderExistingLead ? 'Flagged (soft warning)' : 'Not flagged'}
                      </dd>
                    </div>
                    {lead.builderRejectionReason ? (
                      <div className="sm:col-span-2">
                        <dt className="text-muted-foreground">Rejection reason</dt>
                        <dd className="mt-0.5 text-danger">{lead.builderRejectionReason}</dd>
                      </div>
                    ) : null}
                  </dl>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Disputes on this lead</CardTitle>
                </CardHeader>
                <CardContent>
                  {lead.disputes.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No disputes linked to this lead.</p>
                  ) : (
                    <div className="space-y-2">
                      {lead.disputes.map((dispute) => (
                        <div
                          key={dispute.id}
                          className="rounded-lg border border-border bg-white p-3 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-navy tabular-nums">
                              {dispute.disputeCode}
                            </span>
                            <StatusBadge status={dispute.status} />
                            <Badge variant="outline">{humanizeEnum(dispute.category)}</Badge>
                          </div>
                          <p className="mt-1.5 whitespace-pre-line text-navy">
                            {dispute.description}
                          </p>
                          {dispute.resolutionNote ? (
                            <p className="mt-1.5 text-muted-foreground">
                              Resolution: {dispute.resolutionNote}
                            </p>
                          ) : null}
                          <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                            Opened {formatDateTime(dispute.createdAt)}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Audited admin status override</CardTitle>
                  <CardDescription className="text-xs">
                    Every override writes immutable lead status history, an audit log entry and a
                    partner notification. A reason is mandatory.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {overrideError ? (
                    <div className="mb-3">
                      <ApiErrorAlert error={overrideError} />
                    </div>
                  ) : null}
                  {overrideSuccess ? (
                    <Alert variant="success" className="mb-3">
                      {overrideSuccess}
                    </Alert>
                  ) : null}
                  {validTransitions.length === 0 ? (
                    <Alert variant="info">
                      No further status transitions are available from {humanizeEnum(lead.status)}.
                    </Alert>
                  ) : (
                    <form onSubmit={handleOverride} className="space-y-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="admin-override-status" className="text-xs">
                          Target status (from {humanizeEnum(lead.status)})
                        </Label>
                        <Select
                          id="admin-override-status"
                          value={targetStatus}
                          onChange={(event) =>
                            setTargetStatus(event.target.value as LeadStatus | '')
                          }
                        >
                          <option value="">Select target status</option>
                          {validTransitions.map((value) => (
                            <option key={value} value={value}>
                              {humanizeEnum(value)}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="admin-override-reason" className="text-xs">
                          Reason (mandatory)
                        </Label>
                        <Textarea
                          id="admin-override-reason"
                          value={reason}
                          onChange={(event) => setReason(event.target.value)}
                          placeholder="Document the operational reason for this override."
                          maxLength={2000}
                          className="min-h-20 bg-white"
                        />
                      </div>
                      {overrideLocalError ? (
                        <p className="text-xs text-danger">{overrideLocalError}</p>
                      ) : null}
                      <Button
                        type="submit"
                        disabled={saving}
                        className="w-full sm:w-auto"
                      >
                        {saving ? 'Applying override…' : 'Apply admin override'}
                      </Button>
                    </form>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Status timeline</CardTitle>
                </CardHeader>
                <CardContent>
                  {lead.history.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No status history recorded.</p>
                  ) : (
                    <ol className="relative space-y-3 border-l border-border pl-4">
                      {lead.history.map((entry) => (
                        <li key={entry.id} className="relative text-xs">
                          <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-emerald ring-4 ring-white" />
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-medium text-navy">
                              {entry.fromStatus
                                ? `${humanizeEnum(entry.fromStatus)} → ${humanizeEnum(entry.toStatus)}`
                                : `Submitted as ${humanizeEnum(entry.toStatus)}`}
                            </p>
                            <span className="text-[11px] text-muted-foreground tabular-nums">
                              {formatDateTime(entry.createdAt)}
                            </span>
                          </div>
                          {entry.reason ? (
                            <p className="mt-0.5 text-navy">Reason: {entry.reason}</p>
                          ) : null}
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            Actor: {entry.actorRole ? humanizeEnum(entry.actorRole) : 'System'}
                            {entry.actorUserId ? (
                              <>
                                {' · '}
                                <span className="break-all font-mono tabular-nums">
                                  {entry.actorUserId}
                                </span>
                              </>
                            ) : null}
                          </p>
                        </li>
                      ))}
                    </ol>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
