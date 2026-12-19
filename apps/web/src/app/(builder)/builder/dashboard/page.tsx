import type { Metadata } from 'next';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { BUILDER_TABS } from '@/components/portal-tabs';
import { BuilderDashboardClient } from './dashboard-client';

export const metadata: Metadata = {
  title: 'Builder dashboard',
  description:
    'Track pending SLA leads, expiring SLA alerts, site visits and bookings awaiting operations verification.',
};

export default function BuilderDashboardPage() {
  return (
    <PortalGuard allowedRoles={['BUILDER_USER']}>
      <PortalShell
        title="Builder dashboard"
        description="Live SLA queue, lead pipeline counts and site-visit activity for your builder organisation."
        tabs={BUILDER_TABS}
      >
        <BuilderDashboardClient />
      </PortalShell>
    </PortalGuard>
  );
}
