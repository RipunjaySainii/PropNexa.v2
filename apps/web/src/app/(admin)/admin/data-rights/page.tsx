import type { Metadata } from 'next';
import { ADMIN_ROLES } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { ADMIN_TABS } from '@/components/portal-tabs';
import { AdminDataRightsClient } from './data-rights-client';

export const metadata: Metadata = {
  title: 'Admin data-rights queue',
  description:
    'Review partner erasure, correction and consent-withdrawal requests with MFA-protected operations actions.',
};

export default function AdminDataRightsPage() {
  return (
    <PortalGuard allowedRoles={ADMIN_ROLES} requireMfa>
      <PortalShell
        title="Data-rights queue"
        description="Review erasure, correction and consent-withdrawal requests raised by partners. Every decision writes an immutable audit log; protected commercial records are never deleted. Admin routes require TOTP MFA."
        tabs={ADMIN_TABS}
      >
        <AdminDataRightsClient />
      </PortalShell>
    </PortalGuard>
  );
}
