import type { Metadata } from 'next';
import { PARTNER_ROLES } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { PARTNER_TABS } from '@/components/portal-tabs';
import { PartnerSupportClient } from './support-client';

export const metadata: Metadata = {
  title: 'Partner support & disputes',
  description:
    'Raise and track lead disputes and general support tickets from your DealKarta partner account.',
};

export default function PartnerSupportPage() {
  return (
    <PortalGuard allowedRoles={PARTNER_ROLES}>
      <PortalShell
        title="Support & disputes"
        description="Open disputes against your own leads, review operations resolutions and raise general support tickets."
        tabs={PARTNER_TABS}
      >
        <PartnerSupportClient />
      </PortalShell>
    </PortalGuard>
  );
}
