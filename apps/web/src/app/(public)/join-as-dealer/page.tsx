import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Building, Percent, ShieldCheck } from 'lucide-react';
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
  title: 'Join as a dealer',
  description:
    'Register your dealership or agency on DealKarta, complete KYC and review project commission mandates across your markets.',
};

const POINTS = [
  {
    icon: Building,
    title: 'Dealer / agency profile',
    text: 'Register with partner type Dealer / Agency Admin and manage your business profile, experience and primary city.',
  },
  {
    icon: ShieldCheck,
    title: 'Documented onboarding',
    text: 'Submit PAN and government ID documents for operations review. KYC status is tracked clearly in your profile.',
  },
  {
    icon: Percent,
    title: 'Tier-aware projections',
    text: 'Approved dealers see active mandate routes with projected gross commission and partner share for their current tier.',
  },
];

export default function JoinAsDealerPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="max-w-3xl">
        <h1 className="text-3xl font-semibold tracking-tight text-navy sm:text-4xl">
          Join as a dealer
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
          Connect your dealership or agency with verified builders and clearly recorded commission
          mandates on live projects.
        </p>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.1fr] lg:items-start">
        <div className="space-y-4">
          {POINTS.map((point) => {
            const Icon = point.icon;
            return (
              <Card key={point.title}>
                <CardContent className="flex gap-4 p-5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-navy/5 text-navy">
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
              <CardTitle className="text-base">Create a dealer account</CardTitle>
              <CardDescription>
                Select &ldquo;Dealer / Agency Admin&rdquo; as your partner type during registration.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/register" className={buttonVariants({ variant: 'accent' })}>
                Register as dealer
                <ArrowRight className="h-4 w-4" />
              </Link>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardContent className="p-6">
            <InquiryForm
              inquiryType="DEALER"
              title="Dealer partnership inquiry"
              description="Tell us about your dealership or agency and markets covered. Our team will follow up using the details provided."
              submitLabel="Submit dealer inquiry"
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
