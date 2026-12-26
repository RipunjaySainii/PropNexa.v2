'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, MapPin } from 'lucide-react';
import {
  emailSchema,
  type AuthTokenResponse,
  type LoginResponse,
  type MfaChallengeResponse,
  type RegisterPartnerInput,
  type RegisterPartnerResponse,
  type SendEmailOtpResponse,
} from '@propnexa/shared';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { AuthErrorAlert } from '@/components/auth-error-alert';
import { PrivacyPurposeNotice } from '@/components/privacy-purpose-notice';
import { useAuth } from '@/components/auth-provider';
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
import { apiRequest } from '@/lib/api-client';
import { BRAND_LOGO_ALT } from '@/lib/brand';
import {
  formatOtpCountdown,
  OTP_RESEND_COOLDOWN_SECONDS,
  useNow,
} from '@/lib/otp-countdown';

interface ReferenceCity {
  id: string;
  slug: string;
  name: string;
  stateCode: string;
  isHub: boolean;
}

interface ReferenceRegion {
  id: string;
  slug: string;
  name: string;
  cities: ReferenceCity[];
}

interface ReferenceResponse {
  regions: ReferenceRegion[];
  states: Array<{ code: string; name: string }>;
  propertyCategories: Array<{ id: string; slug: string; name: string }>;
  languages: Array<{ code: string; name: string }>;
}

const PARTNER_KIND_OPTIONS = [
  { value: 'FREELANCER', label: 'Freelancer' },
  { value: 'CONSULTANT', label: 'Property Consultant' },
  { value: 'DEALER_ADMIN', label: 'Dealer / Agency Admin' },
] as const;

type PartnerKindValue = (typeof PARTNER_KIND_OPTIONS)[number]['value'];

interface RegistrationFormState {
  fullName: string;
  phone: string;
  email: string;
  password: string;
  partnerKind: PartnerKindValue;
  primaryCityId: string;
}

const INITIAL_FORM: RegistrationFormState = {
  fullName: '',
  phone: '',
  email: '',
  password: '',
  partnerKind: 'CONSULTANT',
  primaryCityId: '',
};

export default function RegisterPage() {
  const router = useRouter();
  const { applySession } = useAuth();

  const [reference, setReference] = useState<ReferenceResponse | null>(null);
  const [referenceLoading, setReferenceLoading] = useState(true);
  const [referenceError, setReferenceError] = useState<unknown>(null);
  const [referenceAttempt, setReferenceAttempt] = useState(0);

  const [form, setForm] = useState<RegistrationFormState>(INITIAL_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const [pendingRegistration, setPendingRegistration] =
    useState<RegisterPartnerResponse | null>(null);
  const [registeredEmail, setRegisteredEmail] = useState('');
  const [otpExpiresAt, setOtpExpiresAt] = useState<string | null>(null);
  const [resendAvailableAt, setResendAvailableAt] = useState<number | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const now = useNow(Boolean(pendingRegistration));
  const expiryRemainingSeconds = otpExpiresAt
    ? Math.max(0, Math.ceil((new Date(otpExpiresAt).getTime() - now) / 1000))
    : 0;
  const resendRemainingSeconds = resendAvailableAt
    ? Math.max(0, Math.ceil((resendAvailableAt - now) / 1000))
    : 0;
  const codeExpired = Boolean(otpExpiresAt) && expiryRemainingSeconds <= 0;

  useEffect(() => {
    let active = true;
    setReferenceLoading(true);
    setReferenceError(null);
    apiRequest<ReferenceResponse>('/public/reference', { skipAuth: true })
      .then((data) => {
        if (!active) return;
        setReference(data);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setReferenceError(err);
      })
      .finally(() => {
        if (!active) return;
        setReferenceLoading(false);
      });
    return () => {
      active = false;
    };
  }, [referenceAttempt]);

  useEffect(() => {
    if (!reference) return;
    const cities = reference.regions.flatMap((region) => region.cities);
    if (cities.length === 0) return;
    const preferred =
      cities.find((city) => city.slug === 'gurugram') ??
      cities.find((city) => city.isHub) ??
      cities[0];
    setForm((previous) =>
      previous.primaryCityId ? previous : { ...previous, primaryCityId: preferred.id },
    );
  }, [reference]);

  const totalCities =
    reference?.regions.reduce((sum, region) => sum + region.cities.length, 0) ?? 0;

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const parsedEmail = emailSchema.safeParse(form.email);
    if (!parsedEmail.success) {
      setError(new Error(parsedEmail.error.issues[0]?.message ?? 'Enter a valid email address.'));
      return;
    }
    setSubmitting(true);
    try {
      const email = parsedEmail.data;
      const payload: RegisterPartnerInput = {
        fullName: form.fullName.trim(),
        phone: form.phone.trim(),
        email,
        password: form.password,
        partnerKind: form.partnerKind,
        primaryCityId: form.primaryCityId,
      };
      const response = await apiRequest<RegisterPartnerResponse>('/auth/register/partner', {
        method: 'POST',
        body: payload,
        skipAuth: true,
      });
      setPendingRegistration(response);
      setRegisteredEmail(email);
      setOtpExpiresAt(response.otp.expiresAt);
      setResendAvailableAt(Date.now() + OTP_RESEND_COOLDOWN_SECONDS * 1000);
      setOtpCode('');
      setNotice(`We sent a 6-digit signup code to ${response.maskedEmail}.`);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pendingRegistration || !registeredEmail) return;
    setError(null);
    setNotice(null);
    setVerifying(true);
    try {
      const result = await apiRequest<LoginResponse>('/auth/otp/verify', {
        method: 'POST',
        body: {
          channel: 'EMAIL',
          email: registeredEmail,
          purpose: 'SIGNUP',
          code: otpCode,
        },
        skipAuth: true,
      });
      if ('mfaRequired' in result) {
        const mfa = result as MfaChallengeResponse;
        sessionStorage.setItem('pnx_temp_mfa_token', mfa.tempMfaToken);
        sessionStorage.setItem(
          'pnx_mfa_enrollment_required',
          mfa.mfaEnrollmentRequired ? 'true' : 'false',
        );
        router.push('/admin/mfa');
        return;
      }
      applySession(result as AuthTokenResponse);
      router.push('/');
    } catch (err) {
      setError(err);
    } finally {
      setVerifying(false);
    }
  }

  async function handleResendOtp() {
    if (!pendingRegistration || !registeredEmail) return;
    setError(null);
    setNotice(null);
    setResending(true);
    try {
      const response = await apiRequest<SendEmailOtpResponse>('/auth/otp/send', {
        method: 'POST',
        body: { channel: 'EMAIL', email: registeredEmail, purpose: 'SIGNUP' },
        skipAuth: true,
      });
      setOtpExpiresAt(response.expiresAt);
      setResendAvailableAt(Date.now() + OTP_RESEND_COOLDOWN_SECONDS * 1000);
      setOtpCode('');
      setNotice(`A new 6-digit code was sent to ${response.maskedEmail}.`);
    } catch (err) {
      setError(err);
    } finally {
      setResending(false);
    }
  }

  function resetToForm() {
    setPendingRegistration(null);
    setRegisteredEmail('');
    setOtpExpiresAt(null);
    setResendAvailableAt(null);
    setOtpCode('');
    setError(null);
    setNotice(null);
  }

  if (pendingRegistration) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-10 sm:px-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-navy sm:text-3xl">
            Verify your email
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Enter the 6-digit signup code sent to{' '}
            <span className="break-all font-mono font-medium text-navy tabular-nums">
              {pendingRegistration.maskedEmail}
            </span>
            .
          </p>
        </div>

        <Card>
          <CardHeader>
            <Image
              src="/brand/dealkarta-logo-full.png"
              alt={BRAND_LOGO_ALT}
              width={160}
              height={120}
              loading="eager"
              className="h-auto w-[160px] object-contain"
            />
            <CardTitle>Email verification code</CardTitle>
            <CardDescription>
              Codes expire after{' '}
              <span className="tabular-nums">10</span> minutes and allow up to{' '}
              <span className="tabular-nums">5</span> verification attempts.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleVerifyOtp} className="flex flex-col gap-4">
              {notice ? <Alert variant="success">{notice}</Alert> : null}
              {error ? <AuthErrorAlert error={error} /> : null}

              {codeExpired ? (
                <Alert variant="warning">
                  This code has expired. Request a new code to continue.
                </Alert>
              ) : otpExpiresAt ? (
                <p className="text-xs text-muted-foreground">
                  Code expires in{' '}
                  <span className="font-mono font-medium text-navy tabular-nums">
                    {formatOtpCountdown(expiryRemainingSeconds)}
                  </span>
                  .
                </p>
              ) : null}

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="otp-code">6-digit code</Label>
                <Input
                  id="otp-code"
                  name="otpCode"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  placeholder="000000"
                  required
                  value={otpCode}
                  onChange={(event) =>
                    setOtpCode(event.target.value.replace(/[^0-9]/g, '').slice(0, 6))
                  }
                  className="text-center font-mono text-lg tracking-[0.4em] tabular-nums"
                />
                <PrivacyPurposeNotice
                  purpose="This one-time code verifies your email address and completes partner account activation."
                  className="mt-1"
                />
              </div>

              <Button
                type="submit"
                variant="accent"
                disabled={verifying || otpCode.length !== 6}
                className="w-full"
              >
                {verifying ? 'Verifying…' : 'Verify and activate account'}
              </Button>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="tabular-nums"
                  disabled={resending || resendRemainingSeconds > 0}
                  onClick={() => void handleResendOtp()}
                >
                  {resending
                    ? 'Sending…'
                    : resendRemainingSeconds > 0
                      ? `Resend in ${formatOtpCountdown(resendRemainingSeconds)}`
                      : 'Resend code'}
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={resetToForm}>
                  <ArrowLeft className="h-4 w-4" />
                  Use different details
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <p className="text-sm text-muted-foreground">
          Already verified?{' '}
          <Link href="/login" className="font-medium text-emerald underline-offset-4 hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 py-10 sm:px-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-navy sm:text-3xl">
          Register as a partner
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Create a freelancer, consultant or dealer account. Your role is assigned by the
          server from your partner type.
        </p>
      </div>

      <Card>
        <CardHeader>
          <Image
            src="/brand/dealkarta-logo-full.png"
            alt={BRAND_LOGO_ALT}
            width={160}
            height={120}
            loading="eager"
            className="h-auto w-[160px] object-contain"
          />
          <CardTitle>Partner details</CardTitle>
          <CardDescription>
            All fields are required. We&apos;ll email you a 6-digit code to verify your account.
            Phone numbers use E.164 format.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {referenceLoading ? (
            <div className="flex flex-col gap-3" aria-busy="true">
              <p className="text-sm text-muted-foreground">Loading cities and reference data…</p>
              <div className="h-10 w-full animate-pulse rounded-md bg-background" />
              <div className="h-10 w-full animate-pulse rounded-md bg-background" />
            </div>
          ) : referenceError ? (
            <div className="flex flex-col gap-3">
              <ApiErrorAlert error={referenceError} />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setReferenceAttempt((attempt) => attempt + 1)}
              >
                Retry loading reference data
              </Button>
            </div>
          ) : totalCities === 0 ? (
            <Alert variant="warning">
              No active cities are configured yet. Run the seed script before registering.
            </Alert>
          ) : reference ? (
            <form onSubmit={handleRegister} className="flex flex-col gap-4">
              {error ? <AuthErrorAlert error={error} /> : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <Label htmlFor="fullName">Full name</Label>
                  <Input
                    id="fullName"
                    name="fullName"
                    autoComplete="name"
                    placeholder="Your full name"
                    required
                    minLength={2}
                    maxLength={160}
                    value={form.fullName}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, fullName: event.target.value }))
                    }
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="phone">Phone number</Label>
                  <Input
                    id="phone"
                    name="phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="+919900000021"
                    pattern="\+[1-9][0-9]{7,14}"
                    title="Use E.164 format, for example +919900000021"
                    required
                    maxLength={16}
                    value={form.phone}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, phone: event.target.value }))
                    }
                  />
                  <PrivacyPurposeNotice purpose="We use your phone number to create your partner account and to support sign-in and optional phone OTP delivery." />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="name@example.com"
                    required
                    maxLength={320}
                    value={form.email}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, email: event.target.value }))
                    }
                  />
                  <PrivacyPurposeNotice purpose="We use your email address to verify your partner account and to send secure sign-in codes." />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="password">Password</Label>
                  <Input
                    id="password"
                    name="password"
                    type="password"
                    autoComplete="new-password"
                    placeholder="At least 8 characters"
                    required
                    minLength={8}
                    maxLength={128}
                    value={form.password}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, password: event.target.value }))
                    }
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="partnerKind">Partner type</Label>
                  <Select
                    id="partnerKind"
                    name="partnerKind"
                    required
                    value={form.partnerKind}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        partnerKind: event.target.value as PartnerKindValue,
                      }))
                    }
                  >
                    {PARTNER_KIND_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <Label htmlFor="primaryCityId">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-emerald" />
                      Primary city
                    </span>
                  </Label>
                  <Select
                    id="primaryCityId"
                    name="primaryCityId"
                    required
                    value={form.primaryCityId}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, primaryCityId: event.target.value }))
                    }
                  >
                    <option value="" disabled>
                      Select your primary city
                    </option>
                    {reference.regions.map((region) => (
                      <optgroup key={region.id} label={region.name}>
                        {region.cities.map((city) => (
                          <option key={city.id} value={city.id}>
                            {city.name} ({city.stateCode}){city.isHub ? ' · Hub' : ''}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Cities are loaded from the live reference dataset (
                    <span className="tabular-nums">{totalCities}</span> active).
                  </p>
                </div>
              </div>

              <Alert variant="info">
                After email OTP verification your account becomes active. KYC review is performed
                by DealKarta operations; seeded or new partner accounts start as{' '}
                <span className="font-mono text-xs">NOT_SUBMITTED</span>.
              </Alert>

              <Button type="submit" variant="accent" disabled={submitting} className="w-full">
                {submitting ? 'Creating account…' : 'Create account and send email code'}
              </Button>
            </form>
          ) : null}
        </CardContent>
      </Card>

      <p className="text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link href="/login" className="font-medium text-emerald underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
