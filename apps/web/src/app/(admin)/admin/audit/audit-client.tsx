'use client';

import { useState, type FormEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
} from 'lucide-react';
import { ApiErrorAlert } from '@/components/api-error-alert';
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
import { formatDateTime } from '@/lib/format';
import type { AuditLogListResponse } from '@/lib/milestone4-types';
import { usePortalData } from '@/lib/use-portal-data';

function stringifyJson(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function AdminAuditClient() {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [action, setAction] = useState('');
  const [entityType, setEntityType] = useState('');
  const [entityId, setEntityId] = useState('');
  const [actorUserId, setActorUserId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  const queryParams = new URLSearchParams();
  if (search) queryParams.set('search', search);
  if (action.trim()) queryParams.set('action', action.trim());
  if (entityType.trim()) queryParams.set('entityType', entityType.trim());
  if (entityId.trim()) queryParams.set('entityId', entityId.trim());
  if (actorUserId.trim()) queryParams.set('actorUserId', actorUserId.trim());
  if (dateFrom) queryParams.set('dateFrom', dateFrom);
  if (dateTo) queryParams.set('dateTo', dateTo);
  queryParams.set('page', String(page));
  queryParams.set('limit', '25');

  const { data, error, loading, reload } = usePortalData<AuditLogListResponse>(
    `/admin/audit-logs?${queryParams.toString()}`,
  );

  function handleApplyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch(searchInput.trim());
    setPage(1);
  }

  function handleClearFilters() {
    setSearchInput('');
    setSearch('');
    setAction('');
    setEntityType('');
    setEntityId('');
    setActorUserId('');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  }

  const logs = data?.data ?? [];
  const meta = data?.meta;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-navy/5 text-navy">
            <Search className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-semibold text-navy">Immutable audit trail</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Every privileged mutation and compliance action appends to audit_logs with actor,
              before/after JSON, request ID and IP address. Audit rows can never be updated or
              deleted.
            </p>
          </div>
        </div>
        <Button type="button" variant="outline" onClick={reload} className="w-full sm:w-auto">
          <RefreshCw className="h-4 w-4" />
          Refresh
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Audit events</CardTitle>
          <CardDescription>
            Newest events first. Filter by actor UUID, action, entity type or ID, date range
            (UTC calendar days) or free-text search.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            onSubmit={handleApplyFilters}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="audit-search" className="text-xs">
                Search
              </Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="audit-search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Action, entity, request ID, actor name or email"
                  className="pl-9"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="audit-action" className="text-xs">
                Action
              </Label>
              <Input
                id="audit-action"
                value={action}
                onChange={(event) => setAction(event.target.value)}
                placeholder="e.g. BOOKING_VERIFIED"
                className="font-mono text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="audit-entity-type" className="text-xs">
                Entity type
              </Label>
              <Input
                id="audit-entity-type"
                value={entityType}
                onChange={(event) => setEntityType(event.target.value)}
                placeholder="e.g. booking"
                className="font-mono text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="audit-entity-id" className="text-xs">
                Entity ID
              </Label>
              <Input
                id="audit-entity-id"
                value={entityId}
                onChange={(event) => setEntityId(event.target.value)}
                placeholder="Exact entity ID"
                className="font-mono text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="audit-actor" className="text-xs">
                Actor user ID (UUID)
              </Label>
              <Input
                id="audit-actor"
                value={actorUserId}
                onChange={(event) => setActorUserId(event.target.value)}
                placeholder="Exact actor UUID"
                className="font-mono text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="audit-date-from" className="text-xs">
                Date from
              </Label>
              <Input
                id="audit-date-from"
                type="date"
                value={dateFrom}
                onChange={(event) => setDateFrom(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="audit-date-to" className="text-xs">
                Date to
              </Label>
              <Input
                id="audit-date-to"
                type="date"
                value={dateTo}
                onChange={(event) => setDateTo(event.target.value)}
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
              Loading audit logs…
            </div>
          ) : error && !data ? (
            <div className="space-y-3">
              <ApiErrorAlert error={error} />
              <Button type="button" variant="outline" onClick={reload}>
                <RefreshCw className="h-4 w-4" />
                Retry
              </Button>
            </div>
          ) : logs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border py-10 text-center">
              <p className="text-sm font-medium text-navy">No audit events match these filters.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Try clearing filters or widening the date range.
              </p>
            </div>
          ) : (
            <>
              {error ? <ApiErrorAlert error={error} /> : null}
              <div className="space-y-3">
                {logs.map((log) => (
                  <div key={log.id} className="rounded-xl border border-border bg-white p-4">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
                            {log.action}
                          </Badge>
                          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                            {log.entityType}
                          </span>
                        </div>
                        <p className="text-sm font-medium text-navy">
                          {log.actorFullName ?? 'System / unknown actor'}
                          {log.actorRole ? (
                            <span className="ml-2 font-mono text-[11px] font-normal text-muted-foreground tabular-nums">
                              {log.actorRole}
                            </span>
                          ) : null}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {log.actorEmail ?? '—'}
                        </p>
                      </div>
                      <div className="text-left sm:text-right">
                        <p className="text-xs font-medium text-navy tabular-nums">
                          {formatDateTime(log.createdAt)}
                        </p>
                        <p className="mt-0.5 break-all font-mono text-[10px] text-muted-foreground tabular-nums">
                          Log {log.id}
                        </p>
                      </div>
                    </div>

                    <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2 border-t border-border pt-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <dt className="text-muted-foreground">Entity ID</dt>
                        <dd className="mt-0.5 break-all font-mono text-[11px] font-medium text-navy tabular-nums">
                          {log.entityId}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Actor user ID</dt>
                        <dd className="mt-0.5 break-all font-mono text-[11px] font-medium text-navy tabular-nums">
                          {log.actorUserId ?? '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Request ID</dt>
                        <dd className="mt-0.5 break-all font-mono text-[11px] font-medium text-navy tabular-nums">
                          {log.requestId ?? '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">IP address</dt>
                        <dd className="mt-0.5 break-all font-mono text-[11px] font-medium text-navy tabular-nums">
                          {log.ipAddress ?? '—'}
                        </dd>
                      </div>
                    </dl>

                    <div className="mt-3 grid grid-cols-1 gap-3 border-t border-border pt-3 lg:grid-cols-2">
                      <details className="rounded-lg border border-border bg-background/40 p-3 text-xs">
                        <summary className="cursor-pointer font-medium text-navy">
                          Before JSON
                        </summary>
                        <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] text-muted-foreground tabular-nums">
                          {stringifyJson(log.beforeJson)}
                        </pre>
                      </details>
                      <details className="rounded-lg border border-border bg-background/40 p-3 text-xs">
                        <summary className="cursor-pointer font-medium text-navy">
                          After JSON
                        </summary>
                        <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] text-muted-foreground tabular-nums">
                          {stringifyJson(log.afterJson)}
                        </pre>
                      </details>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {meta ? (
            <div className="flex flex-col gap-3 border-t border-border pt-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
              <span className="tabular-nums">
                Page {meta.page} of {Math.max(meta.totalPages, 1)} · {meta.total} event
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
        </CardContent>
      </Card>
    </div>
  );
}
