'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { QRCodeSVG } from 'qrcode.react';
import { CheckCircle2, KeyRound, ShieldCheck, Smartphone } from 'lucide-react';
import type {
  AuthTokenResponse,
  AuthUserDto,
  MfaEnrollResponse,
  MfaVerifyInput,
} from '@propnexa/shared';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { useAuth } from '@/components/auth-provider';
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
import { apiRequest } from '@/lib/api-client';
import { BRAND_LOGO_ALT } from '@/lib/brand';

const TEMP_TOKEN_STORAGE_KEY = 'pnx_temp_mfa_token';
const ENROLLMENT_FLAG_STORAGE_KEY = 'pnx_mfa_enrollment_required';

export default function AdminMfaPage() {
  const { user, isLoading, applySession } = useAuth();

  const [tempToken, setTempToken] = useState('');
  const [needsEnrollment, setNeedsEnrollment] = useState(false);
  const [code, setCode] = useState('');

  const [secret, setSecret] = useState<string | null>(null);
  const [otpauthUrl, setOtpauthUrl] = useState<string | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [verifiedUser, setVerifiedUser] = useState<AuthUserDto | null>(null);

  useEffect(() => {
    const storedToken = sessionStorage.getItem(TEMP_TOKEN_STORAGE_KEY);
    if (storedToken) setTempToken(storedToken);
    setNeedsEnrollment(sessionStorage.getItem(ENROLLMENT_FLAG_STORAGE_KEY) === 'true');
  }, []);

  async function handleEnroll() {
    setError(null);
    if (!tempToken.trim()) {
      setError(new Error('Paste the temporary MFA token from the login step first.'));
      return;
    }
    setEnrolling(true);
    try {
      const result = await apiRequest<MfaEnrollResponse>('/auth/mfa/enroll', {
        method: 'POST',
        skipAuth: true,
        headers: { Authorization: `Bearer ${tempToken.trim()}` },
        body: {},
      });
      setSecret(result.secret);
      setOtpauthUrl(result.otpauthUrl);
    } catch (err) {
      setError(err);
    } finally {
      setEnrolling(false);
    }
  }

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!tempToken.trim()) {
      setError(new Error('Paste the temporary MFA token from the login step first.'));
      return;
    }
    setVerifying(true);
    try {
      const payload: MfaVerifyInput = { tempMfaToken: tempToken.trim(), code: code.trim() };
      const session = await apiRequest<AuthTokenResponse>('/auth/mfa/verify', {
        method: 'POST',
        body: payload,
        skipAuth: true,
      });
      applySession(session);
      sessionStorage.removeItem(TEMP_TOKEN_STORAGE_KEY);
      sessionStorage.removeItem(ENROLLMENT_FLAG_STORAGE_KEY);
      setVerifiedUser(session.user);
    } catch (err) {
      setError(err);
    } finally {
      setVerifying(false);
    }
  }

  if (verifiedUser) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-10 sm:px-6">
        <Card>
          <CardHeader>
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald/10 text-emerald">
              <CheckCircle2 className="h-5 w-5" />
            </span>
            <CardTitle>Admin MFA verified</CardTitle>
            <CardDescription>
              Your admin access token includes the verified MFA claim.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <dl className="grid gap-3 text-sm">
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">Account</dt>
                <dd className="mt-1 font-medium text-navy">
                  {verifiedUser.fullName} ({verifiedUser.email ?? verifiedUser.phoneE164})
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">Role</dt>
                <dd className="mt-1 font-mono text-xs font-medium text-navy tabular-nums">
                  {verifiedUser.role}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                  MFA state
                </dt>
                <dd className="mt-1 flex flex-wrap gap-2">
                  <Badge variant="emerald">mfa_verified: true</Badge>
                  <Badge variant="outline">
                    totpEnabled: {verifiedUser.totpEnabled ? 'true' : 'false'}
                  </Badge>
                </dd>
              </div>
            </dl>
            <Button asChild variant="accent" className="w-full">
              <Link href="/">Continue to DealKarta</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-10 sm:px-6">
        <Card aria-busy="true">
          <CardHeader>
            <CardTitle>Checking your session</CardTitle>
            <CardDescription>Preparing the admin MFA step…</CardDescription>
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
      <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-10 sm:px-6">
        <Alert variant="success">
          You are already signed in as{' '}
          <span className="font-medium">{user.fullName}</span> (
          <span className="font-mono text-xs tabular-nums">{user.role}</span>). Sign out from the
          header to verify a different account.
        </Alert>
        <Link
          href="/"
          className="text-sm font-medium text-emerald underline-offset-4 hover:underline"
        >
          Back to home
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 py-10 sm:px-6">
      <div className="flex justify-center">
        <div className="rounded-xl bg-white px-4 py-3 shadow-sm ring-1 ring-border/70">
          <Image
            src="/brand/dealkarta-logo-full.png"
            alt={BRAND_LOGO_ALT}
            width={170}
            height={128}
            loading="eager"
            className="h-auto w-[170px] object-contain"
          />
        </div>
      </div>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-navy sm:text-3xl">
          Admin MFA verification
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Complete TOTP verification to receive an admin access token with{' '}
          <span className="font-mono text-xs tabular-nums">mfa_verified: true</span>.
        </p>
      </div>

      {error ? <ApiErrorAlert error={error} /> : null}

      {needsEnrollment || secret ? (
        <Card>
          <CardHeader>
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-warning/10 text-warning">
              <Smartphone className="h-5 w-5" />
            </span>
            <CardTitle>Set up your authenticator app</CardTitle>
            <CardDescription>
              This admin account does not have TOTP enabled yet. Generate a secret, add it to
              your authenticator app, then verify a 6-digit code below.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {needsEnrollment && !secret ? (
              <Alert variant="warning">
                TOTP enrollment is required before you can access admin routes.
              </Alert>
            ) : null}

            {!secret ? (
              <Button
                type="button"
                variant="default"
                disabled={enrolling}
                onClick={() => void handleEnroll()}
              >
                {enrolling ? 'Generating secret…' : 'Generate TOTP secret'}
              </Button>
            ) : (
              <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-start">
                <div className="inline-flex w-fit rounded-lg border border-border bg-white p-3">
                  {otpauthUrl ? (
                    <QRCodeSVG
                      value={otpauthUrl}
                      size={168}
                      bgColor="#ffffff"
                      fgColor="#10243A"
                      level="M"
                    />
                  ) : null}
                </div>
                <div className="flex min-w-0 flex-col gap-2">
                  <p className="text-sm font-medium text-navy">Scan with your authenticator app</p>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Or enter this secret manually. Keep it private — it is printed only for this
                    enrollment step.
                  </p>
                  <code className="block break-all rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-navy tabular-nums">
                    {secret}
                  </code>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-navy/5 text-navy">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <CardTitle>Verify TOTP code</CardTitle>
          <CardDescription>
            Enter the temporary MFA token from your login response and the current 6-digit code
            from your authenticator app.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleVerify} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tempMfaToken">Temporary MFA token</Label>
              <textarea
                id="tempMfaToken"
                name="tempMfaToken"
                rows={3}
                required
                placeholder="Paste the short-lived temporary MFA token"
                value={tempToken}
                onChange={(event) => setTempToken(event.target.value)}
                className="flex w-full rounded-md border border-input bg-white px-3 py-2 font-mono text-xs text-foreground shadow-sm transition-colors placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50"
              />
              <p className="text-xs text-muted-foreground">
                Temporary tokens expire after 5 minutes and cannot access admin routes by
                themselves.
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="totp-code">6-digit authenticator code</Label>
              <Input
                id="totp-code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="000000"
                required
                value={code}
                onChange={(event) =>
                  setCode(event.target.value.replace(/[^0-9]/g, '').slice(0, 6))
                }
                className="text-center font-mono text-lg tracking-[0.4em] tabular-nums"
              />
            </div>

            <Button
              type="submit"
              variant="accent"
              disabled={verifying || code.length !== 6}
              className="w-full"
            >
              {verifying ? 'Verifying…' : 'Verify TOTP and continue'}
            </Button>

            {!needsEnrollment && !secret ? (
              <div className="border-t border-border pt-4">
                <p className="text-xs text-muted-foreground">
                  New admin account without TOTP yet?
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  disabled={enrolling}
                  onClick={() => void handleEnroll()}
                >
                  <KeyRound className="h-4 w-4" />
                  {enrolling ? 'Generating secret…' : 'Set up authenticator app instead'}
                </Button>
              </div>
            ) : null}
          </form>
        </CardContent>
      </Card>

      <p className="text-sm text-muted-foreground">
        Need a new temporary token?{' '}
        <Link href="/login" className="font-medium text-emerald underline-offset-4 hover:underline">
          Return to sign in
        </Link>
      </p>
    </div>
  );
}
