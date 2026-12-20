import type { Metadata } from 'next';
import { PARTNER_ROLES } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { PARTNER_TABS } from '@/components/portal-tabs';
import { PartnerDashboardClient } from './dashboard-client';

export const metadata: Metadata = {
  title: 'Partner dashboard',
  description:
    'Track your lead pipeline, rolling 90-day verified bookings, partner tier progress and commission ledger totals.',
};

export default function PartnerDashboardPage() {
  return (
    <PortalGuard allowedRoles={PARTNER_ROLES}>
      <PortalShell
        title="Partner dashboard"
        description="Your live lead pipeline, rolling 90-day verified booking tier progress and commission ledger summary derived from the append-only ledger."
        tabs={PARTNER_TABS}
      >
        <PartnerDashboardClient />
      </PortalShell>
    </PortalGuard>
  );
}
