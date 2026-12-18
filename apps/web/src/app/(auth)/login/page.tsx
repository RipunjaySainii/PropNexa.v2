'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { ApiErrorAlert } from '@/components/api-error-alert';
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

export default function LoginPage() {
  const router = useRouter();
  const { user, isLoading, login } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result = await login({ identifier, password });
      if ('mfaRequired' in result) {
        sessionStorage.setItem('pnx_temp_mfa_token', result.tempMfaToken);
        sessionStorage.setItem(
          'pnx_mfa_enrollment_required',
          result.mfaEnrollmentRequired ? 'true' : 'false',
        );
        router.push('/admin/mfa');
        return;
      }
      router.push('/');
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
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
          Sign in to PropNexa
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Use your registered email address or phone number and password.
        </p>
      </div>

      <Card>
        <CardHeader>
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-navy/5 text-navy">
            <KeyRound className="h-5 w-5" />
          </span>
          <CardTitle>Account credentials</CardTitle>
          <CardDescription>
            Admin accounts are sent to the TOTP verification step after password verification.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {error ? <ApiErrorAlert error={error} /> : null}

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

            <Button type="submit" variant="accent" disabled={submitting} className="mt-1 w-full">
              {submitting ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Alert variant="info">
        <div className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald" />
          <div>
            <p className="font-medium text-navy">Admins: TOTP is mandatory</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              After password verification you will be taken to{' '}
              <Link href="/admin/mfa" className="font-medium text-emerald hover:underline">
                /admin/mfa
              </Link>{' '}
              to verify your authenticator code.
            </p>
          </div>
        </div>
      </Alert>

      <p className="text-sm text-muted-foreground">
        New to PropNexa?{' '}
        <Link href="/register" className="font-medium text-emerald underline-offset-4 hover:underline">
          Register as a partner
        </Link>
      </p>
    </div>
  );
}
