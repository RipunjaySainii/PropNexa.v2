import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'Privacy policy',
  description:
    'How DealKarta collects, uses, stores and protects personal and KYC information in line with DPDP-aligned practices.',
};

const SECTIONS = [
  {
    heading: '1. Scope',
    body: [
      'This policy describes how DealKarta handles personal information collected through the public website, partner portal, builder portal and operations tools.',
    ],
  },
  {
    heading: '2. Information we collect',
    body: [
      'Account information: full name, phone number, email address, role, preferred language and password hash.',
      'Partner profile and KYC information: partner type, primary city, years of experience, RERA agent details where provided, bank account holder, IFSC and masked account last four digits, payout account details stored encrypted at rest, PAN last four digits and uploaded compliance documents.',
      'Builder and project information: company details, signatory details, project descriptions, pricing, units and uploaded media.',
      'Inquiry information: name, phone number, optional email, company, city and message submitted through public inquiry forms.',
      'Operational records: request identifiers, IP address, audit events and session metadata used for security and access control.',
    ],
  },
  {
    heading: '3. How we use information',
    body: [
      'We use information to create and authenticate accounts, verify partner KYC, review builder and project submissions, display approved public project information, calculate indicative commission projections, manage inquiries and maintain security and audit trails.',
    ],
  },
  {
    heading: '4. Consent and lawful processing',
    body: [
      'By registering or submitting a form, you consent to the processing described here. Buyer lead consent requires explicit OTP verification against itemised purpose text rather than a checkbox alone. A partner may withdraw buyer consent once from the lead page; withdrawal is one-way and the original consent timestamp is retained for compliance.',
    ],
  },
  {
    heading: '5. Sharing and disclosure',
    body: [
      'We do not sell personal information. Access to KYC documents and payout details is restricted to authorised platform administrators and the owning partner. Public project pages show only whitelisted project fields and explicitly approved public media — never commission terms, storage keys or private documents.',
    ],
  },
  {
    heading: '6. Security and storage',
    body: [
      'Passwords are hashed with Argon2. Access tokens are short-lived and kept in memory; refresh tokens are stored in HttpOnly cookies. Private uploads are stored outside the public web root and served only through access-checked endpoints with no-store caching for private documents.',
      'Payout account numbers are encrypted at rest and only masked details are returned to normal portal views.',
    ],
  },
  {
    heading: '7. Retention',
    body: [
      'We retain account, KYC, project and audit records for as long as needed to operate the platform and meet legal or compliance obligations. Audit logs and immutable commission records are append-only.',
    ],
  },
  {
    heading: '8. Your rights and grievances',
    body: [
      'You may request access to or correction of your personal information, request erasure where records are not required to be retained, withdraw optional consent, ask questions about processing, or raise a privacy grievance. Partners can track consent withdrawal and submit data-rights requests from the partner portal; everyone can use our grievance redressal page. We will respond using the contact details associated with your account or inquiry.',
      'Withdrawing buyer consent is one-way: once recorded, the consent timestamp is retained for audit and compliance and cannot be reinstated. Immutable commission ledger entries, commercial terms snapshots, status history and audit logs are never deleted.',
    ],
  },
];

export default function PrivacyPage() {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-semibold tracking-tight text-navy sm:text-4xl">Privacy policy</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        DPDP-aligned pilot privacy summary ·{' '}
        <Link href="/legal/grievance" className="font-medium text-emerald hover:underline">
          Raise a privacy grievance
        </Link>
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
