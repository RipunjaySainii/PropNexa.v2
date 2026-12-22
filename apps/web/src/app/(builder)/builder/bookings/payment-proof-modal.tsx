'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { RefreshCw, Upload, X } from 'lucide-react';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { apiRequest } from '@/lib/api-client';
import { formatInrFromPaise } from '@/lib/format';
import type {
  BookingDto,
  BookingPaymentProofDto,
  BookingPaymentProofListResponse,
} from '@/lib/milestone4-types';
import { usePortalData } from '@/lib/use-portal-data';
import {
  EVIDENCE_FILE_ACCEPT,
  validateEvidenceFile,
} from '@/lib/uploads';

const PAYMENT_MODES = ['NEFT', 'RTGS', 'IMPS', 'UPI', 'CHEQUE', 'DD'] as const;

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function makeProofIdempotencyKey(bookingCode: string): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `proof:${bookingCode.toLowerCase()}:${random}`.slice(0, 128);
}

function paiseFromPositiveRupeeInput(input: string): string | null {
  const cleaned = input.trim().replace(/,/g, '');
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const whole = BigInt(match[1]);
  const fraction = BigInt((match[2] ?? '').padEnd(2, '0') || '0');
  const paise = whole * 100n + fraction;
  if (paise <= 0n) return null;
  if (paise > 9_223_372_036_854_775_807n) return null;
  return paise.toString();
}

interface SubmitPaymentProofModalProps {
  booking: BookingDto;
  onClose: () => void;
  onSubmitted: (proof: BookingPaymentProofDto) => void;
}

export function SubmitPaymentProofModal({
  booking,
  onClose,
  onSubmitted,
}: SubmitPaymentProofModalProps) {
  const proofsState = usePortalData<BookingPaymentProofListResponse>(
    `/builder/bookings/${booking.id}/payment-proofs`,
  );
  const [amountRupees, setAmountRupees] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayIsoDate);
  const [paymentMode, setPaymentMode] = useState<string>('NEFT');
  const [utrReference, setUtrReference] = useState('');
  const [invoiceReference, setInvoiceReference] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    makeProofIdempotencyKey(booking.bookingCode),
  );
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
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

  const proofs = proofsState.data?.data ?? [];
  const activeProof = proofs.find((proof) => proof.status !== 'REJECTED') ?? null;
  const latestRejected = proofs.find((proof) => proof.status === 'REJECTED') ?? null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLocalError(null);

    const amountPaise = paiseFromPositiveRupeeInput(amountRupees);
    if (!amountPaise) {
      setLocalError('Enter a positive rupee amount with up to two decimals.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) {
      setLocalError('Select the payment date.');
      return;
    }
    if (!paymentMode.trim()) {
      setLocalError('Select or enter the payment mode.');
      return;
    }
    if (!utrReference.trim()) {
      setLocalError('UTR reference is mandatory.');
      return;
    }
    if (!invoiceReference.trim()) {
      setLocalError('Invoice reference is mandatory.');
      return;
    }
    if (!idempotencyKey.trim()) {
      setLocalError('Idempotency key is mandatory.');
      return;
    }
    if (!evidenceFile) {
      setLocalError('Choose a PDF, JPG, PNG or WEBP payment proof file up to 10 MB.');
      return;
    }
    const fileError = validateEvidenceFile(evidenceFile);
    if (fileError) {
      setLocalError(fileError);
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('amountPaise', amountPaise);
      formData.append('paymentDate', paymentDate);
      formData.append('paymentMode', paymentMode.trim());
      formData.append('utrReference', utrReference.trim());
      formData.append('invoiceReference', invoiceReference.trim());
      formData.append('idempotencyKey', idempotencyKey.trim());
      formData.append('file', evidenceFile);
      const proof = await apiRequest<BookingPaymentProofDto>(
        `/builder/bookings/${booking.id}/payment-proofs`,
        {
          method: 'POST',
          body: formData,
        },
      );
      onSubmitted(proof);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  const parsedPaise = amountRupees.trim() ? paiseFromPositiveRupeeInput(amountRupees) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-navy/50 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="submit-proof-title"
    >
      <div className="flex max-h-[94vh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
          <div>
            <h2 id="submit-proof-title" className="text-lg font-semibold text-navy">
              Submit payment proof (persisted)
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Creates a persisted PENDING payment proof for booking{' '}
              <span className="font-mono tabular-nums">{booking.bookingCode}</span>. The file is
              stored privately and Ops/Admin must approve or reject it. Approval appends one
              RECEIVED_FROM_BUILDER ledger row; existing ledger rows are never edited.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment proof dialog"
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-background hover:text-navy"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6">
          {proofsState.loading && !proofsState.data ? (
            <div className="py-6 text-center text-sm text-muted-foreground" aria-busy="true">
              Checking existing payment proofs…
            </div>
          ) : proofsState.error && !proofsState.data ? (
            <div className="space-y-3">
              <ApiErrorAlert error={proofsState.error} />
              <Button type="button" variant="outline" onClick={proofsState.reload}>
                <RefreshCw className="h-4 w-4" />
                Retry
              </Button>
            </div>
          ) : activeProof ? (
            <div className="space-y-3">
              <Alert variant="info" className="text-xs">
                This booking already has a payment proof in status{' '}
                <span className="font-semibold">{activeProof.status}</span> (UTR{' '}
                <span className="font-mono tabular-nums">{activeProof.utrReference}</span>). Only
                one pending or approved proof is allowed per booking; a rejected proof can be
                resubmitted. View the proof history on the booking card to download the file or see
                the review outcome.
              </Alert>
              <div className="flex justify-end border-t border-border pt-3">
                <Button type="button" variant="outline" onClick={onClose}>
                  Close
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3">
              {latestRejected ? (
                <Alert variant="warning" className="text-xs">
                  <span className="font-medium">Previous proof was rejected.</span>{' '}
                  {latestRejected.rejectionReason ?? 'No reason was recorded.'} You may resubmit
                  with a new idempotency key and a fresh file.
                </Alert>
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="proof-amount" className="text-xs">
                    Amount paid (INR)
                  </Label>
                  <Input
                    id="proof-amount"
                    value={amountRupees}
                    onChange={(event) => setAmountRupees(event.target.value)}
                    placeholder="e.g. 315000.00"
                    inputMode="decimal"
                  />
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {parsedPaise
                      ? `${formatInrFromPaise(parsedPaise)} · ${parsedPaise} paise`
                      : 'Stored as BIGINT paise (string math only, no floats).'}
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="proof-date" className="text-xs">
                    Payment date
                  </Label>
                  <Input
                    id="proof-date"
                    type="date"
                    value={paymentDate}
                    onChange={(event) => setPaymentDate(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="proof-mode" className="text-xs">
                    Payment mode
                  </Label>
                  <Select
                    id="proof-mode"
                    value={paymentMode}
                    onChange={(event) => setPaymentMode(event.target.value)}
                  >
                    {PAYMENT_MODES.map((mode) => (
                      <option key={mode} value={mode}>
                        {mode}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="proof-utr" className="text-xs">
                    UTR reference (mandatory)
                  </Label>
                  <Input
                    id="proof-utr"
                    value={utrReference}
                    onChange={(event) => setUtrReference(event.target.value)}
                    placeholder="Bank UTR"
                    maxLength={120}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="proof-invoice" className="text-xs">
                    Invoice reference (mandatory)
                  </Label>
                  <Input
                    id="proof-invoice"
                    value={invoiceReference}
                    onChange={(event) => setInvoiceReference(event.target.value)}
                    placeholder="Invoice number"
                    maxLength={120}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="proof-idempotency" className="text-xs">
                    Idempotency key (mandatory)
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      id="proof-idempotency"
                      value={idempotencyKey}
                      onChange={(event) => setIdempotencyKey(event.target.value)}
                      className="font-mono text-xs"
                      maxLength={128}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setIdempotencyKey(makeProofIdempotencyKey(booking.bookingCode))}
                      aria-label="Regenerate proof idempotency key"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="proof-file" className="text-xs">
                  Payment proof file (mandatory; PDF, JPG, PNG or WEBP up to 10 MB)
                </Label>
                <Input
                  id="proof-file"
                  type="file"
                  accept={EVIDENCE_FILE_ACCEPT}
                  onChange={(event) => setEvidenceFile(event.target.files?.[0] ?? null)}
                />
                {evidenceFile ? (
                  <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <Upload className="h-3 w-3" />
                    {evidenceFile.name} ({evidenceFile.type || 'unknown type'})
                  </p>
                ) : (
                  <p className="text-[11px] text-muted-foreground">
                    Raw storage keys are not accepted; the file is validated for MIME, magic bytes
                    and size and stored privately.
                  </p>
                )}
              </div>

              <Alert variant="info" className="text-xs">
                Payment mode is normalized server-side (uppercase, spaces replaced with
                underscores). Duplicate active UTRs or idempotency keys are rejected with 409
                IDEMPOTENCY_CONFLICT.
              </Alert>

              {localError ? <p className="text-xs text-danger">{localError}</p> : null}
              {error ? <ApiErrorAlert error={error} /> : null}

              <div className="flex flex-col-reverse gap-2 border-t border-border pt-3 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? 'Uploading proof…' : 'Submit payment proof'}
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
