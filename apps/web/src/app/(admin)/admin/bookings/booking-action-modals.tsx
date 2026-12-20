'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Lock, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { apiRequest } from '@/lib/api-client';
import {
  formatBps,
  formatDate,
  formatInrFromPaise,
} from '@/lib/format';
import type { BookingDto } from '@/lib/milestone4-types';

function useDialogLifecycle(onClose: () => void) {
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
}

interface BookingModalProps {
  booking: BookingDto;
  onClose: () => void;
}

export function VerifyBookingModal({
  booking,
  onClose,
  onVerified,
}: BookingModalProps & { onVerified: (booking: BookingDto) => void }) {
  useDialogLifecycle(onClose);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function handleVerify() {
    setError(null);
    setSubmitting(true);
    try {
      const verified = await apiRequest<BookingDto>(`/admin/bookings/${booking.id}/verify`, {
        method: 'POST',
      });
      onVerified(verified);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-navy/50 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verify-booking-title"
    >
      <div className="flex max-h-[94vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
          <div>
            <h2 id="verify-booking-title" className="text-lg font-semibold text-navy">
              Verify booking &amp; lock tier
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Runs in one row-locked transaction: counts strictly prior VERIFIED bookings in the
              trailing 90 days, locks the tier and commission snapshot permanently, appends
              REVERSAL + APPROVED ledger rows and writes an audit log.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close verify booking dialog"
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-background hover:text-navy"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6">
          <div className="rounded-xl border border-border bg-background/40 p-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold text-navy tabular-nums">
                {booking.bookingCode}
              </span>
              <span className="text-muted-foreground">· Unit {booking.unitIdentifier}</span>
            </div>
            <p className="mt-1 font-medium text-navy">
              {booking.buyerFullName ?? 'Buyer'}
              {booking.leadCode ? (
                <span className="font-mono font-normal text-muted-foreground tabular-nums">
                  {' '}
                  · {booking.leadCode}
                </span>
              ) : null}
            </p>
            <p className="mt-0.5 text-muted-foreground">
              {booking.projectTitle ?? 'Project'} · {booking.builderBrandName ?? 'Builder'}
            </p>
            <p className="mt-0.5 text-muted-foreground">
              Partner: {booking.partnerFullName ?? '—'}
              {booking.partnerEmail ? ` (${booking.partnerEmail})` : ''}
            </p>
            <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-border pt-2.5">
              <div>
                <dt className="text-muted-foreground">Sale value</dt>
                <dd className="mt-0.5 font-medium text-navy tabular-nums">
                  {formatInrFromPaise(booking.saleValuePaise)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Booking date</dt>
                <dd className="mt-0.5 font-medium text-navy tabular-nums">
                  {formatDate(booking.bookingDate)}
                </dd>
              </div>
            </dl>
          </div>

          <Alert variant="info" className="text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Lock className="h-3.5 w-3.5" />
              Locked values cannot be changed later
            </span>
            <p className="mt-1 leading-relaxed">
              Tier discounts and DIRECT 0 bps retention are applied from the immutable lead
              commercial snapshot. The provisional ESTIMATED entry is reversed before APPROVED
              partner/platform rows are appended, so the ledger net equals the approved partner
              share.
            </p>
          </Alert>

          {error ? <ApiErrorAlert error={error} /> : null}

          <div className="flex flex-col-reverse gap-2 border-t border-border pt-3 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="button" onClick={handleVerify} disabled={submitting}>
              <ShieldCheck className="h-4 w-4" />
              {submitting ? 'Verifying booking…' : 'Verify & lock tier'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function CancelBookingModal({
  booking,
  onClose,
  onCancelled,
}: BookingModalProps & { onCancelled: (booking: BookingDto) => void }) {
  useDialogLifecycle(onClose);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLocalError(null);
    const trimmed = reason.trim();
    if (!trimmed) {
      setLocalError('A cancellation reason is mandatory.');
      return;
    }
    setSubmitting(true);
    try {
      const cancelled = await apiRequest<BookingDto>(
        `/admin/bookings/${booking.id}/cancel`,
        {
          method: 'POST',
          body: { reason: trimmed },
        },
      );
      onCancelled(cancelled);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-navy/50 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-booking-title"
    >
      <div className="flex max-h-[94vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
          <div>
            <h2 id="cancel-booking-title" className="text-lg font-semibold text-navy">
              Cancel booking
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Appends negative CANCELLATION reversing rows referencing the reversed entries and
              zeroes this booking&apos;s net receivable. It never deletes ledger rows and never
              claws back unrelated verified bookings.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cancel booking dialog"
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-background hover:text-navy"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6">
          <div className="rounded-xl border border-border bg-background/40 p-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold text-navy tabular-nums">
                {booking.bookingCode}
              </span>
              <span className="text-muted-foreground">· {booking.status}</span>
            </div>
            <p className="mt-1 font-medium text-navy">
              {booking.buyerFullName ?? 'Buyer'} · {booking.projectTitle ?? 'Project'}
            </p>
            <p className="mt-0.5 text-muted-foreground tabular-nums">
              Sale value {formatInrFromPaise(booking.saleValuePaise)}
            </p>
            {booking.lockedPartnerTier ? (
              <p className="mt-1 text-muted-foreground tabular-nums">
                Locked snapshot stays on record: {booking.lockedPartnerTier} ·{' '}
                {booking.lockedPlatformRetentionBps !== null
                  ? `${formatBps(booking.lockedPlatformRetentionBps)} retention`
                  : '—'}
                {booking.lockedPartnerGrossSharePaise
                  ? ` · partner ${formatInrFromPaise(booking.lockedPartnerGrossSharePaise)}`
                  : ''}
              </p>
            ) : null}
          </div>

          <Alert variant="warning" className="text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <ShieldAlert className="h-3.5 w-3.5" />
              Reversal is append-only
            </span>
            <p className="mt-1 leading-relaxed">
              Commission-bearing entries are reversed with negative rows. Cash/tax rows already
              recorded remain untouched. The booking status becomes CANCELLED and the lead is
              marked CANCELLED.
            </p>
          </Alert>

          <div className="space-y-1.5">
            <Label htmlFor="cancel-booking-reason" className="text-xs">
              Cancellation reason (mandatory)
            </Label>
            <Textarea
              id="cancel-booking-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Document why this booking is being cancelled."
              maxLength={2000}
              className="min-h-24 bg-white"
            />
          </div>

          {localError ? <p className="text-xs text-danger">{localError}</p> : null}
          {error ? <ApiErrorAlert error={error} /> : null}

          <div className="flex flex-col-reverse gap-2 border-t border-border pt-3 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose}>
              Keep booking
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={submitting}
            >
              {submitting ? 'Cancelling booking…' : 'Cancel booking'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
