'use client';

import { useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { downloadApiFile } from '@/lib/api-client';
import {
  formatDate,
  formatDateTime,
  formatInrFromPaise,
} from '@/lib/format';
import type { BookingPaymentProofListResponse } from '@/lib/milestone4-types';
import { usePortalData } from '@/lib/use-portal-data';

export function BuilderProofsPanel({ bookingId }: { bookingId: string }) {
  const proofsState = usePortalData<BookingPaymentProofListResponse>(
    `/builder/bookings/${bookingId}/payment-proofs`,
  );
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<unknown>(null);

  async function handleDownload(proofId: string) {
    setDownloadError(null);
    setDownloadingId(proofId);
    try {
      await downloadApiFile(
        `/builder/bookings/${bookingId}/payment-proofs/${proofId}/download`,
        `payment-proof-${proofId}`,
      );
    } catch (err) {
      setDownloadError(err);
    } finally {
      setDownloadingId(null);
    }
  }

  const proofs = proofsState.data?.data ?? [];

  return (
    <div className="mt-3 rounded-xl border border-border bg-background/40 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-navy">Persisted payment proofs</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
            Private evidence downloads require an authenticated builder session for this
            organisation. Approved proofs link to one appended RECEIVED_FROM_BUILDER ledger row;
            GST is not auto-posted.
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={proofsState.reload}
          aria-label="Refresh payment proofs"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      <div className="mt-3 space-y-2">
        {downloadError ? <ApiErrorAlert error={downloadError} /> : null}

        {proofsState.loading && !proofsState.data ? (
          <div className="py-4 text-center text-xs text-muted-foreground" aria-busy="true">
            Loading payment proofs…
          </div>
        ) : proofsState.error && !proofsState.data ? (
          <div className="space-y-2">
            <ApiErrorAlert error={proofsState.error} />
            <Button type="button" variant="outline" size="sm" onClick={proofsState.reload}>
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
          </div>
        ) : proofs.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border py-4 text-center">
            <p className="text-xs font-medium text-navy">No payment proofs submitted yet.</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Submit a payment proof with amount, UTR, invoice and file for Ops review.
            </p>
          </div>
        ) : (
          <>
            {proofsState.error ? <ApiErrorAlert error={proofsState.error} /> : null}
            {proofs.map((proof) => (
              <div key={proof.id} className="rounded-lg border border-border bg-white p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={proof.status} />
                    <span className="font-semibold text-navy tabular-nums">
                      {formatInrFromPaise(proof.amountPaise)}
                    </span>
                    <span className="text-muted-foreground tabular-nums">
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
                    {downloadingId === proof.id ? 'Downloading…' : 'Download file'}
                  </Button>
                </div>

                <dl className="mt-2.5 grid grid-cols-1 gap-x-4 gap-y-1.5 border-t border-border pt-2.5 text-[11px] sm:grid-cols-2">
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
                      {proof.reviewedAt ? formatDateTime(proof.reviewedAt) : 'Pending review'}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-muted-foreground">Proof ID</dt>
                    <dd className="break-all font-mono font-medium text-navy tabular-nums">
                      {proof.id}
                    </dd>
                  </div>
                  {proof.settlementLedgerEntryId ? (
                    <div className="sm:col-span-2">
                      <dt className="text-muted-foreground">Settlement ledger entry</dt>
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
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
