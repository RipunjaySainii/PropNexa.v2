'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Clock,
  FileText,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { ConsentWithdrawalResponseDto } from '@propnexa/shared';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { PortalErrorState, PortalLoadingState } from '@/components/portal-states';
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
import { apiRequest } from '@/lib/api-client';
import {
  formatBps,
  formatDateTime,
  humanizeEnum,
} from '@/lib/format';
import type { PartnerLeadDetailDto } from '@/lib/lead-types';
import { usePortalData } from '@/lib/use-portal-data';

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

export function PartnerLeadDetailClient({ leadId }: { leadId: string }) {
  const { data, error, loading, reload } = usePortalData<PartnerLeadDetailDto>(
    `/partner/leads/${leadId}`,
  );
  const [withdrawReason, setWithdrawReason] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState<unknown>(null);
  const [withdrawSuccess, setWithdrawSuccess] = useState<string | null>(null);

  async function handleWithdrawConsent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWithdrawError(null);
    setWithdrawSuccess(null);
    setWithdrawing(true);
    try {
      const result = await apiRequest<ConsentWithdrawalResponseDto>(
        `/partner/leads/${leadId}/consent/withdraw`,
        {
          method: 'POST',
          body: withdrawReason.trim() ? { reason: withdrawReason.trim() } : {},
        },
      );
      setWithdrawSuccess(
        result.alreadyWithdrawn
          ? `Consent was already withdrawn on ${formatDateTime(result.withdrawnAt)}. No further change was recorded.`
          : `Buyer consent withdrawn on ${formatDateTime(result.withdrawnAt)}. This action is one-way.`,
      );
      setWithdrawReason('');
      reload();
    } catch (err) {
      setWithdrawError(err);
    } finally {
      setWithdrawing(false);
    }
  }

  if (loading && !data) {
    return <PortalLoadingState message="Loading lead snapshot and timeline…" />;
  }

  if (error && !data) {
    return (
      <PortalErrorState error={error} onRetry={reload}>
        <Link href="/partner/leads" className={buttonVariants({ variant: 'ghost' })}>
          Back to leads
        </Link>
      </PortalErrorState>
    );
  }

  if (!data) {
    return (
      <PortalErrorState
        error={new Error('This lead could not be loaded. It may have been removed or you may not have access.')}
      >
        <Link href="/partner/leads" className={buttonVariants({ variant: 'ghost' })}>
          Back to leads
        </Link>
      </PortalErrorState>
    );
  }
  const lead = data;
  const terms = lead.commercialTerms;
  const consent = lead.consent;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Link
          href="/partner/leads"
          className={buttonVariants({
            variant: 'ghost',
            size: 'sm',
            className: 'w-fit px-0 sm:px-3',
          })}
        >
          <ArrowLeft className="h-4 w-4" />
          All leads
        </Link>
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
              Same builder existing lead
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-navy/5 text-navy">
                <Lock className="h-4 w-4" />
              </span>
              <div>
                <CardTitle className="text-base">Locked commercial snapshot</CardTitle>
                <CardDescription className="mt-1 text-xs">
                  Captured at lead submission. Immutable — later mandate versions never change this
                  lead&apos;s terms.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {terms ? (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
                <div>
                  <dt className="text-muted-foreground">Commission route</dt>
                  <dd className="mt-0.5 font-semibold text-navy">{terms.commissionRoute}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Builder commission</dt>
                  <dd className="mt-0.5 font-semibold text-navy tabular-nums">
                    {formatBps(terms.builderCommissionBps)} ({terms.builderCommissionBps} bps)
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Mandate version</dt>
                  <dd className="mt-0.5 font-medium text-navy tabular-nums">
                    v{terms.mandateVersionNumber}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Base platform retention</dt>
                  <dd className="mt-0.5 font-medium text-navy tabular-nums">
                    {formatBps(terms.basePlatformRetentionBps)} ({terms.basePlatformRetentionBps}{' '}
                    bps)
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Tier discounts</dt>
                  <dd className="mt-0.5 font-medium text-navy">
                    {terms.tierDiscountsAllowed ? 'Allowed' : 'Not allowed'}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Qualifying event</dt>
                  <dd className="mt-0.5 font-medium text-navy">
                    {humanizeEnum(terms.qualifyingEventSnapshot)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Payment timeline</dt>
                  <dd className="mt-0.5 font-medium text-navy tabular-nums">
                    {terms.paymentTimelineDays} days
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Lead protection</dt>
                  <dd className="mt-0.5 font-medium text-navy tabular-nums">
                    {terms.leadProtectionDays} days
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Builder SLA</dt>
                  <dd className="mt-0.5 font-medium text-navy tabular-nums">
                    {terms.builderSlaHours} hours
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Snapshotted at</dt>
                  <dd className="mt-0.5 font-medium text-navy tabular-nums">
                    {formatDateTime(terms.snapshottedAt)}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-muted-foreground">Mandate reference</dt>
                  <dd className="mt-0.5 break-all font-mono text-[11px] text-navy tabular-nums">
                    {terms.mandateId}
                  </dd>
                </div>
                {terms.deductionsNoteSnapshot ? (
                  <div className="col-span-2">
                    <dt className="text-muted-foreground">Deductions note snapshot</dt>
                    <dd className="mt-0.5 text-navy">{terms.deductionsNoteSnapshot}</dd>
                  </div>
                ) : null}
              </dl>
            ) : (
              <Alert variant="warning">No commercial terms snapshot was found for this lead.</Alert>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald/10 text-emerald">
                <ShieldCheck className="h-4 w-4" />
              </span>
              <div>
                <CardTitle className="text-base">Buyer consent proof</CardTitle>
                <CardDescription className="mt-1 text-xs">
                  Timestamp, verification channel and the exact notice shown to the buyer. OTP codes
                  and hashes are never stored in or exposed by lead responses.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {consent ? (
              <div className="space-y-3">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
                  <div>
                    <dt className="text-muted-foreground">Consent version</dt>
                    <dd className="mt-0.5 font-medium text-navy tabular-nums">
                      {consent.consentVersion}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Notice language</dt>
                    <dd className="mt-0.5 font-medium text-navy">
                      {languageLabel(consent.noticeLanguage)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Verified via</dt>
                    <dd className="mt-0.5 font-medium text-navy">
                      {verifiedViaLabel(consent.verifiedVia)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Consented at</dt>
                    <dd className="mt-0.5 font-medium text-navy tabular-nums">
                      {formatDateTime(consent.consentedAt)}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-muted-foreground">Withdrawn at</dt>
                    <dd className="mt-0.5 font-medium text-navy tabular-nums">
                      {consent.withdrawnAt ? formatDateTime(consent.withdrawnAt) : 'Not withdrawn'}
                    </dd>
                  </div>
                </dl>
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                    Purpose text shown to buyer
                  </p>
                  <p className="mt-1 whitespace-pre-line rounded-lg border border-border bg-background/50 p-3 text-xs leading-relaxed text-navy">
                    {consent.purposeTextSnapshot}
                  </p>
                </div>
                <div className="space-y-2 border-t border-border pt-3">
                  {withdrawError ? <ApiErrorAlert error={withdrawError} /> : null}
                  {withdrawSuccess ? <Alert variant="success">{withdrawSuccess}</Alert> : null}
                  {consent.withdrawnAt ? (
                    <Alert variant="warning">
                      Consent was withdrawn on{' '}
                      <span className="font-medium tabular-nums">
                        {formatDateTime(consent.withdrawnAt)}
                      </span>
                      . Withdrawal is one-way; immutable ledger, commercial terms and audit records
                      are retained.
                    </Alert>
                  ) : (
                    <form onSubmit={handleWithdrawConsent} className="space-y-2">
                      <div className="space-y-1.5">
                        <Label htmlFor={`withdraw-reason-${lead.id}`} className="text-xs">
                          Withdrawal reason (optional)
                        </Label>
                        <Input
                          id={`withdraw-reason-${lead.id}`}
                          value={withdrawReason}
                          onChange={(event) => setWithdrawReason(event.target.value)}
                          maxLength={500}
                          placeholder="Recorded in the audit trail"
                        />
                      </div>
                      <Button type="submit" variant="destructive" size="sm" disabled={withdrawing}>
                        <ShieldAlert className="h-3.5 w-3.5" />
                        {withdrawing ? 'Withdrawing consent…' : 'Withdraw buyer consent'}
                      </Button>
                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        One-way action: once withdrawn, consent cannot be reinstated. Ledger entries,
                        commercial terms snapshots and audit logs are never deleted.
                      </p>
                    </form>
                  )}
                </div>
              </div>
            ) : (
              <Alert variant="warning">No buyer consent proof was found for this lead.</Alert>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-navy/5 text-navy">
                <Building2 className="h-4 w-4" />
              </span>
              <div>
                <CardTitle className="text-base">Buyer &amp; lead lifecycle</CardTitle>
                <CardDescription className="mt-1 text-xs">
                  {lead.projectTitle} · {lead.builderBrandName}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <dl className="grid grid-cols-1 gap-x-4 gap-y-3 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Buyer name</dt>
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
                <dt className="text-muted-foreground">Lead ID</dt>
                <dd className="mt-0.5 break-all font-mono text-[11px] text-navy tabular-nums">
                  {lead.id}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-muted-foreground">Buyer notes</dt>
                <dd className="mt-0.5 whitespace-pre-line text-navy">{lead.buyerNotes ?? '—'}</dd>
              </div>
            </dl>

            <div className="grid grid-cols-1 gap-3 border-t border-border pt-3 text-xs sm:grid-cols-2">
              <div className="flex items-start gap-2">
                <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <div>
                  <p className="text-muted-foreground">Submitted</p>
                  <p className="mt-0.5 font-medium text-navy tabular-nums">
                    {formatDateTime(lead.submittedAt)}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <div>
                  <p className="text-muted-foreground">Builder SLA due</p>
                  <p className="mt-0.5 font-medium text-navy tabular-nums">
                    {formatDateTime(lead.slaDueAt)}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <div>
                  <p className="text-muted-foreground">Builder responded</p>
                  <p className="mt-0.5 font-medium text-navy tabular-nums">
                    {formatDateTime(lead.builderRespondedAt)}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <div>
                  <p className="text-muted-foreground">Protection expires</p>
                  <p className="mt-0.5 font-medium text-navy tabular-nums">
                    {formatDateTime(lead.protectionExpiresAt)}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <div>
                  <p className="text-muted-foreground">Closed at</p>
                  <p className="mt-0.5 font-medium text-navy tabular-nums">
                    {formatDateTime(lead.closedAt)}
                  </p>
                </div>
              </div>
            </div>

            {lead.builderRejectionReason ? (
              <Alert variant="error">
                <span className="font-medium">Rejection reason:</span>{' '}
                {lead.builderRejectionReason}
              </Alert>
            ) : null}

            {lead.isSameBuilderExistingLead ? (
              <Alert variant="warning">
                Another active lead for this buyer already exists with the same builder on a
                different project. This is a soft warning and did not block registration.
              </Alert>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-navy/5 text-navy">
                <FileText className="h-4 w-4" />
              </span>
              <div>
                <CardTitle className="text-base">Status timeline</CardTitle>
                <CardDescription className="mt-1 text-xs">
                  Append-only history of every lead status change, actor and reason.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {lead.history.length === 0 ? (
              <p className="text-xs text-muted-foreground">No status history recorded yet.</p>
            ) : (
              <ol className="relative space-y-4 border-l border-border pl-4">
                {lead.history.map((entry) => (
                  <li key={entry.id} className="relative">
                    <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-emerald ring-4 ring-white" />
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-navy">
                        {entry.fromStatus
                          ? `${humanizeEnum(entry.fromStatus)} → ${humanizeEnum(entry.toStatus)}`
                          : `Submitted as ${humanizeEnum(entry.toStatus)}`}
                      </p>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {formatDateTime(entry.createdAt)}
                      </span>
                    </div>
                    {entry.reason ? (
                      <p className="mt-1 text-xs text-navy">Reason: {entry.reason}</p>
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
    </div>
  );
}
