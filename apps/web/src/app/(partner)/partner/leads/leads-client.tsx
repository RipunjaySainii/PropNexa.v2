'use client';

import { useCallback, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  LEAD_STATUSES,
  type CommissionRoute,
  type LeadStatus,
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
import { Select } from '@/components/ui/select';
import { ApiError } from '@/lib/api-client';
import {
  formatBps,
  formatDateTime,
  humanizeEnum,
} from '@/lib/format';
import type {
  PartnerLeadListResponse,
  PartnerProjectsResponse,
} from '@/lib/lead-types';
import { usePortalData } from '@/lib/use-portal-data';
import { LeadRegistrationModal } from './lead-registration-modal';

interface PartnerLeadsClientProps {
  initialProjectId?: string;
  initialRoute?: CommissionRoute;
}

export function PartnerLeadsClient({
  initialProjectId,
  initialRoute,
}: PartnerLeadsClientProps) {
  const router = useRouter();
  const projectsState = usePortalData<PartnerProjectsResponse>('/partner/projects');

  const [status, setStatus] = useState<LeadStatus | ''>('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [modalOpen, setModalOpen] = useState(Boolean(initialProjectId));

  const queryParams = new URLSearchParams();
  if (status) queryParams.set('status', status);
  if (search) queryParams.set('search', search);
  queryParams.set('page', String(page));
  queryParams.set('limit', '20');
  const leadsState = usePortalData<PartnerLeadListResponse>(
    `/partner/leads?${queryParams.toString()}`,
  );

  const closeModal = useCallback(() => setModalOpen(false), []);

  const handleCreated = useCallback(
    (lead: { id: string; leadCode: string }) => {
      setModalOpen(false);
      router.push(`/partner/leads/${lead.id}`);
    },
    [router],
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

  if (
    projectsState.error instanceof ApiError &&
    projectsState.error.code === 'PARTNER_KYC_REQUIRED'
  ) {
    return (
      <Card>
        <CardHeader>
          <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-warning/10 text-warning">
            <Lock className="h-5 w-5" />
          </span>
          <CardTitle>KYC approval required</CardTitle>
          <CardDescription>
            Partner KYC must be APPROVED before you can view live project mandate terms, send
            buyer consent OTPs, or register buyer leads.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Link href="/partner/profile" className={buttonVariants({ variant: 'accent' })}>
            Go to profile &amp; KYC
          </Link>
        </CardContent>
      </Card>
    );
  }

  if (projectsState.loading && !projectsState.data) {
    return (
      <Card aria-busy="true">
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          Loading live projects and your leads…
        </CardContent>
      </Card>
    );
  }

  if (projectsState.error && !projectsState.data) {
    return (
      <div className="space-y-3">
        <ApiErrorAlert error={projectsState.error} />
        <Button type="button" variant="outline" onClick={projectsState.reload}>
          Retry
        </Button>
      </div>
    );
  }

  const projects = projectsState.data?.data ?? [];
  const eligibleProjects = projects.filter(
    (project) => project.commissionMandates.length > 0,
  );
  const leads = leadsState.data?.data ?? [];
  const meta = leadsState.data?.meta;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald/10 text-emerald">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-semibold text-navy">Consent-first lead registration</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Every lead requires a verified BUYER_CONSENT OTP and locks the active mandate terms
              at submission.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="accent"
          onClick={() => setModalOpen(true)}
          className="w-full sm:w-auto"
        >
          <Plus className="h-4 w-4" />
          Register buyer lead
        </Button>
      </div>

      {eligibleProjects.length === 0 ? (
        <Alert variant="info">
          No live projects with active commission mandates are available yet.{' '}
          <Link href="/partner/projects" className="font-medium underline">
            Review project terms
          </Link>
          .
        </Alert>
      ) : null}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Your leads</CardTitle>
          <CardDescription>
            Own leads only. Open a lead to review its immutable commercial snapshot, consent proof
            and status timeline.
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
                aria-label="Search leads"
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

          {leadsState.loading && !leadsState.data ? (
            <div className="py-8 text-center text-sm text-muted-foreground" aria-busy="true">
              Loading your leads…
            </div>
          ) : leadsState.error && !leadsState.data ? (
            <div className="space-y-3">
              <ApiErrorAlert error={leadsState.error} />
              <Button type="button" variant="outline" onClick={leadsState.reload}>
                <RefreshCw className="h-4 w-4" />
                Retry
              </Button>
            </div>
          ) : leads.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border py-10 text-center">
              <p className="text-sm font-medium text-navy">No leads found.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {status || search
                  ? 'Try clearing the filters or search a different buyer.'
                  : 'Register your first consented buyer lead to get started.'}
              </p>
            </div>
          ) : (
            <>
              {leadsState.error ? <ApiErrorAlert error={leadsState.error} /> : null}
              <div className="space-y-3">
                {leads.map((lead) => (
                  <div
                    key={lead.id}
                    className="rounded-xl border border-border bg-white p-4 transition-shadow hover:shadow-sm"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/partner/leads/${lead.id}`}
                            className="font-mono text-sm font-semibold text-navy tabular-nums hover:text-emerald"
                          >
                            {lead.leadCode}
                          </Link>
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
                        <p className="truncate text-sm font-medium text-navy">
                          {lead.buyerFullName}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          <span className="tabular-nums">{lead.buyerPhoneE164}</span> ·{' '}
                          {lead.projectTitle} · {lead.builderBrandName}
                        </p>
                      </div>
                      <Link
                        href={`/partner/leads/${lead.id}`}
                        className={buttonVariants({
                          variant: 'outline',
                          size: 'sm',
                          className: 'w-full sm:w-auto',
                        })}
                      >
                        View snapshot
                      </Link>
                    </div>

                    <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2 border-t border-border pt-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <dt className="text-muted-foreground">Submitted</dt>
                        <dd className="mt-0.5 font-medium text-navy tabular-nums">
                          {formatDateTime(lead.submittedAt)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Builder SLA due</dt>
                        <dd className="mt-0.5 font-medium text-navy tabular-nums">
                          {formatDateTime(lead.slaDueAt)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Locked commission</dt>
                        <dd className="mt-0.5 font-medium text-navy tabular-nums">
                          {lead.commercialTerms
                            ? `${formatBps(lead.commercialTerms.builderCommissionBps)} (${lead.commercialTerms.builderCommissionBps} bps)`
                            : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Mandate version</dt>
                        <dd className="mt-0.5 font-medium text-navy tabular-nums">
                          {lead.commercialTerms
                            ? `v${lead.commercialTerms.mandateVersionNumber}`
                            : '—'}
                        </dd>
                      </div>
                    </dl>

                    {lead.builderRejectionReason ? (
                      <p className="mt-3 rounded-lg border border-danger/20 bg-danger/5 px-3 py-2 text-xs text-danger">
                        Rejection reason: {lead.builderRejectionReason}
                      </p>
                    ) : null}
                  </div>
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

      {modalOpen ? (
        <LeadRegistrationModal
          projects={projects}
          initialProjectId={initialProjectId}
          initialRoute={initialRoute}
          onClose={closeModal}
          onCreated={handleCreated}
        />
      ) : null}
    </div>
  );
}
