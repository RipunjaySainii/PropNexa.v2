import type { Metadata } from 'next';
import { PARTNER_ROLES } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { PARTNER_TABS } from '@/components/portal-tabs';
import { PartnerProjectsClient } from './projects-client';

export const metadata: Metadata = {
  title: 'Partner projects',
  description:
    'Review live projects and active DIRECT and PLATFORM commission mandate projections for approved partners.',
};

export default function PartnerProjectsPage() {
  return (
    <PortalGuard allowedRoles={PARTNER_ROLES}>
      <PortalShell
        title="Partner projects"
        description="Live projects with active commission mandates. KYC approval is required before commercial terms are shown."
        tabs={PARTNER_TABS}
      >
        <PartnerProjectsClient />
      </PortalShell>
    </PortalGuard>
  );
}
