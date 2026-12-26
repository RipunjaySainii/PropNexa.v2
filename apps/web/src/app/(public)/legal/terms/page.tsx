import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'Terms of use',
  description: 'Pilot-stage terms of use for the DealKarta real estate partner marketplace.',
};

const SECTIONS = [
  {
    heading: '1. Acceptance of these terms',
    body: [
      'These pilot-stage terms govern access to and use of the DealKarta platform, including the public website, partner portal, builder portal and administrative tools. By creating an account or using the platform, you agree to these terms.',
      'These terms are a pilot-stage summary and will be replaced by final legal terms before commercial launch.',
    ],
  },
  {
    heading: '2. Eligibility and accounts',
    body: [
      'You must provide accurate registration details and keep your contact information current. Partner accounts are created with email OTP verification. Builder and administrative accounts are provisioned or authorised by DealKarta operations.',
      'You are responsible for maintaining the confidentiality of your credentials and for activity carried out through your account.',
    ],
  },
  {
    heading: '3. Partner onboarding and KYC',
    body: [
      'Basic partner registration is free. Commercial commission terms are visible only to partners whose KYC status is APPROVED. Operations may request additional documents, mark a profile for re-upload, reject a submission with reasons or suspend access.',
      'KYC documents and payout details must be truthful and belong to the registered partner or entity.',
    ],
  },
  {
    heading: '4. Builder listings and RERA disclosure',
    body: [
      'Builders are responsible for the accuracy of project information, pricing, unit inventory, media and RERA details submitted on the platform. Non-exempt projects must carry a RERA registration number before submission for review or approval, and projects claiming exemption must record an exemption reason.',
      'Uploaded media is not published automatically. DealKarta operations explicitly approves or rejects each media item before it appears in the public catalog. Projects may be paused, rejected or archived if information is inaccurate or incomplete.',
    ],
  },
  {
    heading: '5. Commission mandates',
    body: [
      'Commission terms are recorded as versioned mandates per project and per route (DIRECT or PLATFORM). Creating a new mandate version closes the previous active version without modifying its recorded rates or terms.',
      'Commission projections shown in partner portals are indicative calculations based on the active mandate and the partner’s current tier. Final payout treatment follows the applicable mandate snapshot and platform commission policy.',
    ],
  },
  {
    heading: '6. Acceptable use',
    body: [
      'You may not attempt to access another partner’s or builder’s data, probe or bypass role and MFA controls, upload malicious files, scrape the platform at scale, or submit false or misleading information.',
      'DealKarta may suspend or terminate access for violations of these terms or applicable law.',
    ],
  },
  {
    heading: '7. Intellectual property',
    body: [
      'DealKarta branding, portal design and platform software belong to DealKarta. Project content and media remain the responsibility of the submitting builder, who confirms they have the right to share it.',
    ],
  },
  {
    heading: '8. Disclaimers and changes',
    body: [
      'The platform is provided on a pilot basis and may change as capabilities are added. DealKarta does not provide legal, tax or investment advice. Users should independently verify RERA registration details on the relevant official state portal.',
      'We may update these terms as the platform evolves and will publish the updated version on this page.',
    ],
  },
];

export default function TermsPage() {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-semibold tracking-tight text-navy sm:text-4xl">Terms of use</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Last updated for the pilot stage · Read our{' '}
        <Link href="/legal/privacy" className="font-medium text-emerald hover:underline">
          privacy policy
        </Link>{' '}
        and{' '}
        <Link href="/legal/commission-policy" className="font-medium text-emerald hover:underline">
          commission policy
        </Link>
        .
      </p>

      <Card className="mt-6">
        <CardContent className="space-y-6 p-6 sm:p-8">
          {SECTIONS.map((section) => (
            <section key={section.heading}>
              <h2 className="text-base font-semibold text-navy">{section.heading}</h2>
              {section.body.map((paragraph) => (
                <p key={paragraph} className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {paragraph}
                </p>
              ))}
            </section>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
