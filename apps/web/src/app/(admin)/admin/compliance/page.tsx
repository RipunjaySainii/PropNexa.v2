import type { Metadata } from 'next';
import { ADMIN_ROLES } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { ADMIN_TABS } from '@/components/portal-tabs';
import { AdminComplianceClient } from './compliance-client';

export const metadata: Metadata = {
  title: 'Admin compliance expiring',
  description: 'Monitor compliance documents and project RERA registrations expiring within 30 days.',
};

export default function AdminCompliancePage() {
  return (
    <PortalGuard allowedRoles={ADMIN_ROLES} requireMfa>
      <PortalShell
        title="Expiring compliance"
        description="Documents and project RERA registrations with expiry dates within the next 30 days (or already expired)."
        tabs={ADMIN_TABS}
      >
        <AdminComplianceClient />
      </PortalShell>
    </PortalGuard>
  );
}
