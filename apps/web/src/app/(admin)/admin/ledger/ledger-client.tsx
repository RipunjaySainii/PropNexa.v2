'use client';

import { useState, type FormEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  COMMISSION_ROUTES,
  LEDGER_BUCKETS,
  LEDGER_ENTRY_TYPES,
  type CommissionRoute,
  type LedgerBucket,
  type LedgerEntryType,
} from '@propnexa/shared';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { CsvExportControls } from '@/components/csv-export-controls';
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
  formatDateTime,
  formatInrFromPaise,
  humanizeEnum,
} from '@/lib/format';
import type {
  AdminLedgerListResponse,
  LedgerEntryDto,
} from '@/lib/milestone4-types';
import { usePortalData } from '@/lib/use-portal-data';
import { ManualEntryModal } from './manual-entry-modal';

const BUCKET_BADGE: Record<string, 'emerald' | 'amber' | 'danger' | 'outline' | 'slate'> = {
  PARTNER_RECEIVABLE: 'emerald',
  PLATFORM_FEE: 'amber',
  TAX_DEDUCTION: 'danger',
  SETTLEMENT_OUTFLOW: 'slate',
};

function entryTypeVariant(value: string) {
  if (value === 'APPROVED' || value === 'RECEIVED_FROM_BUILDER') return 'emerald' as const;
  if (value === 'ESTIMATED' || value === 'UNDER_VERIFICATION' || value === 'ADJUSTMENT') {
    return 'amber' as const;
  }
  if (value === 'PAID_TO_PARTNER' || value === 'TDS_DEDUCTION') return 'slate' as const;
  return 'outline' as const;
}

export function AdminLedgerClient() {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [entryType, setEntryType] = useState<LedgerEntryType | ''>('');
  const [bucket, setBucket] = useState<LedgerBucket | ''>('');
  const [route, setRoute] = useState<CommissionRoute | ''>('');
  const [partnerUserId, setPartnerUserId] = useState('');
  const [bookingId, setBookingId] = useState('');
  const [page, setPage] = useState(1);
  const [modalOpen, setModalOpen] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const queryParams = new URLSearchParams();
  if (search) queryParams.set('search', search);
  if (entryType) queryParams.set('entryType', entryType);
  if (bucket) queryParams.set('bucket', bucket);
  if (route) queryParams.set('route', route);
  if (partnerUserId.trim()) queryParams.set('partnerUserId', partnerUserId.trim());
  if (bookingId.trim()) queryParams.set('bookingId', bookingId.trim());
  queryParams.set('page', String(page));
  queryParams.set('limit', '25');

  const { data, error, loading, reload } = usePortalData<AdminLedgerListResponse>(
    `/admin/ledger?${queryParams.toString()}`,
  );

  function handleApplyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch(searchInput.trim());
    setPage(1);
  }

  function handleClearFilters() {
    setSearchInput('');
    setSearch('');
    setEntryType('');
    setBucket('');
    setRoute('');
    setPartnerUserId('');
    setBookingId('');
    setPage(1);
  }

  function handleCreated(entry: LedgerEntryDto) {
    setModalOpen(false);
    setSuccessMessage(
      `Ledger entry #${entry.entrySeq} appended (${entry.entryType} · ${humanizeEnum(entry.bucket)} · ${formatInrFromPaise(entry.amountPaise)}).`,
    );
    reload();
  }

  const entries = data?.data ?? [];
  const meta = data?.meta;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-navy/5 text-navy">
            <Search className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-semibold text-navy">Immutable ledger across all partners</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Rows are never updated or deleted. Summary balances derive strictly from
              append-only commission_ledger_entries; manual entries record payouts, tax and
              adjustments.
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="button" variant="outline" onClick={reload} className="w-full sm:w-auto">
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
          <Button
            type="button"
            variant="accent"
            onClick={() => setModalOpen(true)}
            className="w-full sm:w-auto"
          >
            <Plus className="h-4 w-4" />
            Manual entry
          </Button>
        </div>
      </div>

      {successMessage ? <Alert variant="success">{successMessage}</Alert> : null}

      <CsvExportControls
        idPrefix="admin-ledger-export"
        title="Export ledger & GST summary"
        description="Grouped by partner and agency for entries created in the selected date range, with amounts in INR and paise for received-from-builder, TDS, GST component, paid-to-partner and net ledger movement."
        endpoint="/admin/ledger/export.csv"
        pdfEndpoint="/admin/ledger/export.pdf"
        fallbackFilenamePrefix="dealkarta-ledger-gst-summary"
        buttonLabel="Download ledger CSV"
        pdfButtonLabel="Download ledger PDF"
      />

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Ledger entries</CardTitle>
          <CardDescription>
            Filter by entry type, bucket, commission route, partner UUID, booking UUID or free-text
            search across booking code, lead, buyer, partner, reason, UTR, invoice and idempotency
            key.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            onSubmit={handleApplyFilters}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="admin-ledger-search" className="text-xs">
                Search
              </Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="admin-ledger-search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Booking, lead, buyer, partner, reason, UTR, invoice, key"
                  className="pl-9"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-ledger-type" className="text-xs">
                Entry type
              </Label>
              <Select
                id="admin-ledger-type"
                value={entryType}
                onChange={(event) => {
                  setEntryType(event.target.value as LedgerEntryType | '');
                  setPage(1);
                }}
              >
                <option value="">All entry types</option>
                {LEDGER_ENTRY_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {humanizeEnum(value)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-ledger-bucket" className="text-xs">
                Bucket
              </Label>
              <Select
                id="admin-ledger-bucket"
                value={bucket}
                onChange={(event) => {
                  setBucket(event.target.value as LedgerBucket | '');
                  setPage(1);
                }}
              >
                <option value="">All buckets</option>
                {LEDGER_BUCKETS.map((value) => (
                  <option key={value} value={value}>
                    {humanizeEnum(value)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-ledger-route" className="text-xs">
                Commission route
              </Label>
              <Select
                id="admin-ledger-route"
                value={route}
                onChange={(event) => {
                  setRoute(event.target.value as CommissionRoute | '');
                  setPage(1);
                }}
              >
                <option value="">All routes</option>
                {COMMISSION_ROUTES.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-ledger-partner" className="text-xs">
                Partner user ID (UUID)
              </Label>
              <Input
                id="admin-ledger-partner"
                value={partnerUserId}
                onChange={(event) => setPartnerUserId(event.target.value)}
                placeholder="Exact partner UUID"
                className="font-mono text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-ledger-booking" className="text-xs">
                Booking ID (UUID)
              </Label>
              <Input
                id="admin-ledger-booking"
                value={bookingId}
                onChange={(event) => setBookingId(event.target.value)}
                placeholder="Exact booking UUID"
                className="font-mono text-xs"
              />
            </div>
            <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
              <Button type="submit">Apply filters</Button>
              <Button type="button" variant="outline" onClick={handleClearFilters}>
                Clear
              </Button>
            </div>
          </form>

          {loading && !data ? (
            <div className="py-8 text-center text-sm text-muted-foreground" aria-busy="true">
              Loading ledger entries…
            </div>
          ) : error && !data ? (
            <div className="space-y-3">
              <ApiErrorAlert error={error} />
              <Button type="button" variant="outline" onClick={reload}>
                <RefreshCw className="h-4 w-4" />
                Retry
              </Button>
            </div>
          ) : entries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border py-10 text-center">
              <p className="text-sm font-medium text-navy">No ledger entries match these filters.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Try clearing filters or searching a different reference.
              </p>
            </div>
          ) : (
            <>
              {error ? <ApiErrorAlert error={error} /> : null}
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full min-w-[1180px] border-collapse text-left text-xs">
                  <thead className="bg-background/70 text-[11px] uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Seq</th>
                      <th className="px-3 py-2.5 font-medium">Booking / partner</th>
                      <th className="px-3 py-2.5 font-medium">Entry type</th>
                      <th className="px-3 py-2.5 font-medium">Bucket</th>
                      <th className="px-3 py-2.5 text-right font-medium">Amount</th>
                      <th className="px-3 py-2.5 font-medium">Reason &amp; references</th>
                      <th className="px-3 py-2.5 font-medium">Recorded</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-white">
                    {entries.map((entry) => {
                      const negative = entry.amountPaise.startsWith('-');
                      return (
                        <tr key={entry.id} className="align-top">
                          <td className="px-3 py-3 font-mono text-navy tabular-nums">
                            #{entry.entrySeq}
                          </td>
                          <td className="px-3 py-3">
                            <p className="font-mono font-semibold text-navy tabular-nums">
                              {entry.bookingCode ?? '—'}
                            </p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {entry.partnerFullName ?? 'Partner'}
                              {entry.partnerEmail ? ` · ${entry.partnerEmail}` : ''}
                            </p>
                            <p className="mt-0.5 break-all font-mono text-[10px] text-muted-foreground tabular-nums">
                              Booking {entry.bookingId}
                            </p>
                            <p className="mt-0.5 break-all font-mono text-[10px] text-muted-foreground tabular-nums">
                              Partner {entry.partnerUserId}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <Badge
                              variant={entryTypeVariant(entry.entryType)}
                              className="font-mono text-[10px] tabular-nums"
                            >
                              {entry.entryType}
                            </Badge>
                            <p className="mt-1 text-[10px] text-muted-foreground">
                              {entry.commissionRoute}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <Badge variant={BUCKET_BADGE[entry.bucket] ?? 'outline'}>
                              {humanizeEnum(entry.bucket)}
                            </Badge>
                          </td>
                          <td
                            className={
                              negative
                                ? 'whitespace-nowrap px-3 py-3 text-right font-mono font-semibold text-danger tabular-nums'
                                : 'whitespace-nowrap px-3 py-3 text-right font-mono font-semibold text-emerald tabular-nums'
                            }
                          >
                            {formatInrFromPaise(entry.amountPaise)}
                            <div className="text-[10px] font-normal text-muted-foreground">
                              {entry.amountPaise} paise
                            </div>
                          </td>
                          <td className="max-w-xs px-3 py-3">
                            <p className="text-navy">{entry.reason}</p>
                            {entry.invoiceReference ? (
                              <p className="mt-1 text-[11px] text-muted-foreground">
                                Invoice:{' '}
                                <span className="font-mono text-navy tabular-nums">
                                  {entry.invoiceReference}
                                </span>
                              </p>
                            ) : null}
                            {entry.paymentUtrReference ? (
                              <p className="mt-0.5 text-[11px] text-muted-foreground">
                                UTR:{' '}
                                <span className="font-mono text-navy tabular-nums">
                                  {entry.paymentUtrReference}
                                </span>
                              </p>
                            ) : null}
                            {entry.paymentEvidenceStorageKey ? (
                              <p className="mt-0.5 break-all text-[11px] text-muted-foreground">
                                Private evidence key:{' '}
                                <span className="font-mono text-navy tabular-nums">
                                  {entry.paymentEvidenceStorageKey}
                                </span>
                              </p>
                            ) : null}
                            {entry.reversesEntryId ? (
                              <p className="mt-0.5 text-[11px] text-muted-foreground">
                                Reverses:{' '}
                                <span className="break-all font-mono text-navy tabular-nums">
                                  {entry.reversesEntryId}
                                </span>
                              </p>
                            ) : null}
                            <p className="mt-1 break-all font-mono text-[10px] text-muted-foreground tabular-nums">
                              Key: {entry.idempotencyKey}
                            </p>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-muted-foreground tabular-nums">
                            {formatDateTime(entry.createdAt)}
                            <div className="mt-0.5 break-all font-mono text-[10px]">
                              Entry {entry.id}
                            </div>
                            <div className="mt-0.5 break-all font-mono text-[10px]">
                              By {entry.createdByUserId}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {meta ? (
            <div className="flex flex-col gap-3 border-t border-border pt-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
              <span className="tabular-nums">
                Page {meta.page} of {Math.max(meta.totalPages, 1)} · {meta.total} entr
                {meta.total === 1 ? 'y' : 'ies'}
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
        </CardContent>
      </Card>

      {modalOpen ? (
        <ManualEntryModal onClose={() => setModalOpen(false)} onCreated={handleCreated} />
      ) : null}
    </div>
  );
}
