import type { Metadata } from 'next';
import { PARTNER_ROLES } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { PARTNER_TABS } from '@/components/portal-tabs';
import { PartnerProfileClient } from './profile-client';

export const metadata: Metadata = {
  title: 'Partner profile & KYC',
  description: 'Manage your DealKarta partner profile, payout details and KYC documents.',
};

export default function PartnerProfilePage() {
  return (
    <PortalGuard allowedRoles={PARTNER_ROLES}>
      <PortalShell
        title="Partner profile & KYC"
        description="Keep your profile accurate, upload required KYC documents and track your KYC review status."
        tabs={PARTNER_TABS}
      >
        <PartnerProfileClient />
      </PortalShell>
    </PortalGuard>
  );
}
