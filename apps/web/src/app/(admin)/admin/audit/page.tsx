import type { Metadata } from 'next';
import { ADMIN_ROLES } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { ADMIN_TABS } from '@/components/portal-tabs';
import { AdminAuditClient } from './audit-client';

export const metadata: Metadata = {
  title: 'Admin audit log',
  description:
    'Search and filter immutable audit logs across authentication, KYC, project review, lead, booking and ledger actions.',
};

export default function AdminAuditPage() {
  return (
    <PortalGuard allowedRoles={ADMIN_ROLES} requireMfa>
      <PortalShell
        title="Audit log"
        description="Immutable audit trail of privileged and compliance-sensitive actions. Filter by actor, action, entity, date range or free-text search. Admin routes require TOTP MFA."
        tabs={ADMIN_TABS}
      >
        <AdminAuditClient />
      </PortalShell>
    </PortalGuard>
  );
}
