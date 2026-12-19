import type { Metadata } from 'next';
import { ADMIN_ROLES } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { ADMIN_TABS } from '@/components/portal-tabs';
import { AdminBuildersClient } from './builders-client';

export const metadata: Metadata = {
  title: 'Admin builder verification queue',
  description: 'Review builder company profiles, documents and verification status.',
};

export default function AdminBuildersPage() {
  return (
    <PortalGuard allowedRoles={ADMIN_ROLES} requireMfa>
      <PortalShell
        title="Builder verification queue"
        description="Review builder legal entities, authorized signatories and compliance documents before approval."
        tabs={ADMIN_TABS}
      >
        <AdminBuildersClient />
      </PortalShell>
    </PortalGuard>
  );
}
