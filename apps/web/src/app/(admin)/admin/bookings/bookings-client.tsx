'use client';

import { useState, type FormEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { BOOKING_STATUSES, type BookingStatus } from '@propnexa/shared';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { BookingSnapshot } from '@/components/booking-snapshot';
import { CsvExportControls } from '@/components/csv-export-controls';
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
import {
  formatBps,
  formatDate,
  formatDateTime,
  formatInrFromPaise,
  humanizeEnum,
} from '@/lib/format';
import type { BookingDto, BookingListResponse } from '@/lib/milestone4-types';
import { usePortalData } from '@/lib/use-portal-data';
import { CancelBookingModal, VerifyBookingModal } from './booking-action-modals';
import { PaymentProofReviewModal } from './payment-proof-review-modal';

export function AdminBookingsClient({
  initialStatus,
}: {
  initialStatus?: BookingStatus;
}) {
  const [status, setStatus] = useState<BookingStatus | ''>(initialStatus ?? '');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [partnerUserId, setPartnerUserId] = useState('');
  const [builderId, setBuilderId] = useState('');
  const [page, setPage] = useState(1);
  const [verifyTarget, setVerifyTarget] = useState<BookingDto | null>(null);
  const [cancelTarget, setCancelTarget] = useState<BookingDto | null>(null);
  const [proofTarget, setProofTarget] = useState<BookingDto | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const queryParams = new URLSearchParams();
  if (status) queryParams.set('status', status);
  if (search) queryParams.set('search', search);
  if (partnerUserId.trim()) queryParams.set('partnerUserId', partnerUserId.trim());
  if (builderId.trim()) queryParams.set('builderId', builderId.trim());
  queryParams.set('page', String(page));
  queryParams.set('limit', '20');

  const { data, error, loading, reload } = usePortalData<BookingListResponse>(
    `/admin/bookings?${queryParams.toString()}`,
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
    setPartnerUserId('');
    setBuilderId('');
    setPage(1);
  }

  function handleVerified(verified: BookingDto) {
    setVerifyTarget(null);
    setSuccessMessage(
      `Booking ${verified.bookingCode} verified at ${verified.lockedPartnerTier ?? '—'} tier (${verified.lockedPlatformRetentionBps ?? 0} bps retention). Locked gross ${formatInrFromPaise(verified.lockedGrossCommissionPaise)}, partner share ${formatInrFromPaise(verified.lockedPartnerGrossSharePaise)}, platform share ${formatInrFromPaise(verified.lockedPlatformSharePaise)}.`,
    );
    reload();
  }

  function handleCancelled(cancelled: BookingDto) {
    setCancelTarget(null);
    setSuccessMessage(
      `Booking ${cancelled.bookingCode} cancelled. Reversing CANCELLATION rows appended (${cancelled.ledgerEntries?.filter((entry) => entry.entryType === 'CANCELLATION').length ?? 0}); locked history and unrelated verified bookings are unchanged.`,
    );
    reload();
  }

  function handleProofReviewed(message: string) {
    setSuccessMessage(message);
    reload();
  }

  const bookings = data?.data ?? [];
  const meta = data?.meta;

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-navy/5 text-navy">
          <ShieldCheck className="h-5 w-5" />
        </span>
        <div>
          <p className="text-sm font-semibold text-navy">Booking oversight</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Verify SUBMITTED bookings to compute and permanently lock tier math, cancel with
            mandatory reason, or review persisted builder payment proofs (approve appends one
            RECEIVED_FROM_BUILDER row; GST is never auto-posted). Every action writes immutable
            audit logs and append-only ledger rows.
          </p>
        </div>
      </div>

      {successMessage ? <Alert variant="success">{successMessage}</Alert> : null}

      <CsvExportControls
        idPrefix="admin-bookings-export"
        title="Export agency & partner booking transactions"
        description="Booking transactions created in the selected date range with booking status, locked route and tier bps, agency GSTIN, and sale/booking/commission amounts in INR and paise."
        endpoint="/admin/bookings/export.csv"
        fallbackFilenamePrefix="dealkarta-agency-booking-transactions"
        buttonLabel="Download bookings CSV"
      />

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Search &amp; filter bookings</CardTitle>
          <CardDescription>
            Filter by status, search booking/unit/buyer/project/partner, or narrow by partner user
            ID and builder ID.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            onSubmit={handleApplyFilters}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="admin-booking-search" className="text-xs">
                Search
              </Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="admin-booking-search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Booking code, unit, lead, buyer, project, builder, partner"
                  className="pl-9"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-booking-status" className="text-xs">
                Status
              </Label>
              <Select
                id="admin-booking-status"
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value as BookingStatus | '');
                  setPage(1);
                }}
              >
                <option value="">All statuses</option>
                {BOOKING_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {humanizeEnum(value)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex items-end gap-2">
              <Button type="submit" className="flex-1">
                Apply
              </Button>
              <Button type="button" variant="outline" onClick={handleClearFilters} className="flex-1">
                Clear
              </Button>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-booking-partner" className="text-xs">
                Partner user ID (UUID, optional)
              </Label>
              <Input
                id="admin-booking-partner"
                value={partnerUserId}
                onChange={(event) => setPartnerUserId(event.target.value)}
                placeholder="Exact partner UUID"
                className="font-mono text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-booking-builder" className="text-xs">
                Builder ID (UUID, optional)
              </Label>
              <Input
                id="admin-booking-builder"
                value={builderId}
                onChange={(event) => setBuilderId(event.target.value)}
                placeholder="Exact builder UUID"
                className="font-mono text-xs"
              />
            </div>
          </form>

          {loading && !data ? (
            <div className="py-8 text-center text-sm text-muted-foreground" aria-busy="true">
              Loading bookings…
            </div>
          ) : error && !data ? (
            <div className="space-y-3">
              <ApiErrorAlert error={error} />
              <Button type="button" variant="outline" onClick={reload}>
                <RefreshCw className="h-4 w-4" />
                Retry
              </Button>
            </div>
          ) : bookings.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border py-10 text-center">
              <p className="text-sm font-medium text-navy">No bookings match these filters.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Try clearing filters or searching a different booking, buyer or partner.
              </p>
            </div>
          ) : (
            <>
              {error ? <ApiErrorAlert error={error} /> : null}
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
                          {booking.projectTitle ?? 'Project'} ·{' '}
                          {booking.builderBrandName ?? 'Builder'} · Unit{' '}
                          <span className="font-medium text-navy">{booking.unitIdentifier}</span>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Partner: {booking.partnerFullName ?? '—'}
                          {booking.partnerEmail ? ` (${booking.partnerEmail})` : ''}
                        </p>
                      </div>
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
                      <div>
                        <dt className="text-muted-foreground">Booking ID</dt>
                        <dd className="mt-0.5 break-all font-mono text-[11px] font-medium text-navy tabular-nums">
                          {booking.id}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Partner user ID</dt>
                        <dd className="mt-0.5 break-all font-mono text-[11px] font-medium text-navy tabular-nums">
                          {booking.partnerUserId}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Builder ID</dt>
                        <dd className="mt-0.5 break-all font-mono text-[11px] font-medium text-navy tabular-nums">
                          {booking.builderId}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Evidence key</dt>
                        <dd className="mt-0.5 break-all font-mono text-[11px] font-medium text-navy tabular-nums">
                          {booking.evidenceStorageKey ?? '—'}
                        </dd>
                      </div>
                    </dl>

                    <BookingSnapshot booking={booking} />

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

                    <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:justify-end">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setProofTarget(booking)}
                        className="w-full sm:w-auto"
                      >
                        <FileText className="h-4 w-4" />
                        Payment proofs
                      </Button>
                      {booking.status !== 'CANCELLED' ? (
                        <>
                          {booking.status === 'SUBMITTED' ? (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => setVerifyTarget(booking)}
                              className="w-full sm:w-auto"
                            >
                              <ShieldCheck className="h-4 w-4" />
                              Verify booking
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            onClick={() => setCancelTarget(booking)}
                            className="w-full sm:w-auto"
                          >
                            Cancel booking
                          </Button>
                        </>
                      ) : null}
                    </div>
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

      {verifyTarget ? (
        <VerifyBookingModal
          booking={verifyTarget}
          onClose={() => setVerifyTarget(null)}
          onVerified={handleVerified}
        />
      ) : null}

      {cancelTarget ? (
        <CancelBookingModal
          booking={cancelTarget}
          onClose={() => setCancelTarget(null)}
          onCancelled={handleCancelled}
        />
      ) : null}

      {proofTarget ? (
        <PaymentProofReviewModal
          booking={proofTarget}
          onClose={() => setProofTarget(null)}
          onReviewed={handleProofReviewed}
        />
      ) : null}
    </div>
  );
}
