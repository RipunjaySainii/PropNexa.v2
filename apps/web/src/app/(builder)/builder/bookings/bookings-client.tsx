'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Plus,
  RefreshCw,
  Search,
  Upload,
} from 'lucide-react';
import { BOOKING_STATUSES, type BookingStatus } from '@propnexa/shared';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { BookingSnapshot } from '@/components/booking-snapshot';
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
import { Select } from '@/components/ui/select';
import {
  formatDate,
  formatDateTime,
  formatInrFromPaise,
  humanizeEnum,
} from '@/lib/format';
import type { BuilderLeadListResponse } from '@/lib/lead-types';
import type {
  BookingDto,
  BookingListResponse,
  BookingPaymentProofDto,
} from '@/lib/milestone4-types';
import { usePortalData } from '@/lib/use-portal-data';
import { BuilderProofsPanel } from './builder-proofs-panel';
import { ConfirmPayableModal } from './confirm-payable-modal';
import { CreateBookingModal } from './create-booking-modal';
import { SubmitPaymentProofModal } from './payment-proof-modal';

const BOOKABLE_LEAD_STATUSES = new Set(['ACCEPTED', 'SITE_VISIT', 'NEGOTIATION']);

export function BuilderBookingsClient() {
  const [status, setStatus] = useState<BookingStatus | ''>('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [payableBooking, setPayableBooking] = useState<BookingDto | null>(null);
  const [proofBooking, setProofBooking] = useState<BookingDto | null>(null);
  const [expandedProofsBookingId, setExpandedProofsBookingId] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const queryParams = new URLSearchParams();
  if (status) queryParams.set('status', status);
  if (search) queryParams.set('search', search);
  queryParams.set('page', String(page));
  queryParams.set('limit', '20');

  const bookingsState = usePortalData<BookingListResponse>(
    `/builder/bookings?${queryParams.toString()}`,
  );
  const leadsState = usePortalData<BuilderLeadListResponse>('/builder/leads?limit=100');

  const eligibleLeads = useMemo(
    () =>
      (leadsState.data?.data ?? []).filter((lead) =>
        BOOKABLE_LEAD_STATUSES.has(lead.status),
      ),
    [leadsState.data],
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

  function handleCreated(booking: BookingDto) {
    setCreateOpen(false);
    setSuccessMessage(
      `Booking ${booking.bookingCode} recorded for ${booking.buyerFullName ?? 'buyer'}. Lead moved to BOOKED and provisional ESTIMATED ledger entry appended${
        booking.ledgerEntries?.[0]
          ? ` (${formatInrFromPaise(booking.ledgerEntries[0].amountPaise)})`
          : ''
      }. It now awaits DealKarta operations verification.`,
    );
    bookingsState.reload();
    leadsState.reload();
  }

  function handlePayableConfirmed(message: string) {
    setPayableBooking(null);
    setSuccessMessage(message);
    bookingsState.reload();
  }

  function handleProofSubmitted(proof: BookingPaymentProofDto) {
    setProofBooking(null);
    setExpandedProofsBookingId(proof.bookingId);
    setSuccessMessage(
      `Payment proof submitted for ${proof.bookingCode ?? 'booking'} with status ${proof.status} (UTR ${proof.utrReference}, ${formatInrFromPaise(proof.amountPaise)}). The file is stored privately and now awaits Ops/Admin review; no ledger entry is appended until approval and GST is not auto-posted.`,
    );
    bookingsState.reload();
  }

  const bookings = bookingsState.data?.data ?? [];
  const meta = bookingsState.data?.meta;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald/10 text-emerald">
            <Plus className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-semibold text-navy">Bookings for your projects</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Record a booking against an ACCEPTED, SITE_VISIT or NEGOTIATION lead. Submit
              persisted payment proofs with private file upload for Ops review, or record an
              audit-only payable confirmation. Commission math uses BigInt paise and the
              lead&apos;s locked commercial snapshot.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="accent"
          onClick={() => setCreateOpen(true)}
          className="w-full sm:w-auto"
        >
          <Plus className="h-4 w-4" />
          Record booking
        </Button>
      </div>

      {successMessage ? <Alert variant="success">{successMessage}</Alert> : null}
      {leadsState.error && !leadsState.data ? <ApiErrorAlert error={leadsState.error} /> : null}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Bookings</CardTitle>
          <CardDescription>
            Scoped to your builder organisation. Provisional ESTIMATED entries are reversed and
            replaced by APPROVED entries when operations verifies a booking.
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
                placeholder="Search booking code, unit, buyer or project"
                className="pl-9"
                aria-label="Search builder bookings"
              />
            </div>
            <Select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as BookingStatus | '');
                setPage(1);
              }}
              aria-label="Filter builder bookings by status"
              className="w-full sm:w-44"
            >
              <option value="">All statuses</option>
              {BOOKING_STATUSES.map((value) => (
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

          {bookingsState.loading && !bookingsState.data ? (
            <div className="py-8 text-center text-sm text-muted-foreground" aria-busy="true">
              Loading bookings…
            </div>
          ) : bookingsState.error && !bookingsState.data ? (
            <div className="space-y-3">
              <ApiErrorAlert error={bookingsState.error} />
              <Button type="button" variant="outline" onClick={bookingsState.reload}>
                <RefreshCw className="h-4 w-4" />
                Retry
              </Button>
            </div>
          ) : bookings.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border py-10 text-center">
              <p className="text-sm font-medium text-navy">No bookings found.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {status || search
                  ? 'Try clearing the filters or searching a different booking.'
                  : 'Record a booking once a buyer confirms a unit on one of your accepted leads.'}
              </p>
            </div>
          ) : (
            <>
              {bookingsState.error ? <ApiErrorAlert error={bookingsState.error} /> : null}
              <div className="space-y-3">
                {bookings.map((booking) => (
                  <div
                    key={booking.id}
                    className="rounded-xl border border-border bg-white p-4"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-semibold text-navy tabular-nums">
                            {booking.bookingCode}
                          </span>
                          <StatusBadge status={booking.status} />
                          {booking.lockedCommissionRoute ? (
                            <Badge
                              variant={
                                booking.lockedCommissionRoute === 'DIRECT' ? 'amber' : 'emerald'
                              }
                            >
                              {booking.lockedCommissionRoute}
                            </Badge>
                          ) : null}
                        </div>
                        <p className="text-sm font-medium text-navy">
                          {booking.buyerFullName ?? 'Buyer'}
                          {booking.leadCode ? (
                            <span className="font-mono text-xs font-normal text-muted-foreground tabular-nums">
                              {' '}
                              · {booking.leadCode}
                            </span>
                          ) : null}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {booking.projectTitle ?? 'Project'} · Unit{' '}
                          <span className="font-medium text-navy">{booking.unitIdentifier}</span>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Partner: {booking.partnerFullName ?? '—'}
                          {booking.partnerEmail ? ` (${booking.partnerEmail})` : ''}
                        </p>
                      </div>
                      <div className="flex flex-col items-start gap-2 sm:items-end">
                        <div className="text-left sm:text-right">
                          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                            Sale value
                          </p>
                          <p className="text-sm font-semibold text-navy tabular-nums">
                            {formatInrFromPaise(booking.saleValuePaise)}
                          </p>
                          <p className="text-[11px] text-muted-foreground tabular-nums">
                            {booking.saleValuePaise} paise
                          </p>
                        </div>
                        <div className="flex flex-col gap-2 sm:items-end">
                          {booking.status === 'SUBMITTED' || booking.status === 'VERIFIED' ? (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => setProofBooking(booking)}
                              className="w-full sm:w-auto"
                            >
                              <Upload className="h-4 w-4" />
                              Submit payment proof
                            </Button>
                          ) : null}
                          {booking.status === 'SUBMITTED' ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setPayableBooking(booking)}
                              className="w-full sm:w-auto"
                            >
                              Confirm payable (audit only)
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setExpandedProofsBookingId((current) =>
                                current === booking.id ? null : booking.id,
                              )
                            }
                            className="w-full sm:w-auto"
                          >
                            <FileText className="h-4 w-4" />
                            {expandedProofsBookingId === booking.id
                              ? 'Hide payment proofs'
                              : 'Payment proofs'}
                          </Button>
                        </div>
                      </div>
                    </div>

                    <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2 border-t border-border pt-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <dt className="text-muted-foreground">Booking date</dt>
                        <dd className="mt-0.5 font-medium text-navy tabular-nums">
                          {formatDate(booking.bookingDate)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Booking amount</dt>
                        <dd className="mt-0.5 font-medium text-navy tabular-nums">
                          {booking.bookingAmountPaise
                            ? formatInrFromPaise(booking.bookingAmountPaise)
                            : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Submitted</dt>
                        <dd className="mt-0.5 font-medium text-navy tabular-nums">
                          {formatDateTime(booking.createdAt)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Verified</dt>
                        <dd className="mt-0.5 font-medium text-navy tabular-nums">
                          {formatDateTime(booking.verifiedAt)}
                        </dd>
                      </div>
                      <div className="sm:col-span-2 lg:col-span-4">
                        <dt className="text-muted-foreground">Booking ID</dt>
                        <dd className="mt-0.5 break-all font-mono text-[11px] font-medium text-navy tabular-nums">
                          {booking.id}
                        </dd>
                      </div>
                    </dl>

                    <BookingSnapshot booking={booking} />

                    {expandedProofsBookingId === booking.id ? (
                      <BuilderProofsPanel bookingId={booking.id} />
                    ) : null}

                    {booking.status === 'CANCELLED' ? (
                      <div className="mt-3 rounded-lg border border-danger/20 bg-danger/5 px-3 py-2 text-xs text-danger">
                        <p className="font-medium">
                          Cancelled {formatDateTime(booking.cancelledAt)}
                        </p>
                        {booking.cancellationReason ? (
                          <p className="mt-0.5">Reason: {booking.cancellationReason}</p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>

              {meta ? (
                <div className="flex flex-col gap-3 border-t border-border pt-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                  <span className="tabular-nums">
                    Page {meta.page} of {Math.max(meta.totalPages, 1)} · {meta.total} booking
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

      {createOpen ? (
        <CreateBookingModal
          eligibleLeads={eligibleLeads}
          onClose={() => setCreateOpen(false)}
          onCreated={handleCreated}
        />
      ) : null}

      {payableBooking ? (
        <ConfirmPayableModal
          booking={payableBooking}
          onClose={() => setPayableBooking(null)}
          onConfirmed={handlePayableConfirmed}
        />
      ) : null}

      {proofBooking ? (
        <SubmitPaymentProofModal
          booking={proofBooking}
          onClose={() => setProofBooking(null)}
          onSubmitted={handleProofSubmitted}
        />
      ) : null}
    </div>
  );
}
