'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Upload, X } from 'lucide-react';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { apiRequest } from '@/lib/api-client';
import type { BookingDto } from '@/lib/milestone4-types';
import {
  EVIDENCE_FILE_ACCEPT,
  uploadEvidenceFile,
  validateEvidenceFile,
} from '@/lib/uploads';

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
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [note, setNote] = useState('');
  const [submitStage, setSubmitStage] = useState<'idle' | 'uploading' | 'recording'>('idle');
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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLocalError(null);

    if (evidenceFile) {
      const fileError = validateEvidenceFile(evidenceFile);
      if (fileError) {
        setLocalError(fileError);
        return;
      }
    }

    setSubmitStage(evidenceFile ? 'uploading' : 'recording');
    try {
      let evidenceStorageKey: string | undefined;
      if (evidenceFile) {
        const upload = await uploadEvidenceFile(evidenceFile);
        evidenceStorageKey = upload.storageKey;
      }
      setSubmitStage('recording');
      await apiRequest<{ ok: true; bookingId: string; bookingCode: string; status: string }>(
        `/builder/bookings/${booking.id}/confirm-payable`,
        {
          method: 'POST',
          body: {
            ...(paymentUtrReference.trim()
              ? { paymentUtrReference: paymentUtrReference.trim() }
              : {}),
            ...(invoiceReference.trim() ? { invoiceReference: invoiceReference.trim() } : {}),
            ...(evidenceStorageKey ? { evidenceStorageKey } : {}),
            ...(note.trim() ? { note: note.trim() } : {}),
          },
        },
      );
      onConfirmed(
        `Audit-only payable confirmation recorded for ${booking.bookingCode}. No payment proof, ledger entry or booking status was changed; Ops will see it on the audit trail. Use "Submit payment proof" when you need a persisted proof reviewed against the ledger.`,
      );
    } catch (err) {
      setError(err);
    } finally {
      setSubmitStage('idle');
    }
  }

  const busy = submitStage !== 'idle';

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
              Confirm builder payable (audit only)
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Records an audit log entry and partner notification for booking{' '}
              <span className="font-mono tabular-nums">{booking.bookingCode}</span>. This does not
              create a persisted payment proof, mutate ledger history or change booking status.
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
          <Alert variant="info" className="text-xs">
            Audit only: ledger entries remain append-only and are posted by DealKarta operations.
            For a persisted proof with UTR, amount and file that Ops can approve or reject, close
            this dialog and choose <span className="font-medium">Submit payment proof</span>.
          </Alert>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="payable-utr" className="text-xs">
                Payment UTR reference (optional)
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
                Invoice reference (optional)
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
              Supporting file (optional; PDF, JPG, PNG or WEBP up to 10 MB)
            </Label>
            <Input
              id="payable-evidence"
              type="file"
              accept={EVIDENCE_FILE_ACCEPT}
              onChange={(event) => setEvidenceFile(event.target.files?.[0] ?? null)}
            />
            {evidenceFile ? (
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Upload className="h-3 w-3" />
                {evidenceFile.name} will be uploaded privately before recording the audit note.
              </p>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                Files are uploaded through the private storage endpoint and referenced by a
                server-generated key.
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="payable-note" className="text-xs">
              Note (optional)
            </Label>
            <Textarea
              id="payable-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Any context for DealKarta operations."
              maxLength={2000}
              className="min-h-20 bg-white"
            />
          </div>

          {localError ? <p className="text-xs text-danger">{localError}</p> : null}
          {error ? <ApiErrorAlert error={error} /> : null}

          <div className="flex flex-col-reverse gap-2 border-t border-border pt-3 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {submitStage === 'uploading'
                ? 'Uploading evidence…'
                : submitStage === 'recording'
                  ? 'Recording audit confirmation…'
                  : 'Record audit confirmation'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
