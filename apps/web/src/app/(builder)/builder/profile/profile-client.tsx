'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Building2, Save } from 'lucide-react';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { StatusBadge } from '@/components/status-badge';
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
import { formatDate } from '@/lib/format';
import { fetchReference, flattenReferenceCities, type ReferenceResponse } from '@/lib/reference';
import { usePortalData } from '@/lib/use-portal-data';

interface BuilderProfileResponse {
  id: string;
  legalName: string;
  brandName: string;
  cinOrLlpin: string | null;
  gstin: string | null;
  panLast4: string | null;
  authorizedSignatoryName: string;
  authorizedSignatoryEmail: string;
  registeredAddress: string;
  hqCityId: string | null;
  verificationStatus: string;
  agreementSignedAt: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  membership: string;
  memberships: Array<{ builderId: string; memberRole: string }>;
}

interface BuilderProfileFormState {
  legalName: string;
  brandName: string;
  cinOrLlpin: string;
  gstin: string;
  authorizedSignatoryName: string;
  authorizedSignatoryEmail: string;
  registeredAddress: string;
  hqCityId: string;
}

const EMPTY_FORM: BuilderProfileFormState = {
  legalName: '',
  brandName: '',
  cinOrLlpin: '',
  gstin: '',
  authorizedSignatoryName: '',
  authorizedSignatoryEmail: '',
  registeredAddress: '',
  hqCityId: '',
};

export function BuilderProfileClient() {
  const { data: profile, error, loading, reload } =
    usePortalData<BuilderProfileResponse>('/builder/profile');
  const [reference, setReference] = useState<ReferenceResponse | null>(null);
  const [form, setForm] = useState<BuilderProfileFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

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
    if (!profile) return;
    setForm({
      legalName: profile.legalName,
      brandName: profile.brandName,
      cinOrLlpin: profile.cinOrLlpin ?? '',
      gstin: profile.gstin ?? '',
      authorizedSignatoryName: profile.authorizedSignatoryName,
      authorizedSignatoryEmail: profile.authorizedSignatoryEmail,
      registeredAddress: profile.registeredAddress,
      hqCityId: profile.hqCityId ?? '',
    });
  }, [profile]);

  const cities = flattenReferenceCities(reference);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaveError(null);
    setSaveSuccess(null);
    setSaving(true);
    try {
      await apiRequest<BuilderProfileResponse>('/builder/profile', {
        method: 'PATCH',
        body: {
          legalName: form.legalName.trim(),
          brandName: form.brandName.trim(),
          cinOrLlpin: form.cinOrLlpin.trim() || null,
          gstin: form.gstin.trim().toUpperCase() || null,
          authorizedSignatoryName: form.authorizedSignatoryName.trim(),
          authorizedSignatoryEmail: form.authorizedSignatoryEmail.trim().toLowerCase(),
          registeredAddress: form.registeredAddress.trim(),
          hqCityId: form.hqCityId || null,
        },
      });
      setSaveSuccess('Builder profile saved.');
      reload();
    } catch (err) {
      setSaveError(err);
    } finally {
      setSaving(false);
    }
  }

  if (loading && !profile) {
    return (
      <Card aria-busy="true">
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          Loading builder profile…
        </CardContent>
      </Card>
    );
  }

  if (error && !profile) {
    return (
      <div className="space-y-3">
        <ApiErrorAlert error={error} />
        <Button type="button" variant="outline" onClick={reload}>
          Retry
        </Button>
      </div>
    );
  }

  if (!profile) return null;

  return (
    <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr] lg:items-start">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-emerald" />
            Company details
          </CardTitle>
          <CardDescription>
            These fields are the allowlisted profile attributes a builder account may edit.
            Verification status and agreement records are managed by PropNexa operations.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-4">
            {saveError ? <ApiErrorAlert error={saveError} /> : null}
            {saveSuccess ? <Alert variant="success">{saveSuccess}</Alert> : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="builder-legal-name">Legal entity name</Label>
                <Input
                  id="builder-legal-name"
                  value={form.legalName}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, legalName: event.target.value }))
                  }
                  required
                  minLength={2}
                  maxLength={220}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="builder-brand-name">Brand name</Label>
                <Input
                  id="builder-brand-name"
                  value={form.brandName}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, brandName: event.target.value }))
                  }
                  required
                  minLength={2}
                  maxLength={160}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="builder-cin">CIN / LLPIN (optional)</Label>
                <Input
                  id="builder-cin"
                  value={form.cinOrLlpin}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, cinOrLlpin: event.target.value }))
                  }
                  maxLength={32}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="builder-gstin">GSTIN (optional)</Label>
                <Input
                  id="builder-gstin"
                  value={form.gstin}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, gstin: event.target.value.toUpperCase() }))
                  }
                  maxLength={15}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="builder-signatory-name">Authorized signatory name</Label>
                <Input
                  id="builder-signatory-name"
                  value={form.authorizedSignatoryName}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      authorizedSignatoryName: event.target.value,
                    }))
                  }
                  required
                  minLength={2}
                  maxLength={160}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="builder-signatory-email">Authorized signatory email</Label>
                <Input
                  id="builder-signatory-email"
                  type="email"
                  value={form.authorizedSignatoryEmail}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      authorizedSignatoryEmail: event.target.value,
                    }))
                  }
                  required
                  maxLength={320}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="builder-hq-city">Headquarters city</Label>
                <Select
                  id="builder-hq-city"
                  value={form.hqCityId}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, hqCityId: event.target.value }))
                  }
                >
                  <option value="">Not selected</option>
                  {reference?.regions.map((region) => (
                    <optgroup key={region.id} label={region.name}>
                      {region.cities.map((city) => (
                        <option key={city.id} value={city.id}>
                          {city.name} ({city.stateCode})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                  {!reference
                    ? cities.map((city) => (
                        <option key={city.id} value={city.id}>
                          {city.name} ({city.stateCode})
                        </option>
                      ))
                    : null}
                </Select>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="builder-address">Registered address</Label>
                <Textarea
                  id="builder-address"
                  value={form.registeredAddress}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, registeredAddress: event.target.value }))
                  }
                  required
                  minLength={5}
                  maxLength={1000}
                />
              </div>
            </div>

            <Button type="submit" variant="accent" disabled={saving}>
              <Save className="h-4 w-4" />
              {saving ? 'Saving…' : 'Save company profile'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>Verification summary</CardTitle>
              <CardDescription>{profile.legalName}</CardDescription>
            </div>
            <StatusBadge status={profile.verificationStatus} />
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {profile.rejectionReason ? (
            <Alert variant="warning">
              <span className="font-medium">Operations note:</span> {profile.rejectionReason}
            </Alert>
          ) : null}

          <dl className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3 border-b border-border pb-2">
              <dt className="text-muted-foreground">Brand name</dt>
              <dd className="text-right font-medium text-navy">{profile.brandName}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-border pb-2">
              <dt className="text-muted-foreground">PAN on record</dt>
              <dd className="font-mono font-medium text-navy tabular-nums">
                {profile.panLast4 ? `••••${profile.panLast4}` : 'Not captured'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-border pb-2">
              <dt className="text-muted-foreground">Membership role</dt>
              <dd className="font-medium text-navy">{profile.membership.replaceAll('_', ' ')}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-border pb-2">
              <dt className="text-muted-foreground">Agreement signed</dt>
              <dd className="font-medium text-navy tabular-nums">
                {formatDate(profile.agreementSignedAt)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Verified at</dt>
              <dd className="font-medium text-navy tabular-nums">
                {formatDate(profile.verifiedAt)}
              </dd>
            </div>
          </dl>

          <Alert variant="info">
            New projects start as DRAFT and enter the operations review queue when submitted.
            Approval requires completed RERA details and explicit review of media items.
          </Alert>
        </CardContent>
      </Card>
    </div>
  );
}
