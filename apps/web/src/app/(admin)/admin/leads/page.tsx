import type { Metadata } from 'next';
import { ADMIN_ROLES } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { ADMIN_TABS } from '@/components/portal-tabs';
import { AdminLeadsClient } from './leads-client';

export const metadata: Metadata = {
  title: 'Admin lead oversight',
  description:
    'Search all leads, inspect locked commercial snapshots, duplicate warnings, SLA breaches and apply audited status overrides.',
};

export default function AdminLeadsPage() {
  return (
    <PortalGuard allowedRoles={ADMIN_ROLES} requireMfa>
      <PortalShell
        title="Lead oversight"
        description="Global lead search with immutable snapshot inspection, consent proof, dispute links and audited status overrides. Admin routes require TOTP MFA."
        tabs={ADMIN_TABS}
      >
        <AdminLeadsClient />
      </PortalShell>
    </PortalGuard>
  );
}
