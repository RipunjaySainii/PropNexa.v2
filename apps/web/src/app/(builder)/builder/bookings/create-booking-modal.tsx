'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { apiRequest } from '@/lib/api-client';
import { formatBps, paiseFromRupeeInput } from '@/lib/format';
import type { BuilderLeadListItemDto } from '@/lib/lead-types';
import type { BookingDto } from '@/lib/milestone4-types';

interface CreateBookingModalProps {
  eligibleLeads: BuilderLeadListItemDto[];
  initialLeadId?: string;
  onClose: () => void;
  onCreated: (booking: BookingDto) => void;
}

export function CreateBookingModal({
  eligibleLeads,
  initialLeadId,
  onClose,
  onCreated,
}: CreateBookingModalProps) {
  const [leadId, setLeadId] = useState(
    initialLeadId && eligibleLeads.some((lead) => lead.id === initialLeadId)
      ? initialLeadId
      : (eligibleLeads[0]?.id ?? ''),
  );
  const [unitIdentifier, setUnitIdentifier] = useState('');
  const [saleValueRupees, setSaleValueRupees] = useState('');
  const [bookingAmountRupees, setBookingAmountRupees] = useState('');
  const [bookingDate, setBookingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [evidenceStorageKey, setEvidenceStorageKey] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [localError, setLocalError] = useState<string | null>(null);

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

  const selectedLead = eligibleLeads.find((lead) => lead.id === leadId) ?? null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLocalError(null);

    if (!leadId) {
      setLocalError('Select an accepted lead to convert into a booking.');
      return;
    }
    if (!unitIdentifier.trim()) {
      setLocalError('Enter the unit or tower identifier.');
      return;
    }
    const saleValuePaise = paiseFromRupeeInput(saleValueRupees);
    if (!saleValuePaise || BigInt(saleValuePaise) <= 0n) {
      setLocalError('Enter the sale value in whole rupees (digits only, no decimals).');
      return;
    }
    let bookingAmountPaise: string | undefined;
    if (bookingAmountRupees.trim()) {
      const parsed = paiseFromRupeeInput(bookingAmountRupees);
      if (!parsed) {
        setLocalError('Enter the booking amount in whole rupees (digits only), or leave it blank.');
        return;
      }
      bookingAmountPaise = parsed;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bookingDate)) {
      setLocalError('Select a valid booking date.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await apiRequest<BookingDto>('/builder/bookings', {
        method: 'POST',
        body: {
          leadId,
          unitIdentifier: unitIdentifier.trim(),
          saleValuePaise,
          bookingDate,
          ...(bookingAmountPaise ? { bookingAmountPaise } : {}),
          ...(evidenceStorageKey.trim()
            ? { evidenceStorageKey: evidenceStorageKey.trim() }
            : {}),
        },
      });
      onCreated(created);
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
      aria-labelledby="create-booking-title"
    >
      <div className="flex max-h-[94vh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
          <div>
            <h2 id="create-booking-title" className="text-lg font-semibold text-navy">
              Record booking
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Converts the lead to BOOKED and appends a provisional ESTIMATED ledger entry using
              the lead&apos;s immutable commercial snapshot.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking dialog"
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-background hover:text-navy"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6">
          {eligibleLeads.length === 0 ? (
            <Alert variant="warning">
              No leads are currently eligible for booking. Leads must be in ACCEPTED, SITE_VISIT
              or NEGOTIATION status.
            </Alert>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="booking-lead" className="text-xs">
              Accepted lead
            </Label>
            <Select
              id="booking-lead"
              value={leadId}
              onChange={(event) => setLeadId(event.target.value)}
              disabled={eligibleLeads.length === 0}
            >
              {eligibleLeads.length === 0 ? (
                <option value="">No eligible leads</option>
              ) : null}
              {eligibleLeads.map((lead) => (
                <option key={lead.id} value={lead.id}>
                  {lead.leadCode} · {lead.buyerFullName} · {lead.projectTitle} ({lead.status})
                </option>
              ))}
            </Select>
            {selectedLead ? (
              <p className="text-[11px] text-muted-foreground tabular-nums">
                Route {selectedLead.commissionRoute}
                {selectedLead.commercialTerms
                  ? ` · builder commission ${formatBps(selectedLead.commercialTerms.builderCommissionBps)} (${selectedLead.commercialTerms.builderCommissionBps} bps)`
                  : ''}
                {' · '}
                Buyer {selectedLead.buyerFullName} ({selectedLead.buyerPhoneE164})
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="booking-unit" className="text-xs">
                Unit / tower identifier
              </Label>
              <Input
                id="booking-unit"
                value={unitIdentifier}
                onChange={(event) => setUnitIdentifier(event.target.value)}
                placeholder="e.g. TOWER-A-1201"
                maxLength={120}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="booking-date" className="text-xs">
                Booking date
              </Label>
              <Input
                id="booking-date"
                type="date"
                value={bookingDate}
                onChange={(event) => setBookingDate(event.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="booking-sale-value" className="text-xs">
                Sale value (INR)
              </Label>
              <Input
                id="booking-sale-value"
                inputMode="numeric"
                value={saleValueRupees}
                onChange={(event) => setSaleValueRupees(event.target.value)}
                placeholder="e.g. 10000000 for Rs 1 Cr"
              />
              <p className="text-[11px] text-muted-foreground">
                Converted to paise server-side with BigInt string math (no floats).
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="booking-amount" className="text-xs">
                Booking amount (INR, optional)
              </Label>
              <Input
                id="booking-amount"
                inputMode="numeric"
                value={bookingAmountRupees}
                onChange={(event) => setBookingAmountRupees(event.target.value)}
                placeholder="e.g. 1000000"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="booking-evidence" className="text-xs">
              Evidence storage key (optional)
            </Label>
            <Input
              id="booking-evidence"
              value={evidenceStorageKey}
              onChange={(event) => setEvidenceStorageKey(event.target.value)}
              placeholder="e.g. bookings/booking-form.pdf"
              maxLength={512}
            />
          </div>

          {localError ? <p className="text-xs text-danger">{localError}</p> : null}
          {error ? <ApiErrorAlert error={error} /> : null}

          <div className="flex flex-col-reverse gap-2 border-t border-border pt-3 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting || eligibleLeads.length === 0}>
              {submitting ? 'Recording booking…' : 'Record booking'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
