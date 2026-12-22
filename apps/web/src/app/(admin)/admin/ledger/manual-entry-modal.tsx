'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { RefreshCw, Upload, X } from 'lucide-react';
import {
  MANUAL_LEDGER_ENTRY_TYPES,
  type ManualLedgerEntryType,
} from '@propnexa/shared';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { apiRequest } from '@/lib/api-client';
import {
  formatInrFromPaise,
  humanizeEnum,
  signedPaiseFromRupeeInput,
} from '@/lib/format';
import type { LedgerEntryDto } from '@/lib/milestone4-types';
import {
  EVIDENCE_FILE_ACCEPT,
  uploadEvidenceFile,
  validateEvidenceFile,
} from '@/lib/uploads';

const ENTRY_TYPE_HINTS: Record<ManualLedgerEntryType, string> = {
  RECEIVED_FROM_BUILDER: 'Positive amount in PARTNER_RECEIVABLE (builder remitted commission).',
  TDS_DEDUCTION: 'Negative amount in TAX_DEDUCTION (reduces partner open balance).',
  GST_COMPONENT: 'Positive amount in PLATFORM_FEE (excluded from partner net balance).',
  PAID_TO_PARTNER:
    'Negative amount in SETTLEMENT_OUTFLOW. Payment UTR reference, invoice reference and uploaded bank-transfer evidence are mandatory.',
  ADJUSTMENT: 'Signed non-zero amount in PARTNER_RECEIVABLE.',
};

function makeIdempotencyKey(entryType: string): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `manual:${entryType.toLowerCase()}:${random}`;
}

interface ManualEntryModalProps {
  onClose: () => void;
  onCreated: (entry: LedgerEntryDto) => void;
}

export function ManualEntryModal({ onClose, onCreated }: ManualEntryModalProps) {
  const [bookingId, setBookingId] = useState('');
  const [entryType, setEntryType] = useState<ManualLedgerEntryType>('PAID_TO_PARTNER');
  const [amountRupees, setAmountRupees] = useState('');
  const [reason, setReason] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    makeIdempotencyKey('PAID_TO_PARTNER'),
  );
  const [invoiceReference, setInvoiceReference] = useState('');
  const [paymentUtrReference, setPaymentUtrReference] = useState('');
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [submitStage, setSubmitStage] = useState<'idle' | 'uploading' | 'appending'>('idle');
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

  const parsedPaise = amountRupees.trim() ? signedPaiseFromRupeeInput(amountRupees) : null;

  function handleEntryTypeChange(next: ManualLedgerEntryType) {
    const previousAutoKey = idempotencyKey.startsWith(`manual:${entryType.toLowerCase()}:`);
    setEntryType(next);
    if (previousAutoKey) {
      setIdempotencyKey(makeIdempotencyKey(next));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLocalError(null);

    const trimmedBookingId = bookingId.trim();
    if (!trimmedBookingId) {
      setLocalError('Enter the booking UUID this ledger entry belongs to.');
      return;
    }
    const amountPaise = signedPaiseFromRupeeInput(amountRupees);
    if (!amountPaise) {
      setLocalError(
        'Enter a rupee amount as an integer or up to two decimals, optionally prefixed with "-".',
      );
      return;
    }
    const amount = BigInt(amountPaise);
    if (amount === 0n) {
      setLocalError('Amount must be non-zero.');
      return;
    }
    if ((entryType === 'PAID_TO_PARTNER' || entryType === 'TDS_DEDUCTION') && amount > 0n) {
      setLocalError(`${humanizeEnum(entryType)} entries must be negative (prefix with "-").`);
      return;
    }
    if ((entryType === 'RECEIVED_FROM_BUILDER' || entryType === 'GST_COMPONENT') && amount < 0n) {
      setLocalError(`${humanizeEnum(entryType)} entries must be positive.`);
      return;
    }
    if (entryType === 'PAID_TO_PARTNER') {
      if (!paymentUtrReference.trim()) {
        setLocalError('Payment UTR reference is mandatory for PAID_TO_PARTNER entries.');
        return;
      }
      if (!invoiceReference.trim()) {
        setLocalError('Invoice reference is mandatory for PAID_TO_PARTNER entries.');
        return;
      }
      if (!evidenceFile) {
        setLocalError(
          'Upload bank-transfer evidence (PDF, JPG, PNG or WEBP up to 10 MB) for PAID_TO_PARTNER entries.',
        );
        return;
      }
    }
    if (evidenceFile) {
      const fileError = validateEvidenceFile(evidenceFile);
      if (fileError) {
        setLocalError(fileError);
        return;
      }
    }
    if (!reason.trim()) {
      setLocalError('Reason is mandatory.');
      return;
    }
    if (!idempotencyKey.trim()) {
      setLocalError('Idempotency key is mandatory.');
      return;
    }

    setSubmitStage(evidenceFile ? 'uploading' : 'appending');
    try {
      let uploadedStorageKey: string | undefined;
      if (evidenceFile) {
        const upload = await uploadEvidenceFile(evidenceFile);
        uploadedStorageKey = upload.storageKey;
        setSubmitStage('appending');
      }
      const created = await apiRequest<LedgerEntryDto>('/admin/ledger/entries', {
        method: 'POST',
        body: {
          bookingId: trimmedBookingId,
          entryType,
          amountPaise,
          reason: reason.trim(),
          idempotencyKey: idempotencyKey.trim(),
          ...(invoiceReference.trim() ? { invoiceReference: invoiceReference.trim() } : {}),
          ...(paymentUtrReference.trim()
            ? { paymentUtrReference: paymentUtrReference.trim() }
            : {}),
          ...(uploadedStorageKey ? { paymentEvidenceStorageKey: uploadedStorageKey } : {}),
        },
      });
      onCreated(created);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitStage('idle');
    }
  }

  const submitting = submitStage !== 'idle';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-navy/50 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manual-ledger-title"
    >
      <div className="flex max-h-[94vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
          <div>
            <h2 id="manual-ledger-title" className="text-lg font-semibold text-navy">
              Append manual ledger entry
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Ledger rows are persisted and append-only. A duplicate idempotency key is rejected
              with 409 IDEMPOTENCY_CONFLICT rather than updating the original row. Evidence files
              are uploaded privately before the entry is appended.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close manual ledger entry dialog"
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-background hover:text-navy"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="manual-booking-id" className="text-xs">
                Booking UUID
              </Label>
              <Input
                id="manual-booking-id"
                value={bookingId}
                onChange={(event) => setBookingId(event.target.value)}
                placeholder="Paste booking UUID from the bookings page"
                className="font-mono text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="manual-entry-type" className="text-xs">
                Entry type
              </Label>
              <Select
                id="manual-entry-type"
                value={entryType}
                onChange={(event) =>
                  handleEntryTypeChange(event.target.value as ManualLedgerEntryType)
                }
              >
                {MANUAL_LEDGER_ENTRY_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {humanizeEnum(value)} ({value})
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <Alert variant="info" className="text-xs">
            {ENTRY_TYPE_HINTS[entryType]}
          </Alert>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="manual-amount" className="text-xs">
                Amount (INR, signed)
              </Label>
              <Input
                id="manual-amount"
                value={amountRupees}
                onChange={(event) => setAmountRupees(event.target.value)}
                placeholder={
                  entryType === 'PAID_TO_PARTNER' || entryType === 'TDS_DEDUCTION'
                    ? 'e.g. -299250.00'
                    : 'e.g. 315000.00'
                }
                inputMode="decimal"
              />
              <p className="text-[11px] text-muted-foreground tabular-nums">
                {parsedPaise
                  ? `Stored as ${parsedPaise} paise (${formatInrFromPaise(parsedPaise)})`
                  : 'Parsed to BIGINT paise using string math only (no floats).'}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="manual-idempotency" className="text-xs">
                Idempotency key
              </Label>
              <div className="flex gap-2">
                <Input
                  id="manual-idempotency"
                  value={idempotencyKey}
                  onChange={(event) => setIdempotencyKey(event.target.value)}
                  className="font-mono text-xs"
                  maxLength={128}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIdempotencyKey(makeIdempotencyKey(entryType))}
                  aria-label="Regenerate idempotency key"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="manual-reason" className="text-xs">
              Reason (mandatory)
            </Label>
            <Textarea
              id="manual-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Document the payout, deduction or adjustment context."
              maxLength={2000}
              className="min-h-20 bg-white"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="manual-utr" className="text-xs">
                Payment UTR reference{entryType === 'PAID_TO_PARTNER' ? ' (mandatory)' : ''}
              </Label>
              <Input
                id="manual-utr"
                value={paymentUtrReference}
                onChange={(event) => setPaymentUtrReference(event.target.value)}
                placeholder="Bank UTR"
                maxLength={120}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="manual-invoice" className="text-xs">
                Invoice reference{entryType === 'PAID_TO_PARTNER' ? ' (mandatory)' : ''}
              </Label>
              <Input
                id="manual-invoice"
                value={invoiceReference}
                onChange={(event) => setInvoiceReference(event.target.value)}
                placeholder="Invoice number"
                maxLength={120}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="manual-evidence" className="text-xs">
              Bank-transfer evidence file
              {entryType === 'PAID_TO_PARTNER' ? ' (mandatory)' : ' (optional)'} — PDF, JPG, PNG
              or WEBP up to 10 MB
            </Label>
            <Input
              id="manual-evidence"
              type="file"
              accept={EVIDENCE_FILE_ACCEPT}
              onChange={(event) => setEvidenceFile(event.target.files?.[0] ?? null)}
            />
            {evidenceFile ? (
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Upload className="h-3 w-3" />
                {evidenceFile.name} ({evidenceFile.type || 'unknown type'}) will be uploaded
                privately before the entry is appended.
              </p>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                Files upload through the private storage endpoint and are stored on the ledger row
                as a server-generated storage key; raw storage-key text is not accepted here.
              </p>
            )}
          </div>

          {localError ? <p className="text-xs text-danger">{localError}</p> : null}
          {error ? <ApiErrorAlert error={error} /> : null}

          <div className="flex flex-col-reverse gap-2 border-t border-border pt-3 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitStage === 'uploading'
                ? 'Uploading evidence…'
                : submitStage === 'appending'
                  ? 'Appending entry…'
                  : 'Append ledger entry'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
