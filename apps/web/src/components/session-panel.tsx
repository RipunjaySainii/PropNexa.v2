'use client';

import Link from 'next/link';
import { LogOut, ShieldCheck } from 'lucide-react';
import { BRAND_NAME } from '@/lib/brand';
import { useAuth } from './auth-provider';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';

function kycBadgeVariant(status: string): 'emerald' | 'amber' | 'outline' {
  if (status === 'APPROVED') return 'emerald';
  if (status === 'PENDING_REVIEW') return 'amber';
  return 'outline';
}

export function SessionPanel() {
  const { user, isLoading, logout } = useAuth();

  if (isLoading) {
    return (
      <Card aria-busy="true">
        <CardHeader>
          <CardTitle>Checking your session</CardTitle>
          <CardDescription>Restoring your secure refresh session…</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-2 w-2/3 animate-pulse rounded-full bg-border" />
        </CardContent>
      </Card>
    );
  }

  if (!user) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Sign in to {BRAND_NAME}</CardTitle>
          <CardDescription>
            Partners, builders and admins use the same secure sign-in entry point. Admin
            accounts must also verify a TOTP code.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <Link
              href="/login"
              className="inline-flex h-10 items-center justify-center rounded-md bg-navy px-4 text-sm font-medium text-white transition-colors hover:bg-navy/90"
            >
              Sign in
            </Link>
            <Link
              href="/register"
              className="inline-flex h-10 items-center justify-center rounded-md border border-border bg-white px-4 text-sm font-medium text-navy transition-colors hover:bg-background"
            >
              Register as partner
            </Link>
          </div>
          <p className="text-xs text-muted-foreground">
            No tokens are kept in browser storage. Access tokens live in memory only and the
            refresh token is held in an HttpOnly cookie.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="gap-2">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle>{user.fullName}</CardTitle>
            <CardDescription className="tabular-nums">{user.email ?? user.phoneE164}</CardDescription>
          </div>
          <Badge variant={user.mfaVerified ? 'emerald' : 'amber'}>
            <ShieldCheck className="mr-1 h-3.5 w-3.5" />
            {user.mfaVerified ? 'MFA verified' : 'MFA pending'}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-lg border border-border bg-background/60 p-3">
            <dt className="text-xs uppercase tracking-wide text-muted-foreground">Role</dt>
            <dd className="mt-1 font-mono text-xs font-medium text-navy tabular-nums">
              {user.role}
            </dd>
          </div>
          <div className="rounded-lg border border-border bg-background/60 p-3">
            <dt className="text-xs uppercase tracking-wide text-muted-foreground">User ID</dt>
            <dd className="mt-1 break-all font-mono text-xs text-navy tabular-nums">
              {user.id}
            </dd>
          </div>
          <div className="rounded-lg border border-border bg-background/60 p-3">
            <dt className="text-xs uppercase tracking-wide text-muted-foreground">
              TOTP enabled
            </dt>
            <dd className="mt-1 text-sm font-medium text-navy tabular-nums">
              {user.totpEnabled ? 'Yes' : 'No'}
            </dd>
          </div>
          <div className="rounded-lg border border-border bg-background/60 p-3">
            <dt className="text-xs uppercase tracking-wide text-muted-foreground">
              Preferred language
            </dt>
            <dd className="mt-1 font-mono text-xs uppercase text-navy tabular-nums">
              {user.preferredLanguage}
            </dd>
          </div>
        </dl>

        {user.partnerProfile ? (
          <div className="rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-navy">Partner profile</span>
              <Badge variant={kycBadgeVariant(user.partnerProfile.kycStatus)}>
                KYC {user.partnerProfile.kycStatus}
              </Badge>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Partner type{' '}
              <span className="font-medium text-navy">{user.partnerProfile.partnerKind}</span> ·
              Tier cache{' '}
              <span className="font-medium text-navy">
                {user.partnerProfile.currentTierCache}
              </span>
            </p>
          </div>
        ) : null}

        {user.builderMemberships ? (
          <div className="rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-navy">Builder memberships</span>
              <Badge variant="outline">{user.builderMemberships.length} linked</Badge>
            </div>
            {user.builderMemberships.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">No active builder memberships.</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {user.builderMemberships.map((membership) => (
                  <li
                    key={membership.builderId}
                    className="flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-mono text-navy tabular-nums">
                      {membership.builderId}
                    </span>
                    <Badge variant={membership.isActive ? 'emerald' : 'slate'}>
                      {membership.memberRole}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}

        <div>
          <Button type="button" variant="outline" size="sm" onClick={() => void logout()}>
            <LogOut className="h-4 w-4" />
            Sign out
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
