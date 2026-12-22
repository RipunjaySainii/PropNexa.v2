'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Download, RefreshCw, ShieldCheck, X, XCircle } from 'lucide-react';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { StatusBadge } from '@/components/status-badge';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { apiRequest, downloadApiFile } from '@/lib/api-client';
import {
  formatDate,
  formatDateTime,
  formatInrFromPaise,
} from '@/lib/format';
import type {
  BookingDto,
  BookingPaymentProofApproveResponse,
  BookingPaymentProofDto,
  BookingPaymentProofListResponse,
} from '@/lib/milestone4-types';
import { usePortalData } from '@/lib/use-portal-data';

interface PaymentProofReviewModalProps {
  booking: BookingDto;
  onClose: () => void;
  onReviewed: (message: string) => void;
}

export function PaymentProofReviewModal({
  booking,
  onClose,
  onReviewed,
}: PaymentProofReviewModalProps) {
  const proofsState = usePortalData<BookingPaymentProofListResponse>(
    `/admin/bookings/${booking.id}/payment-proofs`,
  );
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<unknown>(null);
  const [actionProofId, setActionProofId] = useState<string | null>(null);
  const [actionType, setActionType] = useState<'approve' | 'reject' | null>(null);
  const [rejectingProofId, setRejectingProofId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [actionError, setActionError] = useState<unknown>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !actionProofId) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, actionProofId]);

  async function handleDownload(proofId: string) {
    setDownloadError(null);
    setDownloadingId(proofId);
    try {
      await downloadApiFile(
        `/admin/bookings/${booking.id}/payment-proofs/${proofId}/download`,
        `payment-proof-${proofId}`,
      );
    } catch (err) {
      setDownloadError(err);
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleApprove(proof: BookingPaymentProofDto) {
    setActionError(null);
    setLocalError(null);
    setActionSuccess(null);
    setActionProofId(proof.id);
    setActionType('approve');
    try {
      const approved = await apiRequest<BookingPaymentProofApproveResponse>(
        `/admin/bookings/${booking.id}/payment-proofs/${proof.id}/approve`,
        { method: 'POST' },
      );
      const message = `Payment proof ${approved.id} approved for ${booking.bookingCode}. One RECEIVED_FROM_BUILDER ledger row was appended (${approved.linkedLedgerEntryId}, ${formatInrFromPaise(approved.ledgerEntry.amountPaise)}, UTR ${approved.ledgerEntry.paymentUtrReference ?? proof.utrReference}). GST was not auto-posted and existing ledger rows were not modified.`;
      setActionSuccess(message);
      onReviewed(message);
      proofsState.reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setActionProofId(null);
      setActionType(null);
    }
  }

  async function handleReject(event: FormEvent<HTMLFormElement>, proof: BookingPaymentProofDto) {
    event.preventDefault();
    setActionError(null);
    setLocalError(null);
    setActionSuccess(null);
    const trimmed = rejectionReason.trim();
    if (!trimmed) {
      setLocalError('A rejection reason is mandatory.');
      return;
    }
    setActionProofId(proof.id);
    setActionType('reject');
    try {
      const rejected = await apiRequest<BookingPaymentProofDto>(
        `/admin/bookings/${booking.id}/payment-proofs/${proof.id}/reject`,
        {
          method: 'POST',
          body: { reason: trimmed },
        },
      );
      const message = `Payment proof ${rejected.id} rejected for ${booking.bookingCode}. Reason: ${rejected.rejectionReason ?? trimmed}. No ledger entry was posted; the builder may resubmit a new proof.`;
      setActionSuccess(message);
      setRejectingProofId(null);
      setRejectionReason('');
      onReviewed(message);
      proofsState.reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setActionProofId(null);
      setActionType(null);
    }
  }

  const proofs = proofsState.data?.data ?? [];
  const actionBusy = actionProofId !== null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-navy/50 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="review-proofs-title"
    >
      <div className="flex max-h-[94vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
          <div>
            <h2 id="review-proofs-title" className="flex items-center gap-2 text-lg font-semibold text-navy">
              <ShieldCheck className="h-5 w-5 text-emerald" />
              Review payment proofs
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Persisted builder payment proofs for{' '}
              <span className="font-mono tabular-nums">{booking.bookingCode}</span>. Approval runs
              in a row-locked transaction, appends one RECEIVED_FROM_BUILDER ledger row carrying
              the proof UTR, invoice and evidence key, and never edits existing ledger rows or
              auto-posts GST. Rejection requires a mandatory reason.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment proofs dialog"
            disabled={actionBusy}
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-background hover:text-navy disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6">
          {actionSuccess ? <Alert variant="success">{actionSuccess}</Alert> : null}
          {actionError ? <ApiErrorAlert error={actionError} /> : null}
          {localError ? <p className="text-xs text-danger">{localError}</p> : null}
          {downloadError ? <ApiErrorAlert error={downloadError} /> : null}

          {proofsState.loading && !proofsState.data ? (
            <div className="py-8 text-center text-sm text-muted-foreground" aria-busy="true">
              Loading payment proofs…
            </div>
          ) : proofsState.error && !proofsState.data ? (
            <div className="space-y-3">
              <ApiErrorAlert error={proofsState.error} />
              <Button type="button" variant="outline" onClick={proofsState.reload}>
                <RefreshCw className="h-4 w-4" />
                Retry
              </Button>
            </div>
          ) : proofs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border py-8 text-center">
              <p className="text-sm font-medium text-navy">No payment proofs submitted yet.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                The builder has not submitted a persisted payment proof for this booking. The
                audit-only confirm-payable action does not create a proof here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {proofsState.error ? <ApiErrorAlert error={proofsState.error} /> : null}
              {proofs.map((proof) => {
                const isPending = proof.status === 'PENDING';
                const isApproving =
                  actionProofId === proof.id && actionType === 'approve';
                const isRejecting =
                  actionProofId === proof.id && actionType === 'reject';
                return (
                  <div key={proof.id} className="rounded-xl border border-border bg-white p-3 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge status={proof.status} />
                        <span className="text-sm font-semibold text-navy tabular-nums">
                          {formatInrFromPaise(proof.amountPaise)}
                        </span>
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          {proof.amountPaise} paise
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={downloadingId === proof.id}
                        onClick={() => handleDownload(proof.id)}
                      >
                        <Download className="h-3.5 w-3.5" />
                        {downloadingId === proof.id ? 'Downloading…' : 'Download proof'}
                      </Button>
                    </div>

                    <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2 border-t border-border pt-3 text-[11px] sm:grid-cols-2">
                      <div>
                        <dt className="text-muted-foreground">Payment date</dt>
                        <dd className="font-medium text-navy tabular-nums">
                          {formatDate(proof.paymentDate)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Payment mode</dt>
                        <dd className="font-medium text-navy">{proof.paymentMode}</dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">UTR reference</dt>
                        <dd className="break-all font-mono font-medium text-navy tabular-nums">
                          {proof.utrReference}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Invoice reference</dt>
                        <dd className="break-all font-mono font-medium text-navy tabular-nums">
                          {proof.invoiceReference}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Submitted</dt>
                        <dd className="font-medium text-navy tabular-nums">
                          {formatDateTime(proof.createdAt)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Reviewed</dt>
                        <dd className="font-medium text-navy tabular-nums">
                          {proof.reviewedAt
                            ? `${formatDateTime(proof.reviewedAt)} · ${proof.reviewedBy ?? '—'}`
                            : 'Pending review'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Proof ID</dt>
                        <dd className="break-all font-mono font-medium text-navy tabular-nums">
                          {proof.id}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Idempotency key</dt>
                        <dd className="break-all font-mono font-medium text-navy tabular-nums">
                          {proof.idempotencyKey}
                        </dd>
                      </div>
                      {proof.settlementLedgerEntryId ? (
                        <div className="sm:col-span-2">
                          <dt className="text-muted-foreground">Linked settlement ledger entry</dt>
                          <dd className="break-all font-mono font-medium text-navy tabular-nums">
                            {proof.settlementLedgerEntryId}
                          </dd>
                        </div>
                      ) : null}
                    </dl>

                    {proof.status === 'REJECTED' && proof.rejectionReason ? (
                      <p className="mt-2 rounded-md border border-danger/20 bg-danger/5 px-2.5 py-2 text-[11px] text-danger">
                        <span className="font-medium">Rejection reason:</span>{' '}
                        {proof.rejectionReason}
                      </p>
                    ) : null}

                    {isPending ? (
                      <div className="mt-3 space-y-3 border-t border-border pt-3">
                        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={actionBusy}
                            onClick={() => {
                              setActionError(null);
                              setLocalError(null);
                              setRejectingProofId((current) =>
                                current === proof.id ? null : proof.id,
                              );
                              setRejectionReason('');
                            }}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Reject
                          </Button>
                          <Button
                            type="button"
                            variant="accent"
                            size="sm"
                            disabled={actionBusy}
                            onClick={() => handleApprove(proof)}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {isApproving ? 'Approving & appending ledger…' : 'Approve & link ledger'}
                          </Button>
                        </div>

                        {rejectingProofId === proof.id ? (
                          <form
                            onSubmit={(event) => handleReject(event, proof)}
                            className="space-y-2 rounded-lg border border-danger/20 bg-danger/5 p-3"
                          >
                            <div className="space-y-1.5">
                              <Label htmlFor={`reject-proof-${proof.id}`} className="text-xs">
                                Rejection reason (mandatory)
                              </Label>
                              <Textarea
                                id={`reject-proof-${proof.id}`}
                                value={rejectionReason}
                                onChange={(event) => setRejectionReason(event.target.value)}
                                placeholder="Explain why the payment proof is rejected so the builder can correct it."
                                maxLength={2000}
                                className="min-h-20 bg-white"
                                disabled={actionBusy}
                              />
                            </div>
                            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={actionBusy}
                                onClick={() => {
                                  setRejectingProofId(null);
                                  setRejectionReason('');
                                  setLocalError(null);
                                }}
                              >
                                Cancel
                              </Button>
                              <Button
                                type="submit"
                                variant="destructive"
                                size="sm"
                                disabled={actionBusy}
                              >
                                {isRejecting ? 'Rejecting proof…' : 'Confirm rejection'}
                              </Button>
                            </div>
                          </form>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex justify-end border-t border-border px-4 py-3 sm:px-6">
          <Button type="button" variant="outline" onClick={onClose} disabled={actionBusy}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
