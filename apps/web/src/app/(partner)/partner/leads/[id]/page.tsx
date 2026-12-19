import type { Metadata } from 'next';
import { PARTNER_ROLES } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { PARTNER_TABS } from '@/components/portal-tabs';
import { PartnerLeadDetailClient } from './lead-detail-client';

export const metadata: Metadata = {
  title: 'Lead snapshot & timeline',
  description:
    'Inspect a lead’s locked commercial terms snapshot, buyer consent proof and append-only status timeline.',
};

interface PartnerLeadDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function PartnerLeadDetailPage({ params }: PartnerLeadDetailPageProps) {
  const { id } = await params;

  return (
    <PortalGuard allowedRoles={PARTNER_ROLES}>
      <PortalShell
        title="Lead details"
        description="Immutable commercial snapshot, DPDP consent proof and the status timeline for your lead."
        tabs={PARTNER_TABS}
      >
        <PartnerLeadDetailClient leadId={id} />
      </PortalShell>
    </PortalGuard>
  );
}
