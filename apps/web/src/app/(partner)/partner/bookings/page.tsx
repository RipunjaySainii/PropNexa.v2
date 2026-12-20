import type { Metadata } from 'next';
import { PARTNER_ROLES } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { PARTNER_TABS } from '@/components/portal-tabs';
import { PartnerBookingsClient } from './bookings-client';

export const metadata: Metadata = {
  title: 'Partner bookings',
  description:
    'Track bookings recorded by builders for your leads with immutable tier and commission snapshots once verified.',
};

export default function PartnerBookingsPage() {
  return (
    <PortalGuard allowedRoles={PARTNER_ROLES}>
      <PortalShell
        title="Bookings"
        description="Bookings recorded against your leads. Each verified booking carries a permanent tier and commission snapshot that cancellations never rewrite."
        tabs={PARTNER_TABS}
      >
        <PartnerBookingsClient />
      </PortalShell>
    </PortalGuard>
  );
}
