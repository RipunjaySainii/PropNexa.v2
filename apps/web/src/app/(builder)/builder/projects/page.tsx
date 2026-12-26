import type { Metadata } from 'next';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { BUILDER_TABS } from '@/components/portal-tabs';
import { BuilderProjectsClient } from './projects-client';

export const metadata: Metadata = {
  title: 'Builder projects',
  description:
    'Create and manage projects, units, inventory, media and RERA details for operations review.',
};

export default function BuilderProjectsPage() {
  return (
    <PortalGuard allowedRoles={['BUILDER_USER']}>
      <PortalShell
        title="Builder projects"
        description="Draft projects, manage units and approved media, satisfy the RERA gate and submit for DealKarta operations review."
        tabs={BUILDER_TABS}
      >
        <BuilderProjectsClient />
      </PortalShell>
    </PortalGuard>
  );
}
