'use client';

import { useState, type FormEvent } from 'react';
import { FileText, Lock, Plus, RefreshCw } from 'lucide-react';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { StatusBadge } from '@/components/status-badge';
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
import { Textarea } from '@/components/ui/textarea';
import { apiRequest } from '@/lib/api-client';
import {
  formatBps,
  formatDate,
  formatDateTime,
  humanizeEnum,
} from '@/lib/format';
import { usePortalData } from '@/lib/use-portal-data';

interface MandateDto {
  id: string;
  projectId: string;
  route: 'DIRECT' | 'PLATFORM';
  versionNumber: number;
  isActive: boolean;
  builderCommissionBps: number;
  basePlatformRetentionBps: number;
  tierDiscountsAllowed: boolean;
  qualifyingEvent: string;
  paymentTimelineDays: number;
  deductionsNote: string | null;
  leadProtectionDays: number;
  builderSlaHours: number;
  mandateDocId?: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  createdAt: string;
}

interface MandateProject {
  id: string;
  slug: string;
  title: string;
  approvalStatus: string;
  builderBrandName: string;
  city: string;
  state: string;
  mandates: MandateDto[];
}

interface MandateListResponse {
  data: MandateProject[];
}

function parseIntegerStrict(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  const parsed = Number.parseInt(value.trim(), 10);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function AdminMandatesClient() {
  const { data, error, loading, reload } =
    usePortalData<MandateListResponse>('/admin/mandates');

  const [filter, setFilter] = useState('');
  const [projectId, setProjectId] = useState('');
  const [route, setRoute] = useState<'DIRECT' | 'PLATFORM'>('PLATFORM');
  const [builderCommissionBps, setBuilderCommissionBps] = useState('350');
  const [basePlatformRetentionBps, setBasePlatformRetentionBps] = useState('1000');
  const [tierDiscountsAllowed, setTierDiscountsAllowed] = useState(true);
  const [qualifyingEvent, setQualifyingEvent] = useState('BOOKING_VERIFIED');
  const [paymentTimelineDays, setPaymentTimelineDays] = useState('30');
  const [leadProtectionDays, setLeadProtectionDays] = useState('60');
  const [builderSlaHours, setBuilderSlaHours] = useState('48');
  const [deductionsNote, setDeductionsNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const projects = data?.data ?? [];
  const filteredProjects = filter.trim()
    ? projects.filter((project) => {
        const needle = filter.trim().toLowerCase();
        return (
          project.title.toLowerCase().includes(needle) ||
          project.builderBrandName.toLowerCase().includes(needle) ||
          project.city.toLowerCase().includes(needle)
        );
      })
    : projects;

  function changeRoute(nextRoute: 'DIRECT' | 'PLATFORM') {
    setRoute(nextRoute);
    if (nextRoute === 'DIRECT') {
      setBasePlatformRetentionBps('0');
      setTierDiscountsAllowed(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaveError(null);
    setSaveSuccess(null);
    setLocalError(null);

    if (!projectId) {
      setLocalError('Select a project for the mandate.');
      return;
    }
    const commission = parseIntegerStrict(builderCommissionBps);
    if (commission === null || commission < 1 || commission > 2500) {
      setLocalError('Builder commission must be an integer between 1 and 2500 bps.');
      return;
    }
    const retention = parseIntegerStrict(basePlatformRetentionBps);
    if (retention === null || retention > 10000) {
      setLocalError('Base platform retention must be an integer between 0 and 10000 bps.');
      return;
    }
    if (route === 'DIRECT' && (retention !== 0 || tierDiscountsAllowed)) {
      setLocalError('DIRECT mandates require base retention 0 bps and tier discounts disabled.');
      return;
    }
    const timeline = parseIntegerStrict(paymentTimelineDays);
    if (timeline === null || timeline < 1 || timeline > 3650) {
      setLocalError('Payment timeline must be an integer between 1 and 3650 days.');
      return;
    }
    const protection = parseIntegerStrict(leadProtectionDays);
    if (protection === null || protection < 1 || protection > 3650) {
      setLocalError('Lead protection must be an integer between 1 and 3650 days.');
      return;
    }
    const sla = parseIntegerStrict(builderSlaHours);
    if (sla === null || sla < 1 || sla > 8760) {
      setLocalError('Builder SLA must be an integer between 1 and 8760 hours.');
      return;
    }
    if (!qualifyingEvent.trim()) {
      setLocalError('Enter the qualifying event for this mandate.');
      return;
    }

    setSaving(true);
    try {
      const created = await apiRequest<MandateDto>(`/admin/projects/${projectId}/mandates`, {
        method: 'POST',
        body: {
          route,
          builderCommissionBps: commission,
          basePlatformRetentionBps: retention,
          tierDiscountsAllowed: route === 'DIRECT' ? false : tierDiscountsAllowed,
          qualifyingEvent: qualifyingEvent.trim(),
          paymentTimelineDays: timeline,
          deductionsNote: deductionsNote.trim() || null,
          leadProtectionDays: protection,
          builderSlaHours: sla,
        },
      });
      setSaveSuccess(
        `Created ${created.route} mandate v${created.versionNumber}. Any prior active ${created.route} version is now closed and retains its original terms.`,
      );
      setDeductionsNote('');
      reload();
    } catch (err) {
      setSaveError(err);
    } finally {
      setSaving(false);
    }
  }

  const commissionNumber = parseIntegerStrict(builderCommissionBps);
  const retentionNumber = parseIntegerStrict(basePlatformRetentionBps);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Plus className="h-5 w-5 text-emerald" />
            Create a new mandate version
          </CardTitle>
          <CardDescription>
            Each submission appends a new version row inside a locked transaction. Historic
            mandate rows are never edited apart from closing their active window. DIRECT mandates
            always carry 0 bps platform retention and no tier discounts.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-5">
            {saveError ? <ApiErrorAlert error={saveError} /> : null}
            {localError ? <Alert variant="error">{localError}</Alert> : null}
            {saveSuccess ? <Alert variant="success">{saveSuccess}</Alert> : null}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5 lg:col-span-2">
                <Label htmlFor="mandate-project">Project</Label>
                <Select
                  id="mandate-project"
                  value={projectId}
                  onChange={(event) => setProjectId(event.target.value)}
                  required
                >
                  <option value="">Select a project</option>
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.title} · {project.builderBrandName} ({project.city},{' '}
                      {project.state}) — {project.approvalStatus}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mandate-route">Commission route</Label>
                <Select
                  id="mandate-route"
                  value={route}
                  onChange={(event) => changeRoute(event.target.value as 'DIRECT' | 'PLATFORM')}
                >
                  <option value="PLATFORM">PLATFORM</option>
                  <option value="DIRECT">DIRECT</option>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mandate-commission">Builder commission (bps, 1–2500)</Label>
                <Input
                  id="mandate-commission"
                  inputMode="numeric"
                  value={builderCommissionBps}
                  onChange={(event) =>
                    setBuilderCommissionBps(event.target.value.replace(/[^0-9]/g, ''))
                  }
                  required
                />
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  {commissionNumber !== null ? formatBps(commissionNumber) : '—'} of sale value
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mandate-retention">Base platform retention (bps)</Label>
                <Input
                  id="mandate-retention"
                  inputMode="numeric"
                  value={basePlatformRetentionBps}
                  onChange={(event) =>
                    setBasePlatformRetentionBps(event.target.value.replace(/[^0-9]/g, ''))
                  }
                  disabled={route === 'DIRECT'}
                  required
                />
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  {route === 'DIRECT'
                    ? 'Forced to 0 bps for DIRECT'
                    : retentionNumber !== null
                      ? formatBps(retentionNumber)
                      : '—'}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mandate-event">Qualifying event</Label>
                <Input
                  id="mandate-event"
                  value={qualifyingEvent}
                  onChange={(event) => setQualifyingEvent(event.target.value)}
                  required
                  maxLength={200}
                  placeholder="BOOKING_VERIFIED"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mandate-timeline">Payment timeline (days)</Label>
                <Input
                  id="mandate-timeline"
                  inputMode="numeric"
                  value={paymentTimelineDays}
                  onChange={(event) =>
                    setPaymentTimelineDays(event.target.value.replace(/[^0-9]/g, ''))
                  }
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mandate-protection">Lead protection (days)</Label>
                <Input
                  id="mandate-protection"
                  inputMode="numeric"
                  value={leadProtectionDays}
                  onChange={(event) =>
                    setLeadProtectionDays(event.target.value.replace(/[^0-9]/g, ''))
                  }
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mandate-sla">Builder SLA (hours)</Label>
                <Input
                  id="mandate-sla"
                  inputMode="numeric"
                  value={builderSlaHours}
                  onChange={(event) =>
                    setBuilderSlaHours(event.target.value.replace(/[^0-9]/g, ''))
                  }
                  required
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-navy">
              <input
                type="checkbox"
                checked={tierDiscountsAllowed}
                disabled={route === 'DIRECT'}
                onChange={(event) => setTierDiscountsAllowed(event.target.checked)}
                className="h-4 w-4 rounded border-input accent-emerald"
              />
              Allow partner tier discounts on PLATFORM retention (disabled for DIRECT)
            </label>

            <div className="space-y-1.5">
              <Label htmlFor="mandate-deductions">Deductions note (optional)</Label>
              <Textarea
                id="mandate-deductions"
                value={deductionsNote}
                onChange={(event) => setDeductionsNote(event.target.value)}
                maxLength={4000}
                className="min-h-16"
                placeholder="Any deductions or tax notes disclosed with the mandate"
              />
            </div>

            {route === 'DIRECT' ? (
              <Alert variant="info">
                DIRECT mandate: builder pays the partner directly under written mandate. Platform
                retention is 0 bps and tier discounts are not applied.
              </Alert>
            ) : null}

            <Button type="submit" variant="accent" disabled={saving}>
              <Lock className="h-4 w-4" />
              {saving ? 'Publishing version…' : 'Publish new mandate version'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-4 p-4">
          <div className="min-w-60 flex-1 space-y-1">
            <Label htmlFor="mandate-filter">Filter projects</Label>
            <Input
              id="mandate-filter"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Search title, builder brand or city"
            />
          </div>
          <Button type="button" variant="outline" onClick={reload}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
        </CardContent>
      </Card>

      {loading && !data ? (
        <Card aria-busy="true">
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Loading mandate history…
          </CardContent>
        </Card>
      ) : null}

      {error && !data ? (
        <div className="space-y-3">
          <ApiErrorAlert error={error} />
          <Button type="button" variant="outline" onClick={reload}>
            Retry
          </Button>
        </div>
      ) : null}

      {data && filteredProjects.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No projects match this filter.
          </CardContent>
        </Card>
      ) : null}

      {filteredProjects.map((project) => (
        <Card key={project.id}>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-lg">{project.title}</CardTitle>
                  <StatusBadge status={project.approvalStatus} />
                </div>
                <CardDescription className="mt-1">
                  {project.builderBrandName} · {project.city}, {project.state}
                </CardDescription>
              </div>
              <Badge variant="outline">{project.mandates.length} versions</Badge>
            </div>
          </CardHeader>
          <CardContent>
            {project.mandates.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No mandate versions configured for this project yet.
              </p>
            ) : (
              <div className="space-y-3">
                {project.mandates.map((mandate) => (
                  <div
                    key={mandate.id}
                    className="rounded-lg border border-border bg-background/40 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={mandate.route === 'DIRECT' ? 'amber' : 'emerald'}>
                          {mandate.route}
                        </Badge>
                        <span className="flex items-center gap-1 text-xs font-semibold text-navy tabular-nums">
                          <FileText className="h-3.5 w-3.5" />
                          Version {mandate.versionNumber}
                        </span>
                        {mandate.isActive ? (
                          <Badge variant="emerald">Active</Badge>
                        ) : (
                          <Badge variant="slate">Closed</Badge>
                        )}
                      </div>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        Effective {formatDateTime(mandate.effectiveFrom)} ·{' '}
                        {mandate.effectiveTo
                          ? `closed ${formatDateTime(mandate.effectiveTo)}`
                          : 'open-ended'}
                      </span>
                    </div>
                    <dl className="mt-3 grid gap-x-4 gap-y-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <dt className="text-muted-foreground">Builder commission</dt>
                        <dd className="mt-0.5 font-medium text-navy tabular-nums">
                          {formatBps(mandate.builderCommissionBps)} ({mandate.builderCommissionBps}{' '}
                          bps)
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Base platform retention</dt>
                        <dd className="mt-0.5 font-medium text-navy tabular-nums">
                          {formatBps(mandate.basePlatformRetentionBps)} (
                          {mandate.basePlatformRetentionBps} bps)
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Tier discounts</dt>
                        <dd className="mt-0.5 text-navy">
                          {mandate.tierDiscountsAllowed ? 'Allowed' : 'Not applied'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Qualifying event</dt>
                        <dd className="mt-0.5 text-navy">{humanizeEnum(mandate.qualifyingEvent)}</dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Payment timeline</dt>
                        <dd className="mt-0.5 text-navy tabular-nums">
                          {mandate.paymentTimelineDays} days
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Lead protection</dt>
                        <dd className="mt-0.5 text-navy tabular-nums">
                          {mandate.leadProtectionDays} days
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Builder SLA</dt>
                        <dd className="mt-0.5 text-navy tabular-nums">
                          {mandate.builderSlaHours} hours
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Created</dt>
                        <dd className="mt-0.5 text-navy tabular-nums">
                          {formatDate(mandate.createdAt)}
                        </dd>
                      </div>
                    </dl>
                    {mandate.deductionsNote ? (
                      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                        Deductions note: {mandate.deductionsNote}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
