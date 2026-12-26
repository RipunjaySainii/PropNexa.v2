import type { Metadata } from 'next';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { BUILDER_TABS } from '@/components/portal-tabs';
import { BuilderProfileClient } from './profile-client';

export const metadata: Metadata = {
  title: 'Builder company profile',
  description: 'Manage your DealKarta builder company profile and view verification status.',
};

export default function BuilderProfilePage() {
  return (
    <PortalGuard allowedRoles={['BUILDER_USER']}>
      <PortalShell
        title="Builder company profile"
        description="Keep your company and authorized signatory details current. Verification status is controlled by DealKarta operations."
        tabs={BUILDER_TABS}
      >
        <BuilderProfileClient />
      </PortalShell>
    </PortalGuard>
  );
}
