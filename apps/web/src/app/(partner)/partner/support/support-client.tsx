'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { LifeBuoy, MessageSquareWarning, Plus, RefreshCw } from 'lucide-react';
import {
  DISPUTE_CATEGORIES,
  DISPUTE_STATUSES,
  TICKET_STATUSES,
  type DisputeCategory,
  type DisputeStatus,
  type TicketStatus,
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
import type {
  DisputeDto,
  DisputeListResponse,
  PartnerLeadListResponse,
  TicketDto,
  TicketListResponse,
} from '@/lib/lead-types';
import { usePortalData } from '@/lib/use-portal-data';
import { PartnerDataRightsPanel } from './data-rights-panel';

const TICKET_CATEGORIES = [
  { value: 'LEADS', label: 'Leads & protection' },
  { value: 'DISPUTES', label: 'Disputes' },
  { value: 'COMMISSION', label: 'Commission & payouts' },
  { value: 'ACCOUNT_KYC', label: 'Account & KYC' },
  { value: 'OTHER', label: 'Other' },
];

export function PartnerSupportClient() {
  const leadsState = usePortalData<PartnerLeadListResponse>('/partner/leads?limit=100');

  const [disputeStatus, setDisputeStatus] = useState<DisputeStatus | ''>('');
  const [disputeCategoryFilter, setDisputeCategoryFilter] = useState<DisputeCategory | ''>('');
  const disputeParams = new URLSearchParams();
  if (disputeStatus) disputeParams.set('status', disputeStatus);
  if (disputeCategoryFilter) disputeParams.set('category', disputeCategoryFilter);
  disputeParams.set('limit', '50');
  const disputesState = usePortalData<DisputeListResponse>(
    `/partner/disputes?${disputeParams.toString()}`,
  );

  const [ticketStatus, setTicketStatus] = useState<TicketStatus | ''>('');
  const ticketParams = new URLSearchParams();
  if (ticketStatus) ticketParams.set('status', ticketStatus);
  ticketParams.set('limit', '50');
  const ticketsState = usePortalData<TicketListResponse>(
    `/partner/tickets?${ticketParams.toString()}`,
  );

  const ownLeads = leadsState.data?.data ?? [];

  const [disputeLeadId, setDisputeLeadId] = useState('');
  const [competingLeadId, setCompetingLeadId] = useState('');
  const [disputeCategory, setDisputeCategory] =
    useState<DisputeCategory>('DUPLICATE_OWNERSHIP');
  const [disputeDescription, setDisputeDescription] = useState('');
  const [creatingDispute, setCreatingDispute] = useState(false);
  const [disputeError, setDisputeError] = useState<unknown>(null);
  const [disputeSuccess, setDisputeSuccess] = useState<string | null>(null);

  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketCategory, setTicketCategory] = useState('LEADS');
  const [ticketDescription, setTicketDescription] = useState('');
  const [creatingTicket, setCreatingTicket] = useState(false);
  const [ticketError, setTicketError] = useState<unknown>(null);
  const [ticketSuccess, setTicketSuccess] = useState<string | null>(null);

  const selectedLead = ownLeads.find((lead) => lead.id === disputeLeadId) ?? null;
  const competingOptions = selectedLead
    ? ownLeads.filter(
        (lead) => lead.projectId === selectedLead.projectId && lead.id !== selectedLead.id,
      )
    : [];

  async function handleCreateDispute(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDisputeError(null);
    setDisputeSuccess(null);
    if (!disputeLeadId) {
      setDisputeError(new Error('Select one of your leads to open a dispute.'));
      return;
    }
    if (disputeDescription.trim().length < 5) {
      setDisputeError(new Error('Describe the dispute using at least 5 characters.'));
      return;
    }
    setCreatingDispute(true);
    try {
      const created = await apiRequest<DisputeDto>('/partner/disputes', {
        method: 'POST',
        body: {
          leadId: disputeLeadId,
          category: disputeCategory,
          description: disputeDescription.trim(),
          ...(competingLeadId ? { competingLeadId } : {}),
        },
      });
      setDisputeSuccess(
        `Dispute ${created.disputeCode} opened (${humanizeEnum(created.status)}). Lead ${created.leadCode} status: ${humanizeEnum(created.leadStatus)}.`,
      );
      setDisputeDescription('');
      setCompetingLeadId('');
      disputesState.reload();
      leadsState.reload();
    } catch (err) {
      setDisputeError(err);
    } finally {
      setCreatingDispute(false);
    }
  }

  async function handleCreateTicket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTicketError(null);
    setTicketSuccess(null);
    if (ticketSubject.trim().length < 3) {
      setTicketError(new Error('Enter a subject of at least 3 characters.'));
      return;
    }
    if (ticketDescription.trim().length < 5) {
      setTicketError(new Error('Describe your request using at least 5 characters.'));
      return;
    }
    setCreatingTicket(true);
    try {
      const created = await apiRequest<TicketDto>('/partner/tickets', {
        method: 'POST',
        body: {
          subject: ticketSubject.trim(),
          category: ticketCategory,
          description: ticketDescription.trim(),
        },
      });
      setTicketSuccess(`Support ticket ${created.ticketCode} created.`);
      setTicketSubject('');
      setTicketDescription('');
      ticketsState.reload();
    } catch (err) {
      setTicketError(err);
    } finally {
      setCreatingTicket(false);
    }
  }

  const disputes = disputesState.data?.data ?? [];
  const tickets = ticketsState.data?.data ?? [];

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-warning/10 text-warning">
            <MessageSquareWarning className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-lg font-semibold text-navy">Lead disputes</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Raise a dispute on one of your own leads (duplicate ownership, rejection appeal,
              protection expiry, commission or other). Active pre-booking leads move to DISPUTED
              until operations resolves the case.
            </p>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-5">
          <Card className="lg:col-span-2">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Open a dispute</CardTitle>
              <CardDescription>
                Only your own leads are listed. Include enough detail for operations review.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {disputeError ? (
                <div className="mb-3">
                  <ApiErrorAlert error={disputeError} />
                </div>
              ) : null}
              {disputeSuccess ? (
                <Alert variant="success" className="mb-3">
                  {disputeSuccess}
                </Alert>
              ) : null}
              <form onSubmit={handleCreateDispute} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="dispute-lead">Lead</Label>
                  <Select
                    id="dispute-lead"
                    value={disputeLeadId}
                    onChange={(event) => {
                      setDisputeLeadId(event.target.value);
                      setCompetingLeadId('');
                    }}
                    disabled={leadsState.loading || ownLeads.length === 0}
                  >
                    <option value="">
                      {leadsState.loading
                        ? 'Loading your leads…'
                        : ownLeads.length === 0
                          ? 'No leads available'
                          : 'Select a lead'}
                    </option>
                    {ownLeads.map((lead) => (
                      <option key={lead.id} value={lead.id}>
                        {lead.leadCode} · {lead.buyerFullName} · {lead.projectTitle} (
                        {humanizeEnum(lead.status)})
                      </option>
                    ))}
                  </Select>
                  {leadsState.error ? (
                    <p className="text-[11px] text-danger">
                      Could not load leads. Refresh the page to try again.
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="dispute-category">Category</Label>
                  <Select
                    id="dispute-category"
                    value={disputeCategory}
                    onChange={(event) =>
                      setDisputeCategory(event.target.value as DisputeCategory)
                    }
                  >
                    {DISPUTE_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {humanizeEnum(category)}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="dispute-competing-lead">
                    Competing lead on same project (optional)
                  </Label>
                  <Select
                    id="dispute-competing-lead"
                    value={competingLeadId}
                    onChange={(event) => setCompetingLeadId(event.target.value)}
                    disabled={!selectedLead || competingOptions.length === 0}
                  >
                    <option value="">None</option>
                    {competingOptions.map((lead) => (
                      <option key={lead.id} value={lead.id}>
                        {lead.leadCode} · {lead.buyerFullName} ({humanizeEnum(lead.status)})
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="dispute-description">Description</Label>
                  <Textarea
                    id="dispute-description"
                    value={disputeDescription}
                    onChange={(event) => setDisputeDescription(event.target.value)}
                    placeholder="Explain what happened and the outcome you are requesting."
                    maxLength={5000}
                    className="min-h-24"
                  />
                </div>

                <Button
                  type="submit"
                  variant="accent"
                  disabled={creatingDispute || ownLeads.length === 0}
                  className="w-full"
                >
                  <Plus className="h-4 w-4" />
                  {creatingDispute ? 'Opening dispute…' : 'Open dispute'}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="lg:col-span-3">
            <CardHeader className="pb-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <CardTitle className="text-base">Your disputes</CardTitle>
                  <CardDescription>
                    Track review status and operations resolution notes.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={disputesState.reload}
                  className="w-full sm:w-auto"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row">
                <Select
                  value={disputeStatus}
                  onChange={(event) =>
                    setDisputeStatus(event.target.value as DisputeStatus | '')
                  }
                  aria-label="Filter disputes by status"
                >
                  <option value="">All statuses</option>
                  {DISPUTE_STATUSES.map((value) => (
                    <option key={value} value={value}>
                      {humanizeEnum(value)}
                    </option>
                  ))}
                </Select>
                <Select
                  value={disputeCategoryFilter}
                  onChange={(event) =>
                    setDisputeCategoryFilter(event.target.value as DisputeCategory | '')
                  }
                  aria-label="Filter disputes by category"
                >
                  <option value="">All categories</option>
                  {DISPUTE_CATEGORIES.map((value) => (
                    <option key={value} value={value}>
                      {humanizeEnum(value)}
                    </option>
                  ))}
                </Select>
              </div>

              {disputesState.loading && !disputesState.data ? (
                <p className="py-6 text-center text-sm text-muted-foreground" aria-busy="true">
                  Loading disputes…
                </p>
              ) : disputesState.error && !disputesState.data ? (
                <div className="space-y-2">
                  <ApiErrorAlert error={disputesState.error} />
                  <Button type="button" variant="outline" size="sm" onClick={disputesState.reload}>
                    Retry
                  </Button>
                </div>
              ) : disputes.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border py-8 text-center text-xs text-muted-foreground">
                  No disputes found.
                </p>
              ) : (
                <div className="space-y-3">
                  {disputes.map((dispute) => (
                    <div
                      key={dispute.id}
                      className="rounded-xl border border-border bg-white p-4"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-navy tabular-nums">
                          {dispute.disputeCode}
                        </span>
                        <StatusBadge status={dispute.status} />
                        <Badge variant="outline">{humanizeEnum(dispute.category)}</Badge>
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">
                        <Link
                          href={`/partner/leads/${dispute.leadId}`}
                          className="font-mono font-medium text-navy tabular-nums hover:text-emerald"
                        >
                          {dispute.leadCode}
                        </Link>{' '}
                        · {dispute.leadBuyerName} · {dispute.projectTitle} ({dispute.builderBrandName}
                        ) · Lead status: {humanizeEnum(dispute.leadStatus)}
                      </p>
                      <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-navy">
                        {dispute.description}
                      </p>
                      {dispute.resolutionNote ? (
                        <div className="mt-3 rounded-lg border border-emerald/20 bg-emerald/5 p-3">
                          <p className="text-[11px] font-medium uppercase tracking-wide text-emerald">
                            Resolution
                          </p>
                          <p className="mt-1 whitespace-pre-line text-xs text-navy">
                            {dispute.resolutionNote}
                          </p>
                          <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                            Resolved {formatDateTime(dispute.resolvedAt)}
                          </p>
                        </div>
                      ) : null}
                      <p className="mt-2 text-[11px] text-muted-foreground tabular-nums">
                        Opened {formatDateTime(dispute.createdAt)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald/10 text-emerald">
            <LifeBuoy className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-lg font-semibold text-navy">Support tickets</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              General help requests about leads, protection windows, commission or your account.
            </p>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-5">
          <Card className="lg:col-span-2">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">New support ticket</CardTitle>
              <CardDescription>Share the details and our team will respond.</CardDescription>
            </CardHeader>
            <CardContent>
              {ticketError ? (
                <div className="mb-3">
                  <ApiErrorAlert error={ticketError} />
                </div>
              ) : null}
              {ticketSuccess ? (
                <Alert variant="success" className="mb-3">
                  {ticketSuccess}
                </Alert>
              ) : null}
              <form onSubmit={handleCreateTicket} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="ticket-subject">Subject</Label>
                  <Input
                    id="ticket-subject"
                    value={ticketSubject}
                    onChange={(event) => setTicketSubject(event.target.value)}
                    placeholder="Need help with lead protection"
                    maxLength={200}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ticket-category">Category</Label>
                  <Select
                    id="ticket-category"
                    value={ticketCategory}
                    onChange={(event) => setTicketCategory(event.target.value)}
                  >
                    {TICKET_CATEGORIES.map((category) => (
                      <option key={category.value} value={category.value}>
                        {category.label}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ticket-description">Description</Label>
                  <Textarea
                    id="ticket-description"
                    value={ticketDescription}
                    onChange={(event) => setTicketDescription(event.target.value)}
                    placeholder="Describe your question or request."
                    maxLength={5000}
                    className="min-h-24"
                  />
                </div>
                <Button
                  type="submit"
                  variant="accent"
                  disabled={creatingTicket}
                  className="w-full"
                >
                  <Plus className="h-4 w-4" />
                  {creatingTicket ? 'Creating ticket…' : 'Create support ticket'}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="lg:col-span-3">
            <CardHeader className="pb-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <CardTitle className="text-base">Your tickets</CardTitle>
                  <CardDescription>Track all support requests raised by your account.</CardDescription>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={ticketsState.reload}
                  className="w-full sm:w-auto"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <Select
                value={ticketStatus}
                onChange={(event) => setTicketStatus(event.target.value as TicketStatus | '')}
                aria-label="Filter tickets by status"
                className="sm:w-56"
              >
                <option value="">All statuses</option>
                {TICKET_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {humanizeEnum(value)}
                  </option>
                ))}
              </Select>

              {ticketsState.loading && !ticketsState.data ? (
                <p className="py-6 text-center text-sm text-muted-foreground" aria-busy="true">
                  Loading support tickets…
                </p>
              ) : ticketsState.error && !ticketsState.data ? (
                <div className="space-y-2">
                  <ApiErrorAlert error={ticketsState.error} />
                  <Button type="button" variant="outline" size="sm" onClick={ticketsState.reload}>
                    Retry
                  </Button>
                </div>
              ) : tickets.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border py-8 text-center text-xs text-muted-foreground">
                  No support tickets found.
                </p>
              ) : (
                <div className="space-y-3">
                  {tickets.map((ticket) => (
                    <div key={ticket.id} className="rounded-xl border border-border bg-white p-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-navy tabular-nums">
                          {ticket.ticketCode}
                        </span>
                        <StatusBadge status={ticket.status} />
                        <Badge variant="outline">{humanizeEnum(ticket.category)}</Badge>
                      </div>
                      <p className="mt-2 text-sm font-medium text-navy">{ticket.subject}</p>
                      <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-navy">
                        {ticket.description}
                      </p>
                      <p className="mt-2 text-[11px] text-muted-foreground tabular-nums">
                        Created {formatDateTime(ticket.createdAt)} · Updated{' '}
                        {formatDateTime(ticket.updatedAt)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      <PartnerDataRightsPanel
        leads={ownLeads.map((lead) => ({
          id: lead.id,
          leadCode: lead.leadCode,
          buyerFullName: lead.buyerFullName,
        }))}
        leadsLoading={leadsState.loading}
      />
    </div>
  );
}
