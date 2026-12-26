import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, BadgeCheck, FileText, Handshake } from 'lucide-react';
import { InquiryForm } from '@/components/inquiry-form';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'Become a freelancer',
  description:
    'Register free as a DealKarta freelancer partner, complete KYC review and explore live projects with transparent commission mandates.',
};

const POINTS = [
  {
    icon: Handshake,
    title: 'Free to join',
    text: 'Basic partner registration is free. There are no subscriptions or paywalls to create an account.',
  },
  {
    icon: BadgeCheck,
    title: 'KYC-verified access',
    text: 'Upload PAN and government ID documents. Once operations approves your profile, live project commission terms unlock.',
  },
  {
    icon: FileText,
    title: 'Clear commission mandates',
    text: 'See active DIRECT and PLATFORM routes, builder commission rates and the projected partner share for your current tier.',
  },
];

export default function BecomeAFreelancerPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="max-w-3xl">
        <h1 className="text-3xl font-semibold tracking-tight text-navy sm:text-4xl">
          Become a DealKarta freelancer
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
          Bring your network and clients onto a structured real estate marketplace. DealKarta keeps
          project details, RERA disclosure and commission terms in one transparent place.
        </p>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.1fr] lg:items-start">
        <div className="space-y-4">
          {POINTS.map((point) => {
            const Icon = point.icon;
            return (
              <Card key={point.title}>
                <CardContent className="flex gap-4 p-5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald/10 text-emerald">
                    <Icon className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-navy">{point.title}</h2>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {point.text}
                    </p>
                  </div>
                </CardContent>
              </Card>
            );
          })}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Ready to create your account?</CardTitle>
              <CardDescription>
                Registration takes a few minutes with email OTP verification.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/register" className={buttonVariants({ variant: 'accent' })}>
                Register as freelancer
                <ArrowRight className="h-4 w-4" />
              </Link>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardContent className="p-6">
            <InquiryForm
              inquiryType="FREELANCER"
              title="Talk to the partner onboarding team"
              description="Share your details and our team will get in touch about the freelancer onboarding process."
              submitLabel="Submit freelancer inquiry"
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
