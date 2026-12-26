'use client';

import { useState, type FormEvent } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import {
  emailSchema,
  maskEmailAddress,
  type LoginResponse,
  type SendEmailOtpResponse,
} from '@propnexa/shared';
import { AuthErrorAlert } from '@/components/auth-error-alert';
import { PrivacyPurposeNotice } from '@/components/privacy-purpose-notice';
import { useAuth } from '@/components/auth-provider';
import { SessionPanel } from '@/components/session-panel';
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
import { ApiError, apiRequest } from '@/lib/api-client';
import { BRAND_LOGO_ALT } from '@/lib/brand';
import {
  formatOtpCountdown,
  OTP_RESEND_COOLDOWN_SECONDS,
  useNow,
} from '@/lib/otp-countdown';
import { cn } from '@/lib/utils';

type LoginTab = 'password' | 'email';
type EmailStep = 'request' | 'verify';

interface StartEmailVerificationOptions {
  resend?: boolean;
  verificationRequired?: boolean;
  maskedFallback?: string;
}

export default function LoginPage() {
  const router = useRouter();
  const { user, isLoading, login, applySession } = useAuth();

  const [activeTab, setActiveTab] = useState<LoginTab>('password');

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<unknown>(null);
  const [passwordSubmitting, setPasswordSubmitting] = useState(false);

  const [emailInput, setEmailInput] = useState('');
  const [emailStep, setEmailStep] = useState<EmailStep>('request');
  const [pendingEmail, setPendingEmail] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [otpExpiresAt, setOtpExpiresAt] = useState<string | null>(null);
  const [resendAvailableAt, setResendAvailableAt] = useState<number | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [emailError, setEmailError] = useState<unknown>(null);
  const [emailNotice, setEmailNotice] = useState<string | null>(null);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [resendingOtp, setResendingOtp] = useState(false);

  const now = useNow(activeTab === 'email' && emailStep === 'verify');
  const expiryRemainingSeconds = otpExpiresAt
    ? Math.max(0, Math.ceil((new Date(otpExpiresAt).getTime() - now) / 1000))
    : 0;
  const resendRemainingSeconds = resendAvailableAt
    ? Math.max(0, Math.ceil((resendAvailableAt - now) / 1000))
    : 0;
  const codeExpired = Boolean(otpExpiresAt) && expiryRemainingSeconds <= 0;

  function routeAfterAuth(result: LoginResponse, sessionAlreadyApplied: boolean) {
    if ('mfaRequired' in result) {
      sessionStorage.setItem('pnx_temp_mfa_token', result.tempMfaToken);
      sessionStorage.setItem(
        'pnx_mfa_enrollment_required',
        result.mfaEnrollmentRequired ? 'true' : 'false',
      );
      router.push('/admin/mfa');
      return;
    }
    if (!sessionAlreadyApplied) {
      applySession(result);
    }
    router.push('/');
  }

  async function startEmailVerification(
    emailValue: string,
    options: StartEmailVerificationOptions = {},
  ) {
    const parsedEmail = emailSchema.safeParse(emailValue);
    if (!parsedEmail.success) {
      setEmailError(
        new ApiError(
          400,
          'VALIDATION_ERROR',
          parsedEmail.error.issues[0]?.message ?? 'Enter a valid email address.',
          { field: 'email' },
        ),
      );
      return;
    }
    const normalized = parsedEmail.data;
    if (options.resend) {
      setResendingOtp(true);
    } else {
      setSendingOtp(true);
      setOtpCode('');
      setOtpExpiresAt(null);
      setResendAvailableAt(null);
    }
    setPendingEmail(normalized);
    setEmailInput(normalized);
    setMaskedEmail(options.maskedFallback || maskEmailAddress(normalized));
    setEmailStep('verify');
    setEmailError(null);
    setEmailNotice(null);

    try {
      const response = await apiRequest<SendEmailOtpResponse>('/auth/otp/send', {
        method: 'POST',
        body: { channel: 'EMAIL', email: normalized, purpose: 'LOGIN' },
        skipAuth: true,
      });
      setMaskedEmail(response.maskedEmail);
      setOtpExpiresAt(response.expiresAt);
      setResendAvailableAt(Date.now() + OTP_RESEND_COOLDOWN_SECONDS * 1000);
      if (options.resend) {
        setOtpCode('');
        setEmailNotice(`A new 6-digit code was sent to ${response.maskedEmail}.`);
      } else if (options.verificationRequired) {
        setEmailNotice(
          `Your email isn't verified yet. We sent a 6-digit verification code to ${response.maskedEmail}.`,
        );
      } else {
        setEmailNotice(`We sent a 6-digit sign-in code to ${response.maskedEmail}.`);
      }
    } catch (err) {
      setEmailError(err);
    } finally {
      setSendingOtp(false);
      setResendingOtp(false);
    }
  }

  async function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError(null);
    setPasswordSubmitting(true);
    try {
      const normalizedIdentifier = identifier.includes('@')
        ? emailSchema.safeParse(identifier)
        : null;
      const loginIdentifier =
        normalizedIdentifier?.success ? normalizedIdentifier.data : identifier.trim();
      const result = await login({ identifier: loginIdentifier, password });
      routeAfterAuth(result, true);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_VERIFICATION_REQUIRED') {
        const detailsEmail = typeof err.details.email === 'string' ? err.details.email : '';
        const detailsMasked =
          typeof err.details.maskedEmail === 'string' ? err.details.maskedEmail : '';
        const fallbackEmail = identifier.includes('@') ? identifier : '';
        const targetEmail = (detailsEmail || fallbackEmail).trim().toLowerCase();
        if (targetEmail) {
          setPasswordError(null);
          setActiveTab('email');
          await startEmailVerification(targetEmail, {
            maskedFallback: detailsMasked,
            verificationRequired: true,
          });
          return;
        }
      }
      setPasswordError(err);
    } finally {
      setPasswordSubmitting(false);
    }
  }

  async function handleRequestEmailOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await startEmailVerification(emailInput);
  }

  async function handleResendEmailOtp() {
    if (!pendingEmail || sendingOtp || resendingOtp) return;
    await startEmailVerification(pendingEmail, { resend: true });
  }

  async function handleVerifyEmailOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pendingEmail) return;
    setEmailError(null);
    setVerifyingOtp(true);
    try {
      const result = await apiRequest<LoginResponse>('/auth/otp/verify', {
        method: 'POST',
        body: {
          channel: 'EMAIL',
          email: pendingEmail,
          purpose: 'LOGIN',
          code: otpCode,
        },
        skipAuth: true,
      });
      routeAfterAuth(result, false);
    } catch (err) {
      setEmailError(err);
    } finally {
      setVerifyingOtp(false);
    }
  }

  function handleTabChange(tab: LoginTab) {
    if (tab === activeTab) return;
    setActiveTab(tab);
    setPasswordError(null);
    setEmailError(null);
  }

  function resetEmailVerification() {
    setEmailStep('request');
    setPendingEmail('');
    setMaskedEmail('');
    setOtpExpiresAt(null);
    setResendAvailableAt(null);
    setOtpCode('');
    setEmailError(null);
    setEmailNotice(null);
  }

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-12 sm:px-6">
        <Card aria-busy="true">
          <CardHeader>
            <CardTitle>Checking your session</CardTitle>
            <CardDescription>Restoring your secure refresh session…</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-2 w-2/3 animate-pulse rounded-full bg-border" />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (user) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-10 sm:px-6">
        <div className="mb-5">
          <h1 className="text-2xl font-semibold tracking-tight text-navy">You are signed in</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Continue to the home shell or sign out to switch accounts.
          </p>
        </div>
        <SessionPanel />
        <div className="mt-4">
          <Link
            href="/"
            className="text-sm font-medium text-emerald underline-offset-4 hover:underline"
          >
            Back to home
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-10 sm:px-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-navy sm:text-3xl">
          Sign in to DealKarta
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Use your password or a one-time code sent to your registered email address.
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
          <CardTitle>Secure sign in</CardTitle>
          <CardDescription>
            Admin accounts always complete TOTP verification, whether signing in with a password
            or an email OTP.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div
            role="tablist"
            aria-label="Sign-in method"
            className="mb-4 grid grid-cols-2 gap-1 rounded-lg border border-border bg-background p-1"
          >
            <button
              type="button"
              role="tab"
              id="login-tab-password"
              aria-selected={activeTab === 'password'}
              aria-controls="login-panel-password"
              onClick={() => handleTabChange('password')}
              className={cn(
                'inline-flex h-9 items-center justify-center rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                activeTab === 'password'
                  ? 'bg-white text-navy shadow-sm'
                  : 'text-muted-foreground hover:text-navy',
              )}
            >
              Password
            </button>
            <button
              type="button"
              role="tab"
              id="login-tab-email"
              aria-selected={activeTab === 'email'}
              aria-controls="login-panel-email"
              onClick={() => handleTabChange('email')}
              className={cn(
                'inline-flex h-9 items-center justify-center rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                activeTab === 'email'
                  ? 'bg-white text-navy shadow-sm'
                  : 'text-muted-foreground hover:text-navy',
              )}
            >
              Email OTP
            </button>
          </div>

          {activeTab === 'password' ? (
            <form
              id="login-panel-password"
              role="tabpanel"
              aria-labelledby="login-tab-password"
              onSubmit={handlePasswordSubmit}
              className="flex flex-col gap-4"
            >
              {passwordError ? <AuthErrorAlert error={passwordError} /> : null}

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="identifier">Email or phone</Label>
                <Input
                  id="identifier"
                  name="identifier"
                  type="text"
                  autoComplete="username"
                  placeholder="name@example.com or +919900000021"
                  required
                  minLength={3}
                  maxLength={320}
                  value={identifier}
                  onChange={(event) => setIdentifier(event.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Phone numbers use E.164 format, for example{' '}
                  <span className="font-mono tabular-nums">+919900000021</span>.
                </p>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </div>

              <Button
                type="submit"
                variant="accent"
                disabled={passwordSubmitting}
                className="mt-1 w-full"
              >
                {passwordSubmitting ? 'Signing in…' : 'Sign in with password'}
              </Button>
            </form>
          ) : (
            <div
              id="login-panel-email"
              role="tabpanel"
              aria-labelledby="login-tab-email"
              className="flex flex-col gap-4"
            >
              {emailStep === 'request' ? (
                <form onSubmit={handleRequestEmailOtp} className="flex flex-col gap-4">
                  {emailError ? <AuthErrorAlert error={emailError} /> : null}

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="email-otp-email">Email address</Label>
                    <Input
                      id="email-otp-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="name@example.com"
                      required
                      maxLength={320}
                      value={emailInput}
                      onChange={(event) => setEmailInput(event.target.value)}
                    />
                    <PrivacyPurposeNotice purpose="We use your email address to send one-time sign-in codes and verify your account." />
                  </div>

                  <p className="text-xs text-muted-foreground">
                    We&apos;ll email a 6-digit code that expires in{' '}
                    <span className="tabular-nums">10</span> minutes. For privacy, the response is
                    the same whether or not an account exists for the address.
                  </p>

                  <Button
                    type="submit"
                    variant="accent"
                    disabled={sendingOtp}
                    className="w-full"
                  >
                    {sendingOtp ? 'Sending code…' : 'Send sign-in code'}
                  </Button>
                </form>
              ) : (
                <form onSubmit={handleVerifyEmailOtp} className="flex flex-col gap-4">
                  <p className="text-sm text-muted-foreground">
                    Enter the 6-digit sign-in code sent to{' '}
                    <span className="break-all font-mono font-medium text-navy tabular-nums">
                      {maskedEmail}
                    </span>
                    .
                  </p>

                  {sendingOtp ? (
                    <Alert variant="info">Sending a 6-digit code to {maskedEmail}…</Alert>
                  ) : null}
                  {emailNotice ? <Alert variant="success">{emailNotice}</Alert> : null}
                  {emailError ? <AuthErrorAlert error={emailError} /> : null}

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
                    <Label htmlFor="login-otp-code">6-digit code</Label>
                    <Input
                      id="login-otp-code"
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
                  </div>

                  <Button
                    type="submit"
                    variant="accent"
                    disabled={verifyingOtp || sendingOtp || otpCode.length !== 6}
                    className="w-full"
                  >
                    {verifyingOtp ? 'Verifying…' : 'Verify code and sign in'}
                  </Button>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="tabular-nums"
                      disabled={resendingOtp || sendingOtp || resendRemainingSeconds > 0}
                      onClick={() => void handleResendEmailOtp()}
                    >
                      {resendingOtp
                        ? 'Sending…'
                        : resendRemainingSeconds > 0
                          ? `Resend in ${formatOtpCountdown(resendRemainingSeconds)}`
                          : 'Resend code'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={sendingOtp}
                      onClick={resetEmailVerification}
                    >
                      Use different email
                    </Button>
                  </div>
                </form>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Alert variant="info">
        <div className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald" />
          <div>
            <p className="font-medium text-navy">Admins: TOTP is mandatory</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              After password or email OTP verification you will be taken to{' '}
              <Link href="/admin/mfa" className="font-medium text-emerald hover:underline">
                /admin/mfa
              </Link>{' '}
              to verify your authenticator code.
            </p>
          </div>
        </div>
      </Alert>

      <p className="text-sm text-muted-foreground">
        New to DealKarta?{' '}
        <Link href="/register" className="font-medium text-emerald underline-offset-4 hover:underline">
          Register as a partner
        </Link>
      </p>
    </div>
  );
}
