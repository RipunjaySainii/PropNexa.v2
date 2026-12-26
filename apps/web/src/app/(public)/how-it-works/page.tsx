import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Building2, CheckCircle2, FileCheck2, ShieldCheck } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'How it works',
  description:
    'Understand how DealKarta connects verified partners, builders and projects through KYC review, RERA checks and versioned commission mandates.',
};

const PARTNER_STEPS = [
  {
    title: 'Register free as a partner',
    description:
      'Create an account as a freelancer, property consultant or dealer/agency admin. Verify your email with an OTP and choose your primary city.',
  },
  {
    title: 'Complete your profile and KYC',
    description:
      'Add experience, RERA agent details (if applicable) and masked payout bank details. Upload PAN and government ID documents, then submit for review.',
  },
  {
    title: 'Get approved by operations',
    description:
      'DealKarta operations reviews your documents and profile. Once KYC status is APPROVED, commercial project terms become visible.',
  },
  {
    title: 'Review live projects and routes',
    description:
      'Browse live projects with active DIRECT and PLATFORM mandates and see the commission rate, retention and projected partner share for your current tier.',
  },
];

const BUILDER_STEPS = [
  {
    title: 'Builder onboarding',
    description:
      'Builder accounts are provisioned by DealKarta operations and linked to your company through builder membership.',
  },
  {
    title: 'Create project draft',
    description:
      'Add project details, pricing, possession status and state-aware RERA information. Non-exempt projects must carry a RERA registration number before submission.',
  },
  {
    title: 'Units, media and review',
    description:
      'Maintain unit inventory, upload media and submit the project for admin review. Uploaded media requires explicit admin approval before it becomes public.',
  },
  {
    title: 'Go live with versioned mandates',
    description:
      'Once approved, the project is published to the live catalog. Commission mandate versions are managed by DealKarta operations without rewriting prior versions.',
  },
];

export default function HowItWorksPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="max-w-3xl">
        <h1 className="text-3xl font-semibold tracking-tight text-navy sm:text-4xl">
          How DealKarta works
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
          DealKarta separates onboarding, project publication and commercial terms so partners and
          builders always know which stage they are in and what has been approved.
        </p>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-emerald/10 text-emerald">
              <FileCheck2 className="h-5 w-5" />
            </span>
            <CardTitle>For partners</CardTitle>
            <CardDescription>
              Freelancers, consultants and dealers follow a clear KYC-gated path.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ol className="space-y-4">
              {PARTNER_STEPS.map((step, index) => (
                <li key={step.title} className="flex gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy text-xs font-semibold text-white tabular-nums">
                    {index + 1}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-navy">{step.title}</p>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {step.description}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap gap-2 border-t border-border pt-4">
              <Link href="/become-a-freelancer" className={buttonVariants({ variant: 'accent', size: 'sm' })}>
                Freelancer path
              </Link>
              <Link href="/join-as-dealer" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                Dealer path
              </Link>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-navy/5 text-navy">
              <Building2 className="h-5 w-5" />
            </span>
            <CardTitle>For builders</CardTitle>
            <CardDescription>
              Project listing is controlled through draft, review and publication stages.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ol className="space-y-4">
              {BUILDER_STEPS.map((step, index) => (
                <li key={step.title} className="flex gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy text-xs font-semibold text-white tabular-nums">
                    {index + 1}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-navy">{step.title}</p>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {step.description}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap gap-2 border-t border-border pt-4">
              <Link
                href="/partner-with-us"
                className={buttonVariants({ variant: 'accent', size: 'sm' })}
              >
                Talk to the builder team
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-8">
        <CardHeader>
          <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-emerald/10 text-emerald">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <CardTitle>Commission routes and RERA disclosure</CardTitle>
          <CardDescription>
            Two commission routes are defined per project; RERA rules follow the state where the
            project is located.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 md:grid-cols-2">
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-navy">DIRECT and PLATFORM mandates</h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              A project can carry an active DIRECT mandate, a PLATFORM mandate, or both. DIRECT
              mandates carry no platform retention. PLATFORM mandates retain a tier-adjusted share
              only when the mandate allows tier discounts. Read the full approach on the{' '}
              <Link
                href="/legal/commission-policy"
                className="font-medium text-emerald hover:underline"
              >
                commission policy
              </Link>{' '}
              page.
            </p>
          </div>
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-navy">State-wise RERA and Gujarat Order 108</h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              DealKarta does not apply one registration-number format across states. Authority
              names and portal links come from each state&apos;s configuration. Gujarat projects
              display a RERA short code and, when uploaded, a QR code card on the project page.
            </p>
            <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground">
              <li className="flex items-start gap-1.5">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald" />
                Non-exempt projects require a RERA registration number before submission or
                approval.
              </li>
              <li className="flex items-start gap-1.5">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald" />
                Exempt projects must record a non-empty exemption reason.
              </li>
            </ul>
          </div>
        </CardContent>
      </Card>

      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/projects" className={buttonVariants({ variant: 'default' })}>
          Browse live projects
        </Link>
        <Link href="/register" className={buttonVariants({ variant: 'outline' })}>
          Create partner account
        </Link>
      </div>
    </div>
  );
}
