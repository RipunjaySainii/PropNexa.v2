import type { Metadata } from 'next';
import Link from 'next/link';
import { CircleCheck } from 'lucide-react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'About',
  description:
    'DealKarta is a real estate partner marketplace built around verified onboarding, state-aware RERA disclosure and transparent commission mandates.',
};

const PRINCIPLES = [
  {
    title: 'Transparency before transactions',
    description:
      'Commission routes, builder commission rates, retention rules and payment timelines live in versioned mandates instead of informal side conversations.',
  },
  {
    title: 'Compliance by state, not one template',
    description:
      'RERA registration formats differ across states. DealKarta stores authority names, portal URLs and state-specific fields such as Gujarat short codes and QR disclosure.',
  },
  {
    title: 'Verified participants',
    description:
      'Partners undergo KYC review before commercial terms are visible. Builders and projects are reviewed by operations before appearing in the public catalog.',
  },
  {
    title: 'Auditable operations',
    description:
      'Approvals, media decisions and mandate versions are recorded with audit trails so platform actions can be reviewed later.',
  },
];

export default function AboutPage() {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="max-w-3xl">
        <h1 className="text-3xl font-semibold tracking-tight text-navy sm:text-4xl">
          About DealKarta
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
          DealKarta is a real estate partner marketplace for freelancers, dealers and builders. Our
          pilot platform focuses on getting the foundations right: verified onboarding, clear
          project listings, state-aware RERA disclosure and transparent commission terms.
        </p>
      </div>

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        {PRINCIPLES.map((principle) => (
          <Card key={principle.title}>
            <CardHeader className="pb-2">
              <CircleCheck className="mb-1 h-5 w-5 text-emerald" />
              <CardTitle className="text-base">{principle.title}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {principle.description}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="mt-8">
        <CardHeader>
          <CardTitle className="text-base">Pilot-stage platform</CardTitle>
          <CardDescription>
            We publish only real data from live projects and avoid placeholder testimonials or
            invented statistics.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p>
            Features roll out milestone by milestone. Current capabilities include partner
            onboarding, KYC review, builder project management, admin approval queues, versioned
            commission mandates and the public project catalog.
          </p>
          <p>
            To learn more or raise a concern, visit the{' '}
            <Link href="/legal/grievance" className="font-medium text-emerald hover:underline">
              grievance redressal
            </Link>{' '}
            page or review our{' '}
            <Link href="/legal/terms" className="font-medium text-emerald hover:underline">
              terms of use
            </Link>
            .
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
