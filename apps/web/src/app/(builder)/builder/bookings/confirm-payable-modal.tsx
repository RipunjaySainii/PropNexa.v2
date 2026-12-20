'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { apiRequest } from '@/lib/api-client';
import type { BookingDto } from '@/lib/milestone4-types';

interface ConfirmPayableModalProps {
  booking: BookingDto;
  onClose: () => void;
  onConfirmed: (message: string) => void;
}

export function ConfirmPayableModal({
  booking,
  onClose,
  onConfirmed,
}: ConfirmPayableModalProps) {
  const [paymentUtrReference, setPaymentUtrReference] = useState('');
  const [invoiceReference, setInvoiceReference] = useState('');
  const [evidenceStorageKey, setEvidenceStorageKey] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);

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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiRequest<{ ok: true; bookingId: string; bookingCode: string; status: string }>(
        `/builder/bookings/${booking.id}/confirm-payable`,
        {
          method: 'POST',
          body: {
            ...(paymentUtrReference.trim()
              ? { paymentUtrReference: paymentUtrReference.trim() }
              : {}),
            ...(invoiceReference.trim() ? { invoiceReference: invoiceReference.trim() } : {}),
            ...(evidenceStorageKey.trim()
              ? { evidenceStorageKey: evidenceStorageKey.trim() }
              : {}),
            ...(note.trim() ? { note: note.trim() } : {}),
          },
        },
      );
      onConfirmed(
        `Payable confirmation recorded for ${booking.bookingCode}. Operations will see it on the audit trail; ledger entries remain append-only and are posted by PropNexa operations.`,
      );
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
      aria-labelledby="confirm-payable-title"
    >
      <div className="flex max-h-[94vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
          <div>
            <h2 id="confirm-payable-title" className="text-lg font-semibold text-navy">
              Confirm builder payable
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Record payout statement / UTR proof for booking{' '}
              <span className="font-mono tabular-nums">{booking.bookingCode}</span>. This writes an
              audit log entry and notifies the partner; it does not mutate ledger history.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payable dialog"
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-background hover:text-navy"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="payable-utr" className="text-xs">
                Payment UTR reference
              </Label>
              <Input
                id="payable-utr"
                value={paymentUtrReference}
                onChange={(event) => setPaymentUtrReference(event.target.value)}
                placeholder="Bank UTR"
                maxLength={120}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="payable-invoice" className="text-xs">
                Invoice reference
              </Label>
              <Input
                id="payable-invoice"
                value={invoiceReference}
                onChange={(event) => setInvoiceReference(event.target.value)}
                placeholder="Invoice number"
                maxLength={120}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="payable-evidence" className="text-xs">
              Evidence storage key (optional)
            </Label>
            <Input
              id="payable-evidence"
              value={evidenceStorageKey}
              onChange={(event) => setEvidenceStorageKey(event.target.value)}
              placeholder="e.g. payouts/transfer-proof.pdf"
              maxLength={512}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="payable-note" className="text-xs">
              Note (optional)
            </Label>
            <Textarea
              id="payable-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Any context for PropNexa operations."
              maxLength={2000}
              className="min-h-20 bg-white"
            />
          </div>

          {error ? <ApiErrorAlert error={error} /> : null}

          <div className="flex flex-col-reverse gap-2 border-t border-border pt-3 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Recording confirmation…' : 'Confirm payable'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
