import type { Metadata } from 'next';
import { Info, MessageSquareText } from 'lucide-react';
import { InquiryForm } from '@/components/inquiry-form';
import { Alert } from '@/components/ui/alert';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'Grievance redressal',
  description:
    'Submit a grievance or privacy request to the DealKarta operations team through the official grievance form.',
};

export default function GrievancePage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="max-w-3xl">
        <h1 className="text-3xl font-semibold tracking-tight text-navy sm:text-4xl">
          Grievance redressal
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
          If you have a concern about your account, KYC review, a project listing, commission
          terms or privacy handling, submit the grievance form below. Platform operations reviews
          every submission.
        </p>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.1fr] lg:items-start">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-navy/5 text-navy">
                <MessageSquareText className="h-5 w-5" />
              </span>
              <CardTitle className="text-base">What to include</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li>• The phone number or email registered on your DealKarta account.</li>
                <li>• The project name or slug, if your grievance relates to a listing.</li>
                <li>• A clear description of the issue and any relevant dates.</li>
                <li>• For privacy requests, mention whether you seek access, correction or withdrawal.</li>
              </ul>
            </CardContent>
          </Card>

          <Alert variant="info">
            <div className="flex items-start gap-2">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-emerald" />
              <p className="text-xs leading-relaxed text-muted-foreground">
                We use the contact details you provide only to review and respond to your
                grievance. Do not include full bank account numbers, passwords or OTP codes in the
                message field.
              </p>
            </div>
          </Alert>
        </div>

        <Card>
          <CardContent className="p-6">
            <InquiryForm
              inquiryType="GENERAL"
              title="Submit a grievance"
              description="Describe your issue and our operations team will review it and respond using the contact details provided."
              submitLabel="Submit grievance"
              requireMessage
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
