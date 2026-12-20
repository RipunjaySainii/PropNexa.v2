import type { Metadata } from 'next';
import { PARTNER_ROLES } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { PARTNER_TABS } from '@/components/portal-tabs';
import { PartnerEarningsClient } from './earnings-client';

export const metadata: Metadata = {
  title: 'Partner earnings',
  description:
    'Review your commission ledger summary from v_partner_commission_summary, transaction history and downloadable CSV statement.',
};

export default function PartnerEarningsPage() {
  return (
    <PortalGuard allowedRoles={PARTNER_ROLES}>
      <PortalShell
        title="Earnings &amp; commission statement"
        description="Summary figures are derived strictly from the append-only commission ledger view. Download your own CSV statement any time."
        tabs={PARTNER_TABS}
      >
        <PartnerEarningsClient />
      </PortalShell>
    </PortalGuard>
  );
}
