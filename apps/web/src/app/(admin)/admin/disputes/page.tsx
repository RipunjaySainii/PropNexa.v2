import type { Metadata } from 'next';
import { ADMIN_ROLES } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { ADMIN_TABS } from '@/components/portal-tabs';
import { AdminDisputesClient } from './disputes-client';

export const metadata: Metadata = {
  title: 'Admin dispute resolution',
  description:
    'Review partner lead disputes and record mandatory resolution notes with resulting lead statuses.',
};

export default function AdminDisputesPage() {
  return (
    <PortalGuard allowedRoles={ADMIN_ROLES} requireMfa>
      <PortalShell
        title="Dispute resolution"
        description="Review lead disputes raised by partners, resolve with a mandatory note and apply the resulting lead status. Admin routes require TOTP MFA."
        tabs={ADMIN_TABS}
      >
        <AdminDisputesClient />
      </PortalShell>
    </PortalGuard>
  );
}
