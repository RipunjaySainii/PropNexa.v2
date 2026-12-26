'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  BadgeCheck,
  CheckCircle2,
  Download,
  FileUp,
  Save,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { PrivacyPurposeNotice } from '@/components/privacy-purpose-notice';
import { PortalErrorState, PortalLoadingState } from '@/components/portal-states';
import { StatusBadge } from '@/components/status-badge';
import { useAuth } from '@/components/auth-provider';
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
import {
  ApiError,
  apiRequest,
  downloadApiFile,
  getAccessToken,
} from '@/lib/api-client';
import { formatBps, formatDate } from '@/lib/format';
import { fetchReference, flattenReferenceCities, type ReferenceResponse } from '@/lib/reference';
import { usePortalData } from '@/lib/use-portal-data';

interface PartnerDocument {
  id: string;
  ownerType: string;
  ownerId: string;
  docType: string;
  stateCode: string | null;
  docNumber: string | null;
  originalFilename: string;
  mimeType: string;
  sizeBytes: string;
  expiresOn: string | null;
  verificationStatus: string;
  createdAt: string;
}

interface PartnerProfileResponse {
  userId: string;
  fullName: string;
  email: string | null;
  phoneE164: string;
  partnerKind: string;
  yearsExperience: number | null;
  primaryCityId: string | null;
  reraAgentNumber: string | null;
  reraStateCode: string | null;
  reraValidUntil: string | null;
  panLast4: string | null;
  kycStatus: string;
  kycRejectionReason: string | null;
  payoutAccountHolder: string | null;
  payoutAccountLast4: string | null;
  payoutIfsc: string | null;
  hasPayoutBankDetails: boolean;
  currentTierCache: string;
  computedTier: string;
  computedRetentionBps: number;
  rollingVerifiedBookings: number;
  requiredKycDocTypes: string[];
  documents: PartnerDocument[];
}

interface UploadResponse {
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  originalFilename: string;
}

interface ProfileFormState {
  fullName: string;
  email: string;
  yearsExperience: string;
  primaryCityId: string;
  reraAgentNumber: string;
  reraStateCode: string;
  reraValidUntil: string;
  payoutAccountHolder: string;
  payoutAccountNumber: string;
  payoutIfsc: string;
}

const EMPTY_FORM: ProfileFormState = {
  fullName: '',
  email: '',
  yearsExperience: '',
  primaryCityId: '',
  reraAgentNumber: '',
  reraStateCode: '',
  reraValidUntil: '',
  payoutAccountHolder: '',
  payoutAccountNumber: '',
  payoutIfsc: '',
};

const DOC_TYPE_OPTIONS = [
  { value: 'PAN_CARD', label: 'PAN card (required)' },
  { value: 'GOVERNMENT_ID', label: 'Government ID (required)' },
  { value: 'RERA_CERTIFICATE', label: 'RERA agent certificate' },
  { value: 'OTHER', label: 'Other supporting document' },
];

const KYC_SUBMITTABLE_STATUSES = new Set(['NOT_SUBMITTED', 'NEEDS_REUPLOAD']);

export function PartnerProfileClient() {
  const { refresh } = useAuth();
  const { data: profile, error, loading, reload } =
    usePortalData<PartnerProfileResponse>('/partner/profile');
  const [reference, setReference] = useState<ReferenceResponse | null>(null);

  const [form, setForm] = useState<ProfileFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const [docType, setDocType] = useState('PAN_CARD');
  const [docNumber, setDocNumber] = useState('');
  const [docStateCode, setDocStateCode] = useState('');
  const [docExpiresOn, setDocExpiresOn] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [uploadKey, setUploadKey] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<unknown>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);

  const [submittingKyc, setSubmittingKyc] = useState(false);
  const [kycError, setKycError] = useState<unknown>(null);
  const [kycSuccess, setKycSuccess] = useState<string | null>(null);

  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<unknown>(null);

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
      fullName: profile.fullName ?? '',
      email: profile.email ?? '',
      yearsExperience:
        profile.yearsExperience === null || profile.yearsExperience === undefined
          ? ''
          : String(profile.yearsExperience),
      primaryCityId: profile.primaryCityId ?? '',
      reraAgentNumber: profile.reraAgentNumber ?? '',
      reraStateCode: profile.reraStateCode ?? '',
      reraValidUntil: profile.reraValidUntil ?? '',
      payoutAccountHolder: profile.payoutAccountHolder ?? '',
      payoutAccountNumber: '',
      payoutIfsc: profile.payoutIfsc ?? '',
    });
  }, [profile]);

  const cities = flattenReferenceCities(reference);
  const attachedDocTypes = new Set(profile?.documents.map((doc) => doc.docType) ?? []);
  const requiredDocTypes = profile?.requiredKycDocTypes ?? ['PAN_CARD', 'GOVERNMENT_ID'];
  const canSubmitKyc = profile ? KYC_SUBMITTABLE_STATUSES.has(profile.kycStatus) : false;
  const isApproved = profile?.kycStatus === 'APPROVED';

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaveError(null);
    setSaveSuccess(null);
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        fullName: form.fullName.trim(),
        email: form.email.trim() ? form.email.trim().toLowerCase() : null,
        yearsExperience:
          form.yearsExperience.trim() === '' ? null : Number.parseInt(form.yearsExperience, 10),
        primaryCityId: form.primaryCityId || null,
        reraAgentNumber: form.reraAgentNumber.trim() || null,
        reraStateCode: form.reraStateCode || null,
        reraValidUntil: form.reraValidUntil || null,
        payoutAccountHolder: form.payoutAccountHolder.trim() || null,
        payoutIfsc: form.payoutIfsc.trim().toUpperCase() || null,
      };
      if (form.payoutAccountNumber.trim()) {
        payload.payoutAccountNumber = form.payoutAccountNumber.trim();
      }
      await apiRequest<PartnerProfileResponse>('/partner/profile', {
        method: 'PATCH',
        body: payload,
      });
      setSaveSuccess('Profile saved.');
      setForm((previous) => ({ ...previous, payoutAccountNumber: '' }));
      reload();
      void refresh();
    } catch (err) {
      setSaveError(err);
    } finally {
      setSaving(false);
    }
  }

  async function handleUploadDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    setUploadError(null);
    setUploadSuccess(null);
    if (!file) {
      setUploadError(new Error('Choose a PDF, PNG, JPEG or WEBP file up to 10 MB.'));
      return;
    }
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const upload = await apiRequest<UploadResponse>('/files/upload', {
        method: 'POST',
        body: formData,
      });
      await apiRequest('/documents', {
        method: 'POST',
        body: {
          ownerType: 'USER',
          ownerId: profile.userId,
          docType,
          stateCode: docStateCode || null,
          docNumber: docNumber.trim() || null,
          storageKey: upload.storageKey,
          originalFilename: file.name,
          mimeType: upload.mimeType,
          sizeBytes: upload.sizeBytes,
          ...(docExpiresOn ? { expiresOn: docExpiresOn } : {}),
        },
      });
      setUploadSuccess(`${file.name} uploaded and registered for KYC review.`);
      setDocNumber('');
      setDocExpiresOn('');
      setFile(null);
      setUploadKey((value) => value + 1);
      reload();
    } catch (err) {
      setUploadError(err);
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmitKyc() {
    setKycError(null);
    setKycSuccess(null);
    setSubmittingKyc(true);
    try {
      await apiRequest('/partner/kyc/submit', { method: 'POST', body: {} });
      setKycSuccess('KYC submitted for review.');
      reload();
    } catch (err) {
      setKycError(err);
    } finally {
      setSubmittingKyc(false);
    }
  }

  async function handleDownload(doc: PartnerDocument) {
    setDownloadError(null);
    setDownloadingId(doc.id);
    try {
      await downloadApiFile(`/documents/${doc.id}/download`, doc.originalFilename);
    } catch (err) {
      setDownloadError(err);
    } finally {
      setDownloadingId(null);
    }
  }

  if (loading && !profile) {
    return <PortalLoadingState message="Loading partner profile…" />;
  }

  if (error && !profile) {
    return <PortalErrorState error={error} onRetry={reload} />;
  }

  if (!profile) {
    return (
      <PortalErrorState
        error={new Error('Your partner profile could not be loaded. Refresh the page to try again.')}
        onRetry={reload}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Status summary */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>{profile.fullName}</CardTitle>
              <CardDescription className="tabular-nums">
                {profile.phoneE164}
                {profile.email ? ` · ${profile.email}` : ''} · {profile.partnerKind.replaceAll('_', ' ')}
              </CardDescription>
            </div>
            <StatusBadge status={profile.kycStatus} />
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {profile.kycRejectionReason ? (
            <Alert variant="warning">
              <span className="font-medium">Review note:</span> {profile.kycRejectionReason}
            </Alert>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-border bg-background/60 p-3">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                Computed tier
              </p>
              <p className="mt-1 text-sm font-semibold text-navy tabular-nums">
                {profile.computedTier}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                Retention {formatBps(profile.computedRetentionBps)} ({profile.computedRetentionBps}{' '}
                bps)
              </p>
            </div>
            <div className="rounded-lg border border-border bg-background/60 p-3">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                Verified bookings (90 days)
              </p>
              <p className="mt-1 text-sm font-semibold text-navy tabular-nums">
                {profile.rollingVerifiedBookings}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">Tier cache: {profile.currentTierCache}</p>
            </div>
            <div className="rounded-lg border border-border bg-background/60 p-3">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                PAN on record
              </p>
              <p className="mt-1 font-mono text-sm font-semibold text-navy tabular-nums">
                {profile.panLast4 ? `••••${profile.panLast4}` : 'Not captured'}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Payout account{' '}
                {profile.payoutAccountLast4 ? `••••${profile.payoutAccountLast4}` : 'not added'}
              </p>
            </div>
          </div>

          {isApproved ? (
            <Alert variant="success">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5">
                  <BadgeCheck className="h-4 w-4" />
                  KYC approved — commercial project terms are unlocked.
                </span>
                <Link href="/partner/projects" className={buttonVariants({ variant: 'accent', size: 'sm' })}>
                  View project terms
                </Link>
              </div>
            </Alert>
          ) : (
            <Alert variant="info">
              KYC status is <span className="font-medium">{profile.kycStatus.replaceAll('_', ' ')}</span>.
              Commercial commission terms on <Link href="/partner/projects" className="font-medium text-emerald hover:underline">partner projects</Link>{' '}
              require APPROVED KYC.
            </Alert>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr] lg:items-start">
        {/* Profile form */}
        <Card>
          <CardHeader>
            <CardTitle>Profile details</CardTitle>
            <CardDescription>
              Update contact, experience, RERA agent details and payout bank information. Account
              status, KYC status and tier fields are controlled by DealKarta operations.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveProfile} className="space-y-4">
              {saveError ? <ApiErrorAlert error={saveError} /> : null}
              {saveSuccess ? <Alert variant="success">{saveSuccess}</Alert> : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="profile-fullName">Full name</Label>
                  <Input
                    id="profile-fullName"
                    value={form.fullName}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, fullName: event.target.value }))
                    }
                    required
                    minLength={2}
                    maxLength={160}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="profile-email">Email</Label>
                  <Input
                    id="profile-email"
                    type="email"
                    value={form.email}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, email: event.target.value }))
                    }
                    maxLength={320}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="profile-experience">Years of experience</Label>
                  <Input
                    id="profile-experience"
                    type="number"
                    min={0}
                    max={80}
                    value={form.yearsExperience}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, yearsExperience: event.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="profile-city">Primary city</Label>
                  <Select
                    id="profile-city"
                    value={form.primaryCityId}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, primaryCityId: event.target.value }))
                    }
                  >
                    <option value="">Not selected</option>
                    {cities.map((city) => (
                      <option key={city.id} value={city.id}>
                        {city.name} ({city.stateCode})
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="profile-rera-number">RERA agent number</Label>
                  <Input
                    id="profile-rera-number"
                    value={form.reraAgentNumber}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, reraAgentNumber: event.target.value }))
                    }
                    maxLength={140}
                    placeholder="If registered as an agent"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="profile-rera-state">RERA state</Label>
                  <Select
                    id="profile-rera-state"
                    value={form.reraStateCode}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, reraStateCode: event.target.value }))
                    }
                  >
                    <option value="">Not selected</option>
                    {reference?.states.map((state) => (
                      <option key={state.code} value={state.code}>
                        {state.name} ({state.code})
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="profile-rera-valid">RERA valid until</Label>
                  <Input
                    id="profile-rera-valid"
                    type="date"
                    value={form.reraValidUntil}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, reraValidUntil: event.target.value }))
                    }
                  />
                </div>
              </div>

              <div className="border-t border-border pt-4">
                <h3 className="text-sm font-semibold text-navy">Payout bank details</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Account numbers are encrypted at rest and only the last four digits are shown
                  after saving.
                </p>
                <div className="mt-3 grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="profile-account-holder">Account holder name</Label>
                    <Input
                      id="profile-account-holder"
                      value={form.payoutAccountHolder}
                      onChange={(event) =>
                        setForm((prev) => ({ ...prev, payoutAccountHolder: event.target.value }))
                      }
                      maxLength={160}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="profile-ifsc">IFSC code</Label>
                    <Input
                      id="profile-ifsc"
                      value={form.payoutIfsc}
                      onChange={(event) =>
                        setForm((prev) => ({ ...prev, payoutIfsc: event.target.value.toUpperCase() }))
                      }
                      maxLength={11}
                      placeholder="HDFC0001234"
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="profile-account-number">
                      Bank account number{' '}
                      <span className="font-normal text-muted-foreground">(leave blank to keep current)</span>
                    </Label>
                    <Input
                      id="profile-account-number"
                      value={form.payoutAccountNumber}
                      onChange={(event) =>
                        setForm((prev) => ({
                          ...prev,
                          payoutAccountNumber: event.target.value.replace(/[^0-9]/g, ''),
                        }))
                      }
                      maxLength={34}
                      autoComplete="off"
                      placeholder={
                        profile.payoutAccountLast4
                          ? `Current account ending ${profile.payoutAccountLast4}`
                          : 'Enter account number'
                      }
                    />
                  </div>
                </div>
              </div>

              <Button type="submit" variant="accent" disabled={saving}>
                <Save className="h-4 w-4" />
                {saving ? 'Saving…' : 'Save profile'}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* KYC */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>KYC documents</CardTitle>
              <CardDescription>
                Upload PDF, PNG, JPEG or WEBP files up to 10 MB. Required document types must be
                attached before submitting KYC.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {requiredDocTypes.map((requiredType) => {
                  const attached = attachedDocTypes.has(requiredType);
                  return (
                    <Badge key={requiredType} variant={attached ? 'emerald' : 'amber'}>
                      {attached ? (
                        <CheckCircle2 className="mr-1 h-3 w-3" />
                      ) : (
                        <ShieldAlert className="mr-1 h-3 w-3" />
                      )}
                      {requiredType.replace('_', ' ')} {attached ? 'attached' : 'missing'}
                    </Badge>
                  );
                })}
              </div>

              {downloadError ? <ApiErrorAlert error={downloadError} /> : null}
              {profile.documents.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No documents uploaded yet. Attach your PAN card and government ID to begin KYC
                  review.
                </p>
              ) : (
                <ul className="space-y-2">
                  {profile.documents.map((doc) => (
                    <li
                      key={doc.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background/40 p-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-navy">
                          {doc.docType.replaceAll('_', ' ')}
                          {doc.docNumber ? (
                            <span className="ml-2 font-mono text-xs text-muted-foreground tabular-nums">
                              {doc.docNumber}
                            </span>
                          ) : null}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {doc.originalFilename}
                          {doc.expiresOn ? ` · expires ${formatDate(doc.expiresOn)}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={doc.verificationStatus} />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={downloadingId === doc.id}
                          onClick={() => void handleDownload(doc)}
                        >
                          <Download className="h-3.5 w-3.5" />
                          {downloadingId === doc.id ? 'Downloading…' : 'Download'}
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <form
                onSubmit={handleUploadDocument}
                className="space-y-4 rounded-xl border border-border bg-background/40 p-4"
              >
                <h3 className="flex items-center gap-2 text-sm font-semibold text-navy">
                  <FileUp className="h-4 w-4 text-emerald" />
                  Upload a document
                </h3>
                <PrivacyPurposeNotice purpose="KYC documents, PAN details and payout information are used only to verify identity, meet compliance obligations and process commission payouts. Access is restricted to authorised operations reviewers." />
                {uploadError ? <ApiErrorAlert error={uploadError} /> : null}
                {uploadSuccess ? <Alert variant="success">{uploadSuccess}</Alert> : null}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="kyc-doc-type">Document type</Label>
                    <Select
                      id="kyc-doc-type"
                      value={docType}
                      onChange={(event) => setDocType(event.target.value)}
                    >
                      {DOC_TYPE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="kyc-doc-number">Document number (optional)</Label>
                    <Input
                      id="kyc-doc-number"
                      value={docNumber}
                      onChange={(event) => setDocNumber(event.target.value)}
                      maxLength={140}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="kyc-doc-state">State (optional)</Label>
                    <Select
                      id="kyc-doc-state"
                      value={docStateCode}
                      onChange={(event) => setDocStateCode(event.target.value)}
                    >
                      <option value="">Not state-specific</option>
                      {reference?.states.map((state) => (
                        <option key={state.code} value={state.code}>
                          {state.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="kyc-doc-expiry">Expiry date (optional)</Label>
                    <Input
                      id="kyc-doc-expiry"
                      type="date"
                      value={docExpiresOn}
                      onChange={(event) => setDocExpiresOn(event.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="kyc-file">File</Label>
                    <Input
                      key={uploadKey}
                      id="kyc-file"
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
                      onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                      required
                    />
                  </div>
                </div>
                <Button type="submit" variant="accent" disabled={uploading}>
                  <Upload className="h-4 w-4" />
                  {uploading ? 'Uploading…' : 'Upload document'}
                </Button>
              </form>

              <div className="border-t border-border pt-4">
                {kycError ? <ApiErrorAlert error={kycError} /> : null}
                {kycSuccess ? <Alert variant="success">{kycSuccess}</Alert> : null}
                {canSubmitKyc ? (
                  <div className="space-y-2">
                    <Button
                      type="button"
                      variant="accent"
                      disabled={submittingKyc}
                      onClick={() => void handleSubmitKyc()}
                    >
                      <BadgeCheck className="h-4 w-4" />
                      {submittingKyc ? 'Submitting…' : 'Submit KYC for review'}
                    </Button>
                    <p className="text-xs text-muted-foreground">
                      Once submitted, KYC moves to PENDING_REVIEW. Re-submission is available only
                      if operations requests re-upload.
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    KYC submission is available when status is NOT_SUBMITTED or NEEDS_REUPLOAD.
                  </p>
                )}
              </div>
            </CardContent>
          </Card>

          {getAccessToken() ? null : (
            <Alert variant="warning">Your session may have expired. Sign in again to continue.</Alert>
          )}
        </div>
      </div>
    </div>
  );
}
