import type { Metadata } from 'next';
import { ADMIN_ROLES } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { ADMIN_TABS } from '@/components/portal-tabs';
import { AdminProjectsClient } from './projects-client';

export const metadata: Metadata = {
  title: 'Admin project approval queue',
  description: 'Review submitted projects, RERA compliance, media approvals and featured placement.',
};

export default function AdminProjectsPage() {
  return (
    <PortalGuard allowedRoles={ADMIN_ROLES} requireMfa>
      <PortalShell
        title="Project approval queue"
        description="Approve, reject, pause, resume or archive projects; explicitly approve partner-facing media and manage featured placement."
        tabs={ADMIN_TABS}
      >
        <AdminProjectsClient />
      </PortalShell>
    </PortalGuard>
  );
}
