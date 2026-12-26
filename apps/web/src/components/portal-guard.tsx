'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

interface PortalGuardProps {
  allowedRoles: readonly string[];
  requireMfa?: boolean;
  children: ReactNode;
}

export function PortalGuard({ allowedRoles, requireMfa = false, children }: PortalGuardProps) {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          Checking your session…
        </CardContent>
      </Card>
    );
  }

  if (!user) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-warning" />
            Sign in required
          </CardTitle>
          <CardDescription>
            This portal area is restricted to authenticated DealKarta accounts.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Button asChild>
            <Link href="/login">Sign in</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/register">Register as partner</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!allowedRoles.includes(user.role)) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-danger" />
            Access restricted
          </CardTitle>
          <CardDescription>
            Your account role ({user.role}) cannot access this portal area.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline">
            <Link href="/">Back to home</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (requireMfa && !user.mfaVerified) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-warning" />
            TOTP verification required
          </CardTitle>
          <CardDescription>
            Admin routes require a verified TOTP session before accessing approval queues.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <Link href="/admin/mfa">Complete admin MFA</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return <>{children}</>;
}
