import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'Commission policy',
  description:
    'DealKarta commission routes, partner tiers, versioned mandates and append-only ledger principles.',
};

const TIERS = [
  { tier: 'STANDARD', bookings: '0–2 verified bookings', retentionBps: '1000', percent: '10.00%' },
  { tier: 'GOLD', bookings: '3–9 verified bookings', retentionBps: '750', percent: '7.50%' },
  {
    tier: 'PLATINUM',
    bookings: '10+ verified bookings',
    retentionBps: '500',
    percent: '5.00%',
  },
];

export default function CommissionPolicyPage() {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-semibold tracking-tight text-navy sm:text-4xl">
        Commission policy
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        How DealKarta records commission mandates, partner tiers and projected shares.
      </p>

      <Card className="mt-6">
        <CardContent className="space-y-8 p-6 sm:p-8">
          <section>
            <h2 className="text-base font-semibold text-navy">1. Precision and currency</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              All monetary amounts are stored as integer paise (<span className="tabular-nums">1 INR = 100 paise</span>).
              All rates are integer basis points (<span className="tabular-nums">1% = 100 bps</span>,
              so <span className="tabular-nums">7.50% = 750 bps</span>). Calculations use exact
              integer arithmetic with round-half-up, never floating point currency math.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold text-navy">2. Commission routes</h2>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-border bg-background/60 p-4">
                <h3 className="text-sm font-semibold text-navy">DIRECT</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  The builder pays the partner directly under a written mandate. Platform retention
                  is always <span className="font-medium tabular-nums">0 bps</span> and tier
                  discounts do not apply.
                </p>
              </div>
              <div className="rounded-lg border border-border bg-background/60 p-4">
                <h3 className="text-sm font-semibold text-navy">PLATFORM</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  The builder pays DealKarta, which retains its tier-adjusted share and pays the
                  partner after receipt and verification under the applicable mandate terms.
                </p>
              </div>
            </div>
          </section>

          <section>
            <h2 className="text-base font-semibold text-navy">3. Partner tiers</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Tiers are based on strictly prior non-cancelled bookings verified in the trailing{' '}
              <span className="tabular-nums">90 days</span>. Tier discounts apply only to PLATFORM
              mandates that allow tier discounts.
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[420px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">Tier</th>
                    <th className="py-2 pr-4 font-medium">Verified bookings (90 days)</th>
                    <th className="py-2 pr-4 font-medium">Retention bps</th>
                    <th className="py-2 font-medium">Retention rate</th>
                  </tr>
                </thead>
                <tbody>
                  {TIERS.map((row) => (
                    <tr key={row.tier} className="border-b border-border/60 last:border-0">
                      <td className="py-2.5 pr-4 font-semibold text-navy">{row.tier}</td>
                      <td className="py-2.5 pr-4 text-muted-foreground tabular-nums">
                        {row.bookings}
                      </td>
                      <td className="py-2.5 pr-4 font-medium text-navy tabular-nums">
                        {row.retentionBps}
                      </td>
                      <td className="py-2.5 font-medium text-navy tabular-nums">{row.percent}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 className="text-base font-semibold text-navy">4. Mandate versioning</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Each project can have an active DIRECT mandate, a PLATFORM mandate, or both. When
              terms change, DealKarta operations creates a new version inside a transaction: the
              previous active row is closed with an effective end timestamp, its original rates
              remain untouched, and a new version becomes active. Existing snapshots never change
              when a later mandate version is created.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold text-navy">5. Ledger and payouts</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Commission activity is recorded in an append-only ledger with unique idempotency
              keys. There is no stored wallet balance; balances derive from ledger entries.
              Corrections are made by appending reversing entries, never by editing or deleting
              existing rows. Payouts are manual compliant bank transfers recorded by operations
              with payment UTR and invoice references.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold text-navy">6. Projections shown in portals</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Partner project views show the active mandate and projected gross commission and
              partner share based on the price range and the partner&apos;s current tier. These
              projections are indicative and do not replace the applicable mandate snapshot. See
              the{' '}
              <Link href="/legal/terms" className="font-medium text-emerald hover:underline">
                terms of use
              </Link>{' '}
              for more information.
            </p>
          </section>
        </CardContent>
      </Card>
    </div>
  );
}
