'use client';

import { useState, type FormEvent } from 'react';
import { Building2, ExternalLink, Save, ShieldCheck, X } from 'lucide-react';
import {
  POSSESSION_STATUSES,
  type PossessionStatus,
  type ProjectCreateInput,
} from '@propnexa/shared';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { Alert } from '@/components/ui/alert';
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
import { paiseFromRupeeInput, rupeeInputFromPaise } from '@/lib/format';
import {
  flattenReferenceCities,
  type ReferenceResponse,
} from '@/lib/reference';
import type { BuilderProjectDetail } from './types';

interface ProjectEditorProps {
  project: BuilderProjectDetail | null;
  reference: ReferenceResponse | null;
  onSaved: (project: BuilderProjectDetail) => void;
  onCancel: () => void;
}

interface ProjectFormState {
  cityId: string;
  categoryId: string;
  title: string;
  locality: string;
  description: string;
  possessionStatus: PossessionStatus;
  expectedPossessionDate: string;
  priceMinRupees: string;
  priceMaxRupees: string;
  isReraExempt: boolean;
  reraExemptionReason: string;
  reraRegistrationNumber: string;
  reraShortCode: string;
  reraValidUntil: string;
}

function initialState(project: BuilderProjectDetail | null): ProjectFormState {
  return {
    cityId: project?.cityId ?? '',
    categoryId: project?.categoryId ?? '',
    title: project?.title ?? '',
    locality: project?.locality ?? '',
    description: project?.description ?? '',
    possessionStatus: (project?.possessionStatus as PossessionStatus | undefined) ?? 'UNDER_CONSTRUCTION',
    expectedPossessionDate: project?.expectedPossessionDate ?? '',
    priceMinRupees: rupeeInputFromPaise(project?.priceMinPaise),
    priceMaxRupees: rupeeInputFromPaise(project?.priceMaxPaise),
    isReraExempt: project?.isReraExempt ?? false,
    reraExemptionReason: project?.reraExemptionReason ?? '',
    reraRegistrationNumber: project?.reraRegistrationNumber ?? '',
    reraShortCode: project?.reraShortCode ?? '',
    reraValidUntil: project?.reraValidUntil ?? '',
  };
}

const POSSESSION_LABELS: Record<PossessionStatus, string> = {
  NEW_LAUNCH: 'New launch',
  UNDER_CONSTRUCTION: 'Under construction',
  READY_TO_MOVE: 'Ready to move',
};

export function ProjectEditor({ project, reference, onSaved, onCancel }: ProjectEditorProps) {
  const [form, setForm] = useState<ProjectFormState>(() => initialState(project));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const cities = flattenReferenceCities(reference);
  const selectedCity = cities.find((city) => city.id === form.cityId) ?? null;
  const selectedState =
    reference?.states.find((state) => state.code === selectedCity?.stateCode) ?? null;

  const isEditing = Boolean(project);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLocalError(null);

    const priceMinPaise = paiseFromRupeeInput(form.priceMinRupees);
    const priceMaxPaise = paiseFromRupeeInput(form.priceMaxRupees);
    if (!priceMinPaise || !priceMaxPaise) {
      setLocalError('Enter whole-rupee amounts for minimum and maximum price (no decimals).');
      return;
    }
    if (BigInt(priceMaxPaise) < BigInt(priceMinPaise)) {
      setLocalError('Maximum price must be greater than or equal to minimum price.');
      return;
    }

    const payload: ProjectCreateInput = {
      cityId: form.cityId,
      categoryId: form.categoryId,
      title: form.title.trim(),
      locality: form.locality.trim(),
      description: form.description.trim(),
      possessionStatus: form.possessionStatus,
      expectedPossessionDate: form.expectedPossessionDate || null,
      priceMinPaise,
      priceMaxPaise,
      isReraExempt: form.isReraExempt,
      reraExemptionReason: form.isReraExempt
        ? form.reraExemptionReason.trim() || null
        : null,
      reraRegistrationNumber: form.isReraExempt
        ? null
        : form.reraRegistrationNumber.trim() || null,
      reraShortCode: form.isReraExempt ? null : form.reraShortCode.trim() || null,
      reraValidUntil: form.isReraExempt ? null : form.reraValidUntil || null,
    };

    setSaving(true);
    try {
      const saved = isEditing
        ? await apiRequest<BuilderProjectDetail>(`/builder/projects/${project!.id}`, {
            method: 'PATCH',
            body: payload,
          })
        : await apiRequest<BuilderProjectDetail>('/builder/projects', {
            method: 'POST',
            body: payload,
          });
      onSaved(saved);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader className="pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-emerald" />
              {isEditing ? 'Edit project' : 'Create a new project'}
            </CardTitle>
            <CardDescription>
              New projects start as DRAFT. Save pricing, inventory and RERA details, then submit
              for operations review when ready. Drafts can be saved before RERA details are
              complete, but submission enforces the RERA gate.
            </CardDescription>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            <X className="h-4 w-4" />
            Close
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-6">
          {error ? <ApiErrorAlert error={error} /> : null}
          {localError ? <Alert variant="error">{localError}</Alert> : null}
          {!reference ? (
            <Alert variant="warning">
              Reference data (cities and categories) is unavailable right now. You can still view
              existing projects, but creating or editing requires the API reference endpoint.
            </Alert>
          ) : null}

          <section className="space-y-4">
            <h3 className="text-sm font-semibold text-navy">Project basics</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="project-title">Project title</Label>
                <Input
                  id="project-title"
                  value={form.title}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, title: event.target.value }))
                  }
                  required
                  minLength={3}
                  maxLength={220}
                  placeholder="e.g. Greenview Residences"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="project-city">City</Label>
                <Select
                  id="project-city"
                  value={form.cityId}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, cityId: event.target.value }))
                  }
                  required
                >
                  <option value="">Select city</option>
                  {reference?.regions.map((region) => (
                    <optgroup key={region.id} label={region.name}>
                      {region.cities.map((city) => (
                        <option key={city.id} value={city.id}>
                          {city.name} ({city.stateCode})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="project-category">Property category</Label>
                <Select
                  id="project-category"
                  value={form.categoryId}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, categoryId: event.target.value }))
                  }
                  required
                >
                  <option value="">Select category</option>
                  {reference?.propertyCategories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="project-locality">Locality / address area</Label>
                <Input
                  id="project-locality"
                  value={form.locality}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, locality: event.target.value }))
                  }
                  required
                  minLength={2}
                  maxLength={180}
                  placeholder="e.g. Sector 84, New Gurugram"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="project-description">Description</Label>
                <Textarea
                  id="project-description"
                  value={form.description}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, description: event.target.value }))
                  }
                  required
                  minLength={10}
                  maxLength={20000}
                  className="min-h-32"
                  placeholder="Describe the project, location advantages, amenities and unit mix."
                />
              </div>
            </div>
          </section>

          <section className="space-y-4 border-t border-border pt-5">
            <h3 className="text-sm font-semibold text-navy">Pricing and possession</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="project-possession-status">Possession status</Label>
                <Select
                  id="project-possession-status"
                  value={form.possessionStatus}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      possessionStatus: event.target.value as PossessionStatus,
                    }))
                  }
                  required
                >
                  {POSSESSION_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {POSSESSION_LABELS[status]}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="project-possession-date">Expected possession date (optional)</Label>
                <Input
                  id="project-possession-date"
                  type="date"
                  value={form.expectedPossessionDate}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      expectedPossessionDate: event.target.value,
                    }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="project-price-min">Minimum price (INR)</Label>
                <Input
                  id="project-price-min"
                  inputMode="numeric"
                  value={form.priceMinRupees}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      priceMinRupees: event.target.value.replace(/[^0-9]/g, ''),
                    }))
                  }
                  required
                  placeholder="e.g. 5000000"
                />
                <p className="text-[11px] text-muted-foreground">
                  Enter whole rupees. Stored as integer paise (1 INR = 100 paise).
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="project-price-max">Maximum price (INR)</Label>
                <Input
                  id="project-price-max"
                  inputMode="numeric"
                  value={form.priceMaxRupees}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      priceMaxRupees: event.target.value.replace(/[^0-9]/g, ''),
                    }))
                  }
                  required
                  placeholder="e.g. 15000000"
                />
                <p className="text-[11px] text-muted-foreground">
                  Must be greater than or equal to the minimum price.
                </p>
              </div>
            </div>
          </section>

          <section className="space-y-4 border-t border-border pt-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-navy">
                  <ShieldCheck className="h-4 w-4 text-emerald" />
                  RERA disclosure
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Registration formats differ by state. Authority name and portal URL are derived
                  server-side from the selected city&apos;s state configuration.
                </p>
              </div>
              <label className="flex items-center gap-2 rounded-lg border border-border bg-background/50 px-3 py-2 text-xs font-medium text-navy">
                <input
                  type="checkbox"
                  checked={form.isReraExempt}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, isReraExempt: event.target.checked }))
                  }
                  className="h-4 w-4 rounded border-input accent-emerald"
                />
                Project is RERA exempt
              </label>
            </div>

            {selectedState ? (
              <div className="rounded-lg border border-border bg-background/50 p-4 text-xs">
                <p className="font-semibold text-navy">
                  {selectedState.name} · {selectedState.reraAuthorityName}
                </p>
                <p className="mt-1 text-muted-foreground">
                  RERA authority name and portal URL are configured per state and saved
                  automatically when you select a city.
                </p>
                <a
                  href={selectedState.reraPortalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1 font-medium text-emerald hover:underline"
                >
                  Visit {selectedState.name} RERA portal
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                {selectedState.requiresQrOnAds ? (
                  <p className="mt-2 rounded-md border border-emerald/20 bg-emerald/5 px-2.5 py-1.5 text-[11px] leading-relaxed text-navy">
                    Gujarat Order 108: add the RERA short code below and upload the RERA QR image
                    through project media so operations can approve it for the public disclosure
                    card.
                  </p>
                ) : null}
              </div>
            ) : (
              <Alert variant="info">
                Select a city to view the state-specific RERA authority and portal configuration.
              </Alert>
            )}

            {form.isReraExempt ? (
              <div className="space-y-1.5">
                <Label htmlFor="project-rera-reason">RERA exemption reason</Label>
                <Textarea
                  id="project-rera-reason"
                  value={form.reraExemptionReason}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      reraExemptionReason: event.target.value,
                    }))
                  }
                  maxLength={2000}
                  placeholder="Explain why this project does not require RERA registration."
                />
                <p className="text-[11px] text-muted-foreground">
                  Required before submitting an exempt project for review.
                </p>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="project-rera-number">RERA registration number</Label>
                  <Input
                    id="project-rera-number"
                    value={form.reraRegistrationNumber}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        reraRegistrationNumber: event.target.value,
                      }))
                    }
                    maxLength={160}
                    placeholder="Use the state-specific format (e.g. RC/REP/HARERA/... or PR/GJ/...)"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Required before submitting a non-exempt project for review. DealKarta does not
                    apply one hardcoded format regex across states.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="project-rera-short-code">
                    RERA short code (Gujarat Order 108)
                  </Label>
                  <Input
                    id="project-rera-short-code"
                    value={form.reraShortCode}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, reraShortCode: event.target.value }))
                    }
                    maxLength={80}
                    placeholder="e.g. RAA16989"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="project-rera-valid">RERA valid until (optional)</Label>
                  <Input
                    id="project-rera-valid"
                    type="date"
                    value={form.reraValidUntil}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, reraValidUntil: event.target.value }))
                    }
                  />
                </div>
              </div>
            )}
          </section>

          <div className="flex flex-wrap items-center gap-3 border-t border-border pt-5">
            <Button type="submit" variant="accent" disabled={saving || !reference}>
              <Save className="h-4 w-4" />
              {saving
                ? 'Saving…'
                : isEditing
                  ? 'Save project changes'
                  : 'Create draft project'}
            </Button>
            <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
