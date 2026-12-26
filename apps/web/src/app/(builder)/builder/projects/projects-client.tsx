'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  Building2,
  CheckCircle2,
  Clock,
  FileText,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Upload,
  X,
} from 'lucide-react';
import {
  AVAILABILITY_STATUSES,
  PROJECT_MEDIA_TYPES,
  type AvailabilityStatus,
  type ProjectMediaType,
} from '@propnexa/shared';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { StatusBadge } from '@/components/status-badge';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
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
import { apiRequest } from '@/lib/api-client';
import {
  formatBps,
  formatDate,
  formatInrFromPaise,
  humanizeEnum,
  paiseFromRupeeInput,
  rupeeInputFromPaise,
} from '@/lib/format';
import { fetchReference, type ReferenceResponse } from '@/lib/reference';
import { usePortalData } from '@/lib/use-portal-data';
import { ProjectEditor } from './project-editor';
import type {
  BuilderMandate,
  BuilderMedia,
  BuilderProjectDetail,
  BuilderProjectSummary,
  BuilderUnit,
  BuilderUploadResponse,
} from './types';

interface UnitFormState {
  unitLabel: string;
  carpetAreaSqft: string;
  superAreaSqft: string;
  basePriceRupees: string;
  totalUnits: string;
  availableUnits: string;
  availabilityStatus: AvailabilityStatus;
}

const EMPTY_UNIT_FORM: UnitFormState = {
  unitLabel: '',
  carpetAreaSqft: '',
  superAreaSqft: '',
  basePriceRupees: '',
  totalUnits: '',
  availableUnits: '0',
  availabilityStatus: 'AVAILABLE',
};

function unitFormFromUnit(unit: BuilderUnit): UnitFormState {
  return {
    unitLabel: unit.unitLabel,
    carpetAreaSqft: unit.carpetAreaSqft ?? '',
    superAreaSqft: unit.superAreaSqft ?? '',
    basePriceRupees: rupeeInputFromPaise(unit.basePricePaise),
    totalUnits: String(unit.totalUnits),
    availableUnits: String(unit.availableUnits),
    availabilityStatus: (unit.availabilityStatus as AvailabilityStatus) || 'AVAILABLE',
  };
}

function parseIntStrict(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  const parsed = Number.parseInt(value.trim(), 10);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function BuilderProjectsClient() {
  const { data: listData, error: listError, loading: listLoading, reload: reloadList } =
    usePortalData<{ data: BuilderProjectSummary[] }>('/builder/projects');
  const [reference, setReference] = useState<ReferenceResponse | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<BuilderProjectDetail | null>(null);
  const [mandates, setMandates] = useState<BuilderMandate[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<unknown>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editorProject, setEditorProject] = useState<BuilderProjectDetail | null>(null);

  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const [unitForm, setUnitForm] = useState<UnitFormState>(EMPTY_UNIT_FORM);
  const [unitBusy, setUnitBusy] = useState(false);
  const [unitError, setUnitError] = useState<unknown>(null);
  const [unitSuccess, setUnitSuccess] = useState<string | null>(null);

  const [editingUnitId, setEditingUnitId] = useState<string | null>(null);
  const [unitEditForm, setUnitEditForm] = useState<UnitFormState>(EMPTY_UNIT_FORM);
  const [unitEditBusy, setUnitEditBusy] = useState(false);
  const [unitEditError, setUnitEditError] = useState<unknown>(null);

  const [mediaType, setMediaType] = useState<ProjectMediaType>('IMAGE');
  const [mediaTitle, setMediaTitle] = useState('');
  const [mediaPublic, setMediaPublic] = useState(true);
  const [mediaSortOrder, setMediaSortOrder] = useState('0');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaInputKey, setMediaInputKey] = useState(0);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaError, setMediaError] = useState<unknown>(null);
  const [mediaSuccess, setMediaSuccess] = useState<string | null>(null);

  const loadDetail = useCallback(async (projectId: string) => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      const [projectResult, mandatesResult] = await Promise.all([
        apiRequest<BuilderProjectDetail>(`/builder/projects/${projectId}`),
        apiRequest<{ data: BuilderMandate[] }>(`/builder/projects/${projectId}/mandates`),
      ]);
      setDetail(projectResult);
      setMandates(mandatesResult.data);
    } catch (err) {
      setDetailError(err);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchReference().then((result) => {
      if (active) setReference(result);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setMandates([]);
      return;
    }
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const projects = listData?.data ?? [];
  const isDraft = detail?.approvalStatus === 'DRAFT';
  const isArchived = detail?.approvalStatus === 'ARCHIVED';

  function handleSelectProject(project: BuilderProjectSummary) {
    setSelectedId(project.id);
    setSubmitError(null);
    setSubmitSuccess(null);
    setUnitError(null);
    setUnitSuccess(null);
    setMediaError(null);
    setMediaSuccess(null);
    setEditingUnitId(null);
    setEditorOpen(false);
  }

  function handleOpenCreate() {
    setEditorProject(null);
    setEditorOpen(true);
    setSubmitError(null);
    setSubmitSuccess(null);
  }

  function handleOpenEdit() {
    if (!detail) return;
    setEditorProject(detail);
    setEditorOpen(true);
    setSubmitError(null);
    setSubmitSuccess(null);
  }

  function handleSaved(saved: BuilderProjectDetail) {
    setEditorOpen(false);
    setEditorProject(null);
    setSelectedId(saved.id);
    setDetail(saved);
    setSubmitSuccess(saved.approvalStatus === 'DRAFT' ? 'Project draft saved.' : 'Project updated.');
    reloadList();
    void apiRequest<{ data: BuilderMandate[] }>(`/builder/projects/${saved.id}/mandates`)
      .then((result) => setMandates(result.data))
      .catch(() => undefined);
  }

  async function handleSubmitForReview() {
    if (!detail) return;
    setSubmitError(null);
    setSubmitSuccess(null);
    setSubmitBusy(true);
    try {
      const updated = await apiRequest<BuilderProjectDetail>(
        `/builder/projects/${detail.id}/submit`,
        { method: 'POST' },
      );
      setDetail(updated);
      setSubmitSuccess('Project submitted for operations review.');
      reloadList();
    } catch (err) {
      setSubmitError(err);
    } finally {
      setSubmitBusy(false);
    }
  }

  async function handleCreateUnit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    setUnitError(null);
    setUnitSuccess(null);

    const basePricePaise = paiseFromRupeeInput(unitForm.basePriceRupees);
    if (!basePricePaise) {
      setUnitError(new Error('Enter the unit base price as whole rupees.'));
      return;
    }
    const totalUnits = parseIntStrict(unitForm.totalUnits);
    const availableUnits = parseIntStrict(unitForm.availableUnits);
    if (totalUnits === null || availableUnits === null) {
      setUnitError(new Error('Total and available units must be whole numbers.'));
      return;
    }
    if (availableUnits > totalUnits) {
      setUnitError(new Error('Available units cannot exceed total units.'));
      return;
    }

    setUnitBusy(true);
    try {
      await apiRequest<BuilderUnit>(`/builder/projects/${detail.id}/units`, {
        method: 'POST',
        body: {
          unitLabel: unitForm.unitLabel.trim(),
          carpetAreaSqft: unitForm.carpetAreaSqft.trim() || null,
          superAreaSqft: unitForm.superAreaSqft.trim() || null,
          basePricePaise,
          totalUnits,
          availableUnits,
          availabilityStatus: unitForm.availabilityStatus,
        },
      });
      setUnitSuccess(`Unit "${unitForm.unitLabel.trim()}" added.`);
      setUnitForm(EMPTY_UNIT_FORM);
      await loadDetail(detail.id);
      reloadList();
    } catch (err) {
      setUnitError(err);
    } finally {
      setUnitBusy(false);
    }
  }

  function startEditUnit(unit: BuilderUnit) {
    setEditingUnitId(unit.id);
    setUnitEditForm(unitFormFromUnit(unit));
    setUnitEditError(null);
  }

  async function handleUpdateUnit(event: FormEvent<HTMLFormElement>, unit: BuilderUnit) {
    event.preventDefault();
    if (!detail) return;
    setUnitEditError(null);

    const basePricePaise = paiseFromRupeeInput(unitEditForm.basePriceRupees);
    if (!basePricePaise) {
      setUnitEditError(new Error('Enter the unit base price as whole rupees.'));
      return;
    }
    const totalUnits = parseIntStrict(unitEditForm.totalUnits);
    const availableUnits = parseIntStrict(unitEditForm.availableUnits);
    if (totalUnits === null || availableUnits === null) {
      setUnitEditError(new Error('Total and available units must be whole numbers.'));
      return;
    }
    if (availableUnits > totalUnits) {
      setUnitEditError(new Error('Available units cannot exceed total units.'));
      return;
    }

    setUnitEditBusy(true);
    try {
      await apiRequest<BuilderUnit>(`/builder/units/${unit.id}`, {
        method: 'PATCH',
        body: {
          unitLabel: unitEditForm.unitLabel.trim(),
          carpetAreaSqft: unitEditForm.carpetAreaSqft.trim() || null,
          superAreaSqft: unitEditForm.superAreaSqft.trim() || null,
          basePricePaise,
          totalUnits,
          availableUnits,
          availabilityStatus: unitEditForm.availabilityStatus,
        },
      });
      setEditingUnitId(null);
      setUnitSuccess(`Unit "${unitEditForm.unitLabel.trim()}" updated.`);
      await loadDetail(detail.id);
      reloadList();
    } catch (err) {
      setUnitEditError(err);
    } finally {
      setUnitEditBusy(false);
    }
  }

  async function handleAttachMedia(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    setMediaError(null);
    setMediaSuccess(null);
    if (!mediaFile) {
      setMediaError(new Error('Choose an image or document file up to 10 MB.'));
      return;
    }
    setMediaBusy(true);
    try {
      const formData = new FormData();
      formData.append('file', mediaFile);
      const upload = await apiRequest<BuilderUploadResponse>('/files/upload', {
        method: 'POST',
        body: formData,
      });
      await apiRequest<BuilderMedia>(`/builder/projects/${detail.id}/media`, {
        method: 'POST',
        body: {
          mediaType,
          title: mediaTitle.trim() || undefined,
          storageKey: upload.storageKey,
          isPublic: mediaPublic,
          sortOrder: Number.parseInt(mediaSortOrder || '0', 10) || 0,
        },
      });
      setMediaSuccess(
        `${mediaFile.name} uploaded. It stays hidden from the public site until DealKarta operations explicitly approves it.`,
      );
      setMediaTitle('');
      setMediaFile(null);
      setMediaInputKey((value) => value + 1);
      await loadDetail(detail.id);
    } catch (err) {
      setMediaError(err);
    } finally {
      setMediaBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {editorOpen ? (
        <ProjectEditor
          key={editorProject?.id ?? 'new-project'}
          project={editorProject}
          reference={reference}
          onSaved={handleSaved}
          onCancel={() => {
            setEditorOpen(false);
            setEditorProject(null);
          }}
        />
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-navy">
            <Building2 className="h-5 w-5 text-emerald" />
            Your project portfolio
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Projects are scoped to your active builder membership. Edits cannot change approval,
            featured status or mandate terms.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={reloadList}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
          <Button type="button" variant="accent" size="sm" onClick={handleOpenCreate}>
            <Plus className="h-4 w-4" />
            New project
          </Button>
        </div>
      </div>

      {listError && !listData ? (
        <div className="space-y-3">
          <ApiErrorAlert error={listError} />
          <Button type="button" variant="outline" onClick={reloadList}>
            Retry
          </Button>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[340px_1fr] lg:items-start">
        <div className="space-y-3">
          {listLoading && !listData ? (
            <Card aria-busy="true">
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                Loading your projects…
              </CardContent>
            </Card>
          ) : projects.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center">
                <p className="text-sm font-medium text-navy">No projects yet.</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Create a draft project to start building your inventory.
                </p>
              </CardContent>
            </Card>
          ) : (
            projects.map((project) => {
              const active = project.id === selectedId;
              return (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => handleSelectProject(project)}
                  className={`w-full rounded-xl border p-4 text-left transition-colors ${
                    active
                      ? 'border-navy bg-navy/5 shadow-sm'
                      : 'border-border bg-white hover:border-navy/30 hover:bg-background/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-semibold text-navy">{project.title}</p>
                    <StatusBadge status={project.approvalStatus} />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {project.locality}
                  </p>
                  <p className="mt-1 text-xs font-medium text-navy tabular-nums">
                    {formatInrFromPaise(project.priceMinPaise)} –{' '}
                    {formatInrFromPaise(project.priceMaxPaise)}
                  </p>
                  {project.isFeatured ? (
                    <Badge variant="emerald" className="mt-2">
                      Featured
                    </Badge>
                  ) : null}
                </button>
              );
            })
          )}
        </div>

        <div className="space-y-6">
          {!selectedId && !editorOpen ? (
            <Card>
              <CardContent className="py-12 text-center">
                <p className="text-sm font-medium text-navy">
                  Select a project to manage units, media and mandates.
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Or create a new draft project using the button above.
                </p>
              </CardContent>
            </Card>
          ) : null}

          {selectedId && detailLoading && !detail ? (
            <Card aria-busy="true">
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                Loading project details…
              </CardContent>
            </Card>
          ) : null}

          {selectedId && detailError ? (
            <div className="space-y-3">
              <ApiErrorAlert error={detailError} />
              <Button
                type="button"
                variant="outline"
                onClick={() => selectedId && void loadDetail(selectedId)}
              >
                Retry project load
              </Button>
            </div>
          ) : null}

          {detail ? (
            <>
              <Card>
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle className="text-xl">{detail.title}</CardTitle>
                        <StatusBadge status={detail.approvalStatus} />
                        {detail.isFeatured ? <Badge variant="emerald">Featured</Badge> : null}
                      </div>
                      <CardDescription className="mt-1.5">
                        {detail.locality} · {humanizeEnum(detail.possessionStatus)} · RERA{' '}
                        {detail.isReraExempt
                          ? 'exempt'
                          : detail.reraRegistrationNumber ?? 'number missing'}
                        {detail.reraShortCode ? ` · Short code ${detail.reraShortCode}` : ''}
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {!isArchived ? (
                        <Button type="button" variant="outline" size="sm" onClick={handleOpenEdit}>
                          <Pencil className="h-3.5 w-3.5" />
                          Edit project
                        </Button>
                      ) : null}
                      {detail.approvalStatus === 'LIVE' ? (
                        <Link
                          href={`/projects/${detail.slug}`}
                          className={buttonVariants({ variant: 'outline', size: 'sm' })}
                        >
                          View public page
                        </Link>
                      ) : null}
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {detail.rejectionReason ? (
                    <Alert variant="warning">
                      <span className="font-medium">Operations note:</span> {detail.rejectionReason}
                    </Alert>
                  ) : null}
                  {detail.isReraExempt && detail.reraExemptionReason ? (
                    <Alert variant="info">
                      <span className="font-medium">RERA exemption reason:</span>{' '}
                      {detail.reraExemptionReason}
                    </Alert>
                  ) : null}

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="rounded-lg border border-border bg-background/50 p-3">
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                        Price range
                      </p>
                      <p className="mt-1 text-sm font-semibold text-navy tabular-nums">
                        {formatInrFromPaise(detail.priceMinPaise)} –{' '}
                        {formatInrFromPaise(detail.priceMaxPaise)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border bg-background/50 p-3">
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                        RERA authority
                      </p>
                      <p className="mt-1 text-xs font-medium text-navy">
                        {detail.reraAuthorityName ?? 'Not configured'}
                      </p>
                      {detail.reraPortalUrl ? (
                        <a
                          href={detail.reraPortalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-0.5 inline-block truncate text-[11px] text-emerald hover:underline"
                        >
                          {detail.reraPortalUrl}
                        </a>
                      ) : null}
                    </div>
                    <div className="rounded-lg border border-border bg-background/50 p-3">
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                        Inventory updated
                      </p>
                      <p className="mt-1 text-xs font-medium text-navy tabular-nums">
                        {formatDate(detail.inventoryUpdatedAt)}
                      </p>
                    </div>
                  </div>

                  {detail.approvalStatus === 'DRAFT' ? (
                    <div className="rounded-lg border border-border bg-background/40 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-navy">Ready for operations review?</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            Submission requires a RERA registration number, or a documented
                            exemption reason for exempt projects. Units and media can still be
                            updated after submission where allowed.
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="accent"
                          disabled={submitBusy}
                          onClick={() => void handleSubmitForReview()}
                        >
                          <Send className="h-4 w-4" />
                          {submitBusy ? 'Submitting…' : 'Submit for review'}
                        </Button>
                      </div>
                      {submitError ? (
                        <div className="mt-3">
                          <ApiErrorAlert error={submitError} />
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  {submitSuccess ? <Alert variant="success">{submitSuccess}</Alert> : null}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Layers className="h-4 w-4 text-emerald" />
                    Units & inventory
                  </CardTitle>
                  <CardDescription>
                    Add unit configurations and keep availability current. Every unit update
                    refreshes the project inventory timestamp.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  {unitError ? <ApiErrorAlert error={unitError} /> : null}
                  {unitSuccess ? <Alert variant="success">{unitSuccess}</Alert> : null}
                  {unitEditError ? <ApiErrorAlert error={unitEditError} /> : null}

                  {detail.units.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No units added yet. Add at least one unit configuration so buyers and partners
                      can see pricing and availability.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {detail.units.map((unit) => {
                        const editing = editingUnitId === unit.id;
                        return (
                          <div
                            key={unit.id}
                            className="rounded-lg border border-border bg-background/40 p-4"
                          >
                            {editing ? (
                              <form
                                onSubmit={(event) => void handleUpdateUnit(event, unit)}
                                className="space-y-3"
                              >
                                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                  <div className="space-y-1">
                                    <Label htmlFor={`unit-label-${unit.id}`}>Unit label</Label>
                                    <Input
                                      id={`unit-label-${unit.id}`}
                                      value={unitEditForm.unitLabel}
                                      onChange={(event) =>
                                        setUnitEditForm((prev) => ({
                                          ...prev,
                                          unitLabel: event.target.value,
                                        }))
                                      }
                                      required
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <Label htmlFor={`unit-carpet-${unit.id}`}>
                                      Carpet area (sqft)
                                    </Label>
                                    <Input
                                      id={`unit-carpet-${unit.id}`}
                                      inputMode="decimal"
                                      value={unitEditForm.carpetAreaSqft}
                                      onChange={(event) =>
                                        setUnitEditForm((prev) => ({
                                          ...prev,
                                          carpetAreaSqft: event.target.value,
                                        }))
                                      }
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <Label htmlFor={`unit-super-${unit.id}`}>
                                      Super area (sqft)
                                    </Label>
                                    <Input
                                      id={`unit-super-${unit.id}`}
                                      inputMode="decimal"
                                      value={unitEditForm.superAreaSqft}
                                      onChange={(event) =>
                                        setUnitEditForm((prev) => ({
                                          ...prev,
                                          superAreaSqft: event.target.value,
                                        }))
                                      }
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <Label htmlFor={`unit-price-${unit.id}`}>
                                      Base price (INR)
                                    </Label>
                                    <Input
                                      id={`unit-price-${unit.id}`}
                                      inputMode="numeric"
                                      value={unitEditForm.basePriceRupees}
                                      onChange={(event) =>
                                        setUnitEditForm((prev) => ({
                                          ...prev,
                                          basePriceRupees: event.target.value.replace(/[^0-9]/g, ''),
                                        }))
                                      }
                                      required
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <Label htmlFor={`unit-total-${unit.id}`}>Total units</Label>
                                    <Input
                                      id={`unit-total-${unit.id}`}
                                      inputMode="numeric"
                                      value={unitEditForm.totalUnits}
                                      onChange={(event) =>
                                        setUnitEditForm((prev) => ({
                                          ...prev,
                                          totalUnits: event.target.value.replace(/[^0-9]/g, ''),
                                        }))
                                      }
                                      required
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <Label htmlFor={`unit-available-${unit.id}`}>
                                      Available units
                                    </Label>
                                    <Input
                                      id={`unit-available-${unit.id}`}
                                      inputMode="numeric"
                                      value={unitEditForm.availableUnits}
                                      onChange={(event) =>
                                        setUnitEditForm((prev) => ({
                                          ...prev,
                                          availableUnits: event.target.value.replace(/[^0-9]/g, ''),
                                        }))
                                      }
                                      required
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <Label htmlFor={`unit-status-${unit.id}`}>Availability</Label>
                                    <Select
                                      id={`unit-status-${unit.id}`}
                                      value={unitEditForm.availabilityStatus}
                                      onChange={(event) =>
                                        setUnitEditForm((prev) => ({
                                          ...prev,
                                          availabilityStatus: event.target.value as AvailabilityStatus,
                                        }))
                                      }
                                    >
                                      {AVAILABILITY_STATUSES.map((status) => (
                                        <option key={status} value={status}>
                                          {humanizeEnum(status)}
                                        </option>
                                      ))}
                                    </Select>
                                  </div>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  <Button type="submit" variant="accent" size="sm" disabled={unitEditBusy}>
                                    {unitEditBusy ? 'Saving…' : 'Save unit'}
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={unitEditBusy}
                                    onClick={() => setEditingUnitId(null)}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              </form>
                            ) : (
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <p className="text-sm font-semibold text-navy">{unit.unitLabel}</p>
                                    <StatusBadge status={unit.availabilityStatus} />
                                  </div>
                                  <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                                    {formatInrFromPaise(unit.basePricePaise)}
                                    {unit.carpetAreaSqft
                                      ? ` · carpet ${unit.carpetAreaSqft} sqft`
                                      : ''}
                                    {unit.superAreaSqft ? ` · super ${unit.superAreaSqft} sqft` : ''}
                                  </p>
                                  <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                                    {unit.availableUnits} of {unit.totalUnits} units available
                                  </p>
                                </div>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => startEditUnit(unit)}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                  Edit unit
                                </Button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <form
                    onSubmit={handleCreateUnit}
                    className="space-y-4 rounded-xl border border-border bg-background/30 p-4"
                  >
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-navy">
                      <Plus className="h-4 w-4 text-emerald" />
                      Add a unit configuration
                    </h3>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="space-y-1">
                        <Label htmlFor="new-unit-label">Unit label</Label>
                        <Input
                          id="new-unit-label"
                          value={unitForm.unitLabel}
                          onChange={(event) =>
                            setUnitForm((prev) => ({ ...prev, unitLabel: event.target.value }))
                          }
                          required
                          placeholder="3 BHK Type A"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="new-unit-carpet">Carpet area (sqft)</Label>
                        <Input
                          id="new-unit-carpet"
                          inputMode="decimal"
                          value={unitForm.carpetAreaSqft}
                          onChange={(event) =>
                            setUnitForm((prev) => ({
                              ...prev,
                              carpetAreaSqft: event.target.value,
                            }))
                          }
                          placeholder="1450"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="new-unit-super">Super area (sqft)</Label>
                        <Input
                          id="new-unit-super"
                          inputMode="decimal"
                          value={unitForm.superAreaSqft}
                          onChange={(event) =>
                            setUnitForm((prev) => ({
                              ...prev,
                              superAreaSqft: event.target.value,
                            }))
                          }
                          placeholder="1720"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="new-unit-price">Base price (INR)</Label>
                        <Input
                          id="new-unit-price"
                          inputMode="numeric"
                          value={unitForm.basePriceRupees}
                          onChange={(event) =>
                            setUnitForm((prev) => ({
                              ...prev,
                              basePriceRupees: event.target.value.replace(/[^0-9]/g, ''),
                            }))
                          }
                          required
                          placeholder="12500000"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="new-unit-total">Total units</Label>
                        <Input
                          id="new-unit-total"
                          inputMode="numeric"
                          value={unitForm.totalUnits}
                          onChange={(event) =>
                            setUnitForm((prev) => ({
                              ...prev,
                              totalUnits: event.target.value.replace(/[^0-9]/g, ''),
                            }))
                          }
                          required
                          placeholder="40"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="new-unit-available">Available units</Label>
                        <Input
                          id="new-unit-available"
                          inputMode="numeric"
                          value={unitForm.availableUnits}
                          onChange={(event) =>
                            setUnitForm((prev) => ({
                              ...prev,
                              availableUnits: event.target.value.replace(/[^0-9]/g, ''),
                            }))
                          }
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="new-unit-status">Availability</Label>
                        <Select
                          id="new-unit-status"
                          value={unitForm.availabilityStatus}
                          onChange={(event) =>
                            setUnitForm((prev) => ({
                              ...prev,
                              availabilityStatus: event.target.value as AvailabilityStatus,
                            }))
                          }
                        >
                          {AVAILABILITY_STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {humanizeEnum(status)}
                            </option>
                          ))}
                        </Select>
                      </div>
                    </div>
                    <Button type="submit" variant="accent" size="sm" disabled={unitBusy}>
                      <Plus className="h-4 w-4" />
                      {unitBusy ? 'Adding unit…' : 'Add unit'}
                    </Button>
                  </form>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Upload className="h-4 w-4 text-emerald" />
                    Project media
                  </CardTitle>
                  <CardDescription>
                    Uploaded media is attached as pending review. It is never auto-approved on
                    project approval and only becomes public after explicit operations approval.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  {mediaError ? <ApiErrorAlert error={mediaError} /> : null}
                  {mediaSuccess ? <Alert variant="success">{mediaSuccess}</Alert> : null}

                  {detail.media.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No media attached yet. Upload an approved-format image, brochure, floor plan or
                      video reference.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {detail.media.map((item) => (
                        <li
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background/40 p-3"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-sm font-medium text-navy">
                                {item.title || `${humanizeEnum(item.mediaType)} #${item.sortOrder}`}
                              </p>
                              <Badge variant="outline">{humanizeEnum(item.mediaType)}</Badge>
                            </div>
                            <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                              Added {formatDate(item.createdAt)} · Public flag{' '}
                              {item.isPublic ? 'on' : 'off'}
                            </p>
                          </div>
                          {item.isApproved ? (
                            <Badge variant="emerald">
                              <CheckCircle2 className="mr-1 h-3 w-3" />
                              Approved
                            </Badge>
                          ) : (
                            <Badge variant="amber">
                              <Clock className="mr-1 h-3 w-3" />
                              Pending approval
                            </Badge>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  <form
                    onSubmit={handleAttachMedia}
                    className="space-y-4 rounded-xl border border-border bg-background/30 p-4"
                  >
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-navy">
                      <Upload className="h-4 w-4 text-emerald" />
                      Upload and attach media
                    </h3>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor="media-type">Media type</Label>
                        <Select
                          id="media-type"
                          value={mediaType}
                          onChange={(event) =>
                            setMediaType(event.target.value as ProjectMediaType)
                          }
                        >
                          {PROJECT_MEDIA_TYPES.map((type) => (
                            <option key={type} value={type}>
                              {humanizeEnum(type)}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="media-title">Title (optional)</Label>
                        <Input
                          id="media-title"
                          value={mediaTitle}
                          onChange={(event) => setMediaTitle(event.target.value)}
                          maxLength={160}
                          placeholder="e.g. Clubhouse render"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="media-sort-order">Sort order</Label>
                        <Input
                          id="media-sort-order"
                          inputMode="numeric"
                          value={mediaSortOrder}
                          onChange={(event) =>
                            setMediaSortOrder(event.target.value.replace(/[^0-9]/g, ''))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="media-file">File (PDF, PNG, JPEG, WEBP up to 10 MB)</Label>
                        <Input
                          key={mediaInputKey}
                          id="media-file"
                          type="file"
                          accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
                          onChange={(event) => setMediaFile(event.target.files?.[0] ?? null)}
                          required
                        />
                      </div>
                      <label className="flex items-center gap-2 text-xs font-medium text-navy sm:col-span-2">
                        <input
                          type="checkbox"
                          checked={mediaPublic}
                          onChange={(event) => setMediaPublic(event.target.checked)}
                          className="h-4 w-4 rounded border-input accent-emerald"
                        />
                        Mark for public display once approved by DealKarta operations
                      </label>
                    </div>
                    <Button type="submit" variant="accent" size="sm" disabled={mediaBusy}>
                      <Upload className="h-4 w-4" />
                      {mediaBusy ? 'Uploading…' : 'Upload media'}
                    </Button>
                  </form>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <FileText className="h-4 w-4 text-emerald" />
                    Commission mandate history
                  </CardTitle>
                  <CardDescription>
                    Read-only view of versioned mandates configured by DealKarta operations for this
                    project. Previous versions remain immutable.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {mandates.length === 0 ? (
                    <Alert variant="info">
                      No commission mandate has been configured for this project yet.
                    </Alert>
                  ) : (
                    <div className="space-y-3">
                      {mandates.map((mandate) => (
                        <div
                          key={mandate.id}
                          className="rounded-lg border border-border bg-background/40 p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant={mandate.route === 'DIRECT' ? 'amber' : 'emerald'}>
                                {mandate.route}
                              </Badge>
                              <span className="text-xs font-medium text-navy tabular-nums">
                                Version {mandate.versionNumber}
                              </span>
                              {mandate.isActive ? (
                                <Badge variant="emerald">Active</Badge>
                              ) : (
                                <Badge variant="slate">Closed</Badge>
                              )}
                            </div>
                            <span className="text-[11px] text-muted-foreground tabular-nums">
                              {formatDate(mandate.effectiveFrom)} –{' '}
                              {mandate.effectiveTo ? formatDate(mandate.effectiveTo) : 'present'}
                            </span>
                          </div>
                          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-4">
                            <div>
                              <dt className="text-muted-foreground">Builder commission</dt>
                              <dd className="mt-0.5 font-medium text-navy tabular-nums">
                                {formatBps(mandate.builderCommissionBps)} ({mandate.builderCommissionBps} bps)
                              </dd>
                            </div>
                            <div>
                              <dt className="text-muted-foreground">Base retention</dt>
                              <dd className="mt-0.5 font-medium text-navy tabular-nums">
                                {formatBps(mandate.basePlatformRetentionBps)}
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
                              <dt className="text-muted-foreground">Tier discounts</dt>
                              <dd className="mt-0.5 text-navy">
                                {mandate.tierDiscountsAllowed ? 'Allowed' : 'Not applicable'}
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
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
