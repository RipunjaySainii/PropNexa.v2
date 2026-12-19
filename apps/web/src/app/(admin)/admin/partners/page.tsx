import type { Metadata } from 'next';
import { ADMIN_ROLES } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { ADMIN_TABS } from '@/components/portal-tabs';
import { AdminPartnersClient } from './partners-client';

export const metadata: Metadata = {
  title: 'Admin partner KYC queue',
  description: 'Review partner KYC submissions, documents and verification status.',
};

export default function AdminPartnersPage() {
  return (
    <PortalGuard allowedRoles={ADMIN_ROLES} requireMfa>
      <PortalShell
        title="Partner KYC review queue"
        description="Review partner profiles, KYC documents and approve, reject, request re-upload or suspend access."
        tabs={ADMIN_TABS}
      >
        <AdminPartnersClient />
      </PortalShell>
    </PortalGuard>
  );
}
