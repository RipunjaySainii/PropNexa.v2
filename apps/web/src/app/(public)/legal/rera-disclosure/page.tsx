import type { Metadata } from 'next';
import Link from 'next/link';
import { ExternalLink, QrCode, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'RERA & Order 108 disclosure',
  description:
    'How DealKarta shows state-specific RERA registration details and Gujarat Order 108 advertising disclosures on project listings.',
};

const STATE_DISCLOSURE_RULES = [
  {
    state: 'Gujarat (GJ)',
    authority: 'GujRERA',
    portal: 'https://gujrera.gujarat.gov.in',
    advertising:
      'Gujarat requires the RERA registration number, RERA short code and a scannable QR code on advertisements (Order 108). Project pages switch to a dedicated Gujarat RERA ad disclosure card.',
    qrOnAds: true,
  },
  {
    state: 'Haryana (HR)',
    authority: 'HRERA Gurugram / Panchkula',
    portal: 'https://haryanarera.gov.in',
    advertising:
      'Project pages display the Haryana RERA registration number, authority and validity recorded by the builder, with a link to the official Haryana RERA portal.',
    qrOnAds: false,
  },
  {
    state: 'Delhi (DL)',
    authority: 'Delhi RERA',
    portal: 'https://rera.delhi.gov.in',
    advertising:
      'Project pages display the Delhi RERA registration number, authority and validity recorded by the builder, with a link to the official Delhi RERA portal.',
    qrOnAds: false,
  },
  {
    state: 'Uttar Pradesh (UP)',
    authority: 'UP RERA',
    portal: 'https://www.up-rera.in',
    advertising:
      'Project pages display the Uttar Pradesh RERA registration number, authority and validity recorded by the builder, with a link to the official UP RERA portal.',
    qrOnAds: false,
  },
] as const;

export default function ReraDisclosurePage() {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-semibold tracking-tight text-navy sm:text-4xl">
        RERA &amp; Order 108 disclosure
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        DealKarta shows RERA details per the project&apos;s state rather than applying one national
        format. Gujarat projects follow the state&apos;s Order 108 advertising rules; Haryana,
        Delhi and Uttar Pradesh projects show the state RERA registration recorded for the project.
      </p>

      <Card className="mt-6">
        <CardContent className="space-y-8 p-6 sm:p-8">
          <section>
            <h2 className="flex items-center gap-2 text-base font-semibold text-navy">
              <ShieldCheck className="h-4 w-4 text-emerald" aria-hidden="true" />
              1. What we display on every live project page
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Public project pages show only the RERA fields recorded against the project: the
              registration number as issued by the relevant state authority, the authority name,
              the registration validity date, whether the project is marked exempt, and an official
              state RERA portal link when one is available. Registration number formats differ by
              state, so DealKarta does not impose a single hardcoded RERA pattern across Haryana,
              Delhi, Uttar Pradesh and Gujarat.
            </p>
          </section>

          <section>
            <h2 className="flex items-center gap-2 text-base font-semibold text-navy">
              <QrCode className="h-4 w-4 text-emerald" aria-hidden="true" />
              2. State-wise advertising disclosure
            </h2>
            <div className="mt-3 space-y-3">
              {STATE_DISCLOSURE_RULES.map((rule) => (
                <div
                  key={rule.state}
                  className="rounded-xl border border-border bg-background/40 p-4"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-navy">{rule.state}</h3>
                    <Badge variant={rule.qrOnAds ? 'emerald' : 'outline'}>
                      {rule.qrOnAds ? 'QR required on ads (Order 108)' : 'State RERA disclosure'}
                    </Badge>
                    <span className="text-xs text-muted-foreground">{rule.authority}</span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                    {rule.advertising}
                  </p>
                  <a
                    href={rule.portal}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-emerald hover:underline"
                  >
                    {rule.authority} portal
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
              ))}
            </div>
          </section>

          <section>
            <h2 className="text-base font-semibold text-navy">
              3. Gujarat Order 108 ad card
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              When a project is located in a state whose RERA advertising rules require a QR code
              on advertisements (Gujarat, flagged as requiring QR on ads), the project page shows
              the RERA short code, the uploaded RERA QR image, the registration number, authority
              and validity date, plus a link to verify the project on the Gujarat RERA portal. If a
              builder has not yet uploaded the QR image, the page states that the QR image has not
              been uploaded instead of hiding the requirement.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold text-navy">
              4. Exempt projects and missing details
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Projects marked exempt from RERA registration show that exemption status instead of a
              registration card. Builders are responsible for keeping registration numbers,
              authority details, validity dates and QR images accurate and current; DealKarta
              displays the recorded values and highlights when required details are missing.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold text-navy">5. Reporting an issue</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              If a listing appears to carry an incorrect or missing RERA disclosure, raise it through
              our{' '}
              <Link href="/legal/grievance" className="font-medium text-emerald hover:underline">
                grievance redressal
              </Link>{' '}
              page with the project name and state. You can browse live projects on the{' '}
              <Link href="/projects" className="font-medium text-emerald hover:underline">
                projects page
              </Link>{' '}
              and read the{' '}
              <Link href="/legal/terms" className="font-medium text-emerald hover:underline">
                terms of use
              </Link>{' '}
              for listing obligations.
            </p>
          </section>
        </CardContent>
      </Card>
    </div>
  );
}
