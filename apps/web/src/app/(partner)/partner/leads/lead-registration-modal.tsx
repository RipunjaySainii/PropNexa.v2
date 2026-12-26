'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Lock, ShieldCheck, X } from 'lucide-react';
import type {
  CommissionRoute,
  ConsentLanguage,
  ConsentOtpResponse,
} from '@propnexa/shared';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { PrivacyPurposeNotice } from '@/components/privacy-purpose-notice';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { apiRequest } from '@/lib/api-client';
import { formatBps, formatDateTime } from '@/lib/format';
import type { PartnerProject } from '@/lib/lead-types';

interface LeadRegistrationModalProps {
  projects: PartnerProject[];
  initialProjectId?: string;
  initialRoute?: CommissionRoute;
  onClose: () => void;
  onCreated: (lead: { id: string; leadCode: string }) => void;
}

export function LeadRegistrationModal({
  projects,
  initialProjectId,
  initialRoute,
  onClose,
  onCreated,
}: LeadRegistrationModalProps) {
  const eligibleProjects = projects.filter((project) => project.commissionMandates.length > 0);

  const resolveProject = (projectId?: string) =>
    eligibleProjects.find((project) => project.id === projectId) ?? eligibleProjects[0] ?? null;

  const resolveRoute = (
    project: PartnerProject | null,
    preferred?: CommissionRoute,
  ): CommissionRoute => {
    if (!project) return preferred ?? 'PLATFORM';
    if (preferred && project.commissionMandates.some((mandate) => mandate.route === preferred)) {
      return preferred;
    }
    return project.commissionMandates[0]?.route ?? 'PLATFORM';
  };

  const initialProject = resolveProject(initialProjectId);
  const [projectId, setProjectId] = useState(initialProject?.id ?? '');
  const [route, setRoute] = useState<CommissionRoute>(
    resolveRoute(initialProject, initialRoute),
  );
  const [buyerFullName, setBuyerFullName] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [buyerEmail, setBuyerEmail] = useState('');
  const [buyerNotes, setBuyerNotes] = useState('');
  const [consentLanguage, setConsentLanguage] = useState<ConsentLanguage>('en');
  const [step, setStep] = useState<'details' | 'otp'>('details');
  const [challenge, setChallenge] = useState<ConsentOtpResponse | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [sending, setSending] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const selectedProject = resolveProject(projectId);
  const selectedMandate =
    selectedProject?.commissionMandates.find((mandate) => mandate.route === route) ?? null;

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

  function resetChallenge() {
    setChallenge(null);
    setOtpCode('');
    setStep('details');
    setError(null);
    setLocalError(null);
  }

  function handleProjectChange(nextProjectId: string) {
    setProjectId(nextProjectId);
    const nextProject = resolveProject(nextProjectId);
    setRoute(
      resolveRoute(
        nextProject,
        nextProject?.id === initialProject?.id ? initialRoute : undefined,
      ),
    );
    resetChallenge();
  }

  function handleRouteChange(nextRoute: CommissionRoute) {
    setRoute(nextRoute);
    if (step !== 'details') resetChallenge();
  }

  async function sendOtp() {
    setError(null);
    setLocalError(null);
    if (!selectedProject) {
      setLocalError('Select a live project with an active commission mandate.');
      return;
    }
    if (!selectedMandate) {
      setLocalError('Select an active commission route for the project.');
      return;
    }
    if (buyerFullName.trim().length < 2) {
      setLocalError('Enter the buyer full name.');
      return;
    }
    if (!buyerPhone.trim()) {
      setLocalError('Enter the buyer phone number (10-digit Indian mobile or E.164).');
      return;
    }
    setSending(true);
    try {
      const response = await apiRequest<ConsentOtpResponse>('/partner/leads/consent-otp', {
        method: 'POST',
        body: {
          projectId: selectedProject.id,
          buyerPhone: buyerPhone.trim(),
          consentLanguage,
        },
      });
      setChallenge(response);
      setOtpCode('');
      setStep('otp');
    } catch (err) {
      setError(err);
    } finally {
      setSending(false);
    }
  }

  function handleSendOtpSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendOtp();
  }

  async function handleRegisterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLocalError(null);
    if (!selectedProject || !selectedMandate) {
      setLocalError('Select a live project and active commission route.');
      return;
    }
    if (!challenge) {
      setLocalError('Request a buyer consent OTP before registering the lead.');
      return;
    }
    if (!/^[0-9]{6}$/.test(otpCode.trim())) {
      setLocalError('Enter the 6-digit consent OTP sent to the buyer.');
      return;
    }
    const email = buyerEmail.trim();
    const notes = buyerNotes.trim();
    setSubmitting(true);
    try {
      const created = await apiRequest<{ id: string; leadCode: string }>('/partner/leads', {
        method: 'POST',
        body: {
          projectId: selectedProject.id,
          commissionRoute: route,
          buyerFullName: buyerFullName.trim(),
          buyerPhone: buyerPhone.trim(),
          ...(email ? { buyerEmail: email } : {}),
          ...(notes ? { buyerNotes: notes } : {}),
          consentChallengeId: challenge.challengeId,
          consentOtpCode: otpCode.trim(),
        },
      });
      onCreated(created);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-navy/50 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lead-registration-title"
    >
      <div className="flex max-h-[94vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-6">
          <div>
            <h2 id="lead-registration-title" className="text-lg font-semibold text-navy">
              Register buyer lead
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Verify the buyer&apos;s consent by OTP before submitting. Terms lock at submission.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close registration dialog"
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-background hover:text-navy"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {error ? (
            <div className="mb-4">
              <ApiErrorAlert error={error} />
            </div>
          ) : null}
          {localError ? (
            <div className="mb-4">
              <Alert variant="error">{localError}</Alert>
            </div>
          ) : null}

          {eligibleProjects.length === 0 ? (
            <Alert variant="warning">
              No live project with an active commission mandate is available for lead registration.
            </Alert>
          ) : step === 'details' ? (
            <form onSubmit={handleSendOtpSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="lead-project">Project</Label>
                <Select
                  id="lead-project"
                  value={projectId}
                  onChange={(event) => handleProjectChange(event.target.value)}
                >
                  {eligibleProjects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.title} · {project.builderBrandName}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="lead-route">Commission route</Label>
                <Select
                  id="lead-route"
                  value={route}
                  onChange={(event) => handleRouteChange(event.target.value as CommissionRoute)}
                >
                  {(selectedProject?.commissionMandates ?? []).map((mandate) => (
                    <option key={mandate.id} value={mandate.route}>
                      {mandate.route} · {formatBps(mandate.builderCommissionBps)} builder commission
                    </option>
                  ))}
                </Select>
              </div>

              {selectedMandate ? (
                <div className="rounded-xl border border-emerald/20 bg-emerald/5 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={selectedMandate.route === 'DIRECT' ? 'amber' : 'emerald'}>
                      {selectedMandate.route}
                    </Badge>
                    <span className="text-xs font-medium text-navy tabular-nums">
                      Mandate v{selectedMandate.versionNumber}
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {formatBps(selectedMandate.builderCommissionBps)} (
                      {selectedMandate.builderCommissionBps} bps)
                    </span>
                  </div>
                  <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                    <div>
                      <dt className="text-muted-foreground">Builder SLA</dt>
                      <dd className="font-medium text-navy tabular-nums">
                        {selectedMandate.builderSlaHours} hours
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Lead protection</dt>
                      <dd className="font-medium text-navy tabular-nums">
                        {selectedMandate.leadProtectionDays} days
                      </dd>
                    </div>
                  </dl>
                  <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
                    <Lock className="mt-0.5 h-3 w-3 shrink-0" />
                    These terms are snapshotted and locked when the lead is submitted. Later
                    mandate versions never change this lead.
                  </p>
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="lead-buyer-name">Buyer full name</Label>
                  <Input
                    id="lead-buyer-name"
                    value={buyerFullName}
                    onChange={(event) => setBuyerFullName(event.target.value)}
                    placeholder="Amit Verma"
                    autoComplete="off"
                    maxLength={160}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="lead-buyer-phone">Buyer phone</Label>
                  <Input
                    id="lead-buyer-phone"
                    type="tel"
                    inputMode="tel"
                    value={buyerPhone}
                    onChange={(event) => setBuyerPhone(event.target.value)}
                    placeholder="9876543210 or +919876543210"
                    autoComplete="off"
                  />
                  <PrivacyPurposeNotice purpose="The buyer's phone number is normalized and used only to send the consent OTP and register this lead." />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="lead-consent-language">Consent notice language</Label>
                  <Select
                    id="lead-consent-language"
                    value={consentLanguage}
                    onChange={(event) =>
                      setConsentLanguage(event.target.value as ConsentLanguage)
                    }
                  >
                    <option value="en">English</option>
                    <option value="hi">हिन्दी (Hindi)</option>
                  </Select>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="lead-buyer-email">Buyer email (optional)</Label>
                  <Input
                    id="lead-buyer-email"
                    type="email"
                    value={buyerEmail}
                    onChange={(event) => setBuyerEmail(event.target.value)}
                    placeholder="amit@example.com"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="lead-buyer-notes">Buyer notes (optional)</Label>
                  <Textarea
                    id="lead-buyer-notes"
                    value={buyerNotes}
                    onChange={(event) => setBuyerNotes(event.target.value)}
                    placeholder="Interested in 3 BHK high floor"
                    maxLength={2000}
                    className="min-h-20"
                  />
                </div>
              </div>

              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Local development uses the console OTP stub: the 6-digit consent OTP is printed in
                the API server console logs instead of sending a real SMS.
              </p>

              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" onClick={onClose}>
                  Cancel
                </Button>
                <Button type="submit" variant="accent" disabled={sending || !selectedMandate}>
                  <ShieldCheck className="h-4 w-4" />
                  {sending ? 'Sending consent OTP…' : 'Send buyer consent OTP'}
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              <div className="rounded-lg border border-border bg-background/60 p-3 text-xs">
                <p className="font-medium text-navy">
                  {selectedProject?.title} · {route}
                </p>
                <p className="mt-0.5 text-muted-foreground">
                  {buyerFullName.trim()} · {buyerPhone.trim()} ·{' '}
                  {consentLanguage === 'hi' ? 'Hindi notice' : 'English notice'}
                </p>
              </div>

              {challenge ? (
                <div className="space-y-2 rounded-xl border border-navy/10 bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-navy">
                      <ShieldCheck className="h-4 w-4 text-emerald" />
                      DPDP buyer consent notice
                    </p>
                    <Badge variant="outline" className="tabular-nums">
                      {challenge.consentVersion}
                    </Badge>
                  </div>
                  <p className="max-h-40 overflow-y-auto whitespace-pre-line rounded-md border border-border bg-background/50 p-2.5 text-[11px] leading-relaxed text-navy">
                    {challenge.purposeTextSnapshot}
                  </p>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    OTP expires {formatDateTime(challenge.expiresAt)} · Requested for{' '}
                    {buyerPhone.trim()}
                  </p>
                </div>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="lead-consent-otp">Buyer consent OTP (6 digits)</Label>
                <Input
                  id="lead-consent-otp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]*"
                  maxLength={6}
                  value={otpCode}
                  onChange={(event) => setOtpCode(event.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="123456"
                  className="tracking-[0.35em] tabular-nums"
                />
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Local development uses the console OTP stub — check the API server console for
                  the latest 6-digit code. The OTP is verified and consumed atomically when you
                  register the lead.
                </p>
                <PrivacyPurposeNotice purpose="The consent OTP verifies the buyer's notice acknowledgement and is used only for this lead registration." />
              </div>

              <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={resetChallenge}
                  disabled={submitting}
                  className="sm:px-0"
                >
                  Edit details
                </Button>
                <div className="flex flex-col-reverse gap-2 sm:flex-row">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void sendOtp()}
                    disabled={sending || submitting}
                  >
                    {sending ? 'Sending…' : 'Send new code'}
                  </Button>
                  <Button type="submit" variant="accent" disabled={submitting}>
                    {submitting ? 'Registering lead…' : 'Verify OTP & register lead'}
                  </Button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
