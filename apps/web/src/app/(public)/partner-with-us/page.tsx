import type { Metadata } from 'next';
import { Building2, ClipboardCheck, FileStack } from 'lucide-react';
import { InquiryForm } from '@/components/inquiry-form';
import {
  Card,
  CardContent,
} from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'Partner with us (Builders)',
  description:
    'List your real estate projects on DealKarta with structured admin review, state-aware RERA compliance and versioned commission mandates.',
};

const STEPS = [
  {
    icon: Building2,
    title: 'Provisioned builder workspace',
    text: 'Builder accounts are created by DealKarta operations and scoped to your company membership.',
  },
  {
    icon: ClipboardCheck,
    title: 'Project review and RERA gate',
    text: 'Create project drafts, maintain units and upload media. Non-exempt projects need a RERA registration number before submission and admin approval.',
  },
  {
    icon: FileStack,
    title: 'Explicit media & mandate control',
    text: 'Uploaded media is approved individually by operations. Commission mandates are versioned, closing old versions without altering historical rates.',
  },
];

export default function PartnerWithUsPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="max-w-3xl">
        <h1 className="text-3xl font-semibold tracking-tight text-navy sm:text-4xl">
          Partner with DealKarta as a builder
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
          Publish your projects to a network of KYC-verified partners with transparent, versioned
          commission terms and state-aware RERA disclosure.
        </p>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.1fr] lg:items-start">
        <div className="space-y-4">
          {STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <Card key={step.title}>
                <CardContent className="flex gap-4 p-5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-warning/10 text-warning">
                    <Icon className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-navy">{step.title}</h2>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {step.text}
                    </p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        <Card>
          <CardContent className="p-6">
            <InquiryForm
              inquiryType="BUILDER"
              title="Builder partnership inquiry"
              description="Share your company details and project pipeline. Our builder partnerships team will reach out to discuss onboarding."
              submitLabel="Submit builder inquiry"
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
