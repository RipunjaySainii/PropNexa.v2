import type { Metadata } from 'next';
import { ADMIN_ROLES } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { ADMIN_TABS } from '@/components/portal-tabs';
import { AdminMandatesClient } from './mandates-client';

export const metadata: Metadata = {
  title: 'Admin commission mandates',
  description: 'Create immutable versioned commission mandates for builder projects.',
};

export default function AdminMandatesPage() {
  return (
    <PortalGuard allowedRoles={ADMIN_ROLES} requireMfa>
      <PortalShell
        title="Commission mandates"
        description="Publish new mandate versions without mutating historic rows. Previous active versions are closed with an effective-to timestamp and retain their original bps values."
        tabs={ADMIN_TABS}
      >
        <AdminMandatesClient />
      </PortalShell>
    </PortalGuard>
  );
}
