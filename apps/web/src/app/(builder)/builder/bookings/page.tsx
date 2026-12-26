import type { Metadata } from 'next';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { BUILDER_TABS } from '@/components/portal-tabs';
import { BuilderBookingsClient } from './bookings-client';

export const metadata: Metadata = {
  title: 'Builder bookings',
  description:
    'Record buyer bookings against accepted leads, track provisional commission estimates and confirm builder payables for operations verification.',
};

export default function BuilderBookingsPage() {
  return (
    <PortalGuard allowedRoles={['BUILDER_USER']}>
      <PortalShell
        title="Bookings"
        description="Record bookings for accepted leads in your organisation. Each booking starts SUBMITTED with a provisional ESTIMATED ledger entry until DealKarta operations verifies it."
        tabs={BUILDER_TABS}
      >
        <BuilderBookingsClient />
      </PortalShell>
    </PortalGuard>
  );
}
