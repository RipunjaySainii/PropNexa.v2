import Link from 'next/link';
import { ArrowRight, Building2, ShieldCheck, UserPlus } from 'lucide-react';
import { SessionPanel } from '@/components/session-panel';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export default function HomePage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
      <section className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
        <div className="rounded-2xl border border-border bg-white p-6 shadow-sm sm:p-10">
          <Badge variant="emerald">Milestone 1 · Platform foundation</Badge>
          <h1 className="mt-4 text-3xl font-semibold tracking-tight text-navy sm:text-5xl">
            Your Real Estate Business Starts Here.
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            PropNexa brings verified partners, builders and platform operations onto one
            secure, auditable foundation. Sign in to access your workspace; admin operations
            require TOTP verification before any admin endpoint is reachable.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/register"
              className={buttonVariants({ variant: 'accent', size: 'lg' })}
            >
              Create partner account
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/login"
              className={buttonVariants({ variant: 'outline', size: 'lg' })}
            >
              Sign in
            </Link>
          </div>

          <div className="mt-8 grid gap-3 border-t border-border pt-6 sm:grid-cols-3">
            <div>
              <p className="text-sm font-medium text-navy">Short-lived access tokens</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                JWTs stay in memory only and expire quickly.
              </p>
            </div>
            <div>
              <p className="text-sm font-medium text-navy">Rotating refresh sessions</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Refresh tokens rotate inside an HttpOnly cookie.
              </p>
            </div>
            <div>
              <p className="text-sm font-medium text-navy">TOTP-gated admin routes</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Admin access tokens must carry a verified MFA claim.
              </p>
            </div>
          </div>
        </div>

        <SessionPanel />
      </section>

      <section className="mt-10">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-semibold tracking-tight text-navy">Choose your workspace</h2>
          <p className="text-sm text-muted-foreground">
            Role-based access keeps each audience on the right path.
          </p>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <Card className="flex flex-col">
            <CardHeader>
              <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-emerald/10 text-emerald">
                <UserPlus className="h-5 w-5" />
              </span>
              <CardTitle>Partners</CardTitle>
              <CardDescription>
                Freelancers, consultants and dealers register with phone OTP, then complete KYC
                review as onboarding opens.
              </CardDescription>
            </CardHeader>
            <CardContent className="mt-auto flex flex-wrap gap-3 pt-0">
              <Link
                href="/register"
                className="text-sm font-medium text-emerald underline-offset-4 hover:underline"
              >
                Register as partner
              </Link>
              <Link
                href="/login"
                className="text-sm font-medium text-navy underline-offset-4 hover:underline"
              >
                Partner sign in
              </Link>
            </CardContent>
          </Card>

          <Card className="flex flex-col">
            <CardHeader>
              <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-navy/5 text-navy">
                <Building2 className="h-5 w-5" />
              </span>
              <CardTitle>Builders</CardTitle>
              <CardDescription>
                Builder accounts are provisioned by PropNexa operations. Project inventory and
                lead tools arrive in the builder portal milestone.
              </CardDescription>
            </CardHeader>
            <CardContent className="mt-auto flex flex-wrap gap-3 pt-0">
              <Link
                href="/login"
                className="text-sm font-medium text-navy underline-offset-4 hover:underline"
              >
                Builder sign in
              </Link>
            </CardContent>
          </Card>

          <Card className="flex flex-col">
            <CardHeader>
              <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-warning/10 text-warning">
                <ShieldCheck className="h-5 w-5" />
              </span>
              <CardTitle>Admins</CardTitle>
              <CardDescription>
                OPS_ADMIN and SUPER_ADMIN accounts must verify a 6-digit TOTP code before any
                admin route responds. Newly provisioned admins can enroll an authenticator app.
              </CardDescription>
            </CardHeader>
            <CardContent className="mt-auto flex flex-wrap gap-3 pt-0">
              <Link
                href="/admin/mfa"
                className="text-sm font-medium text-emerald underline-offset-4 hover:underline"
              >
                Admin MFA verification
              </Link>
              <Link
                href="/login"
                className="text-sm font-medium text-navy underline-offset-4 hover:underline"
              >
                Admin sign in
              </Link>
            </CardContent>
          </Card>
        </div>
      </section>
    </div>
  );
}
