import type { Metadata } from 'next';
import type { CommissionRoute } from '@propnexa/shared';
import { PARTNER_ROLES } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { PARTNER_TABS } from '@/components/portal-tabs';
import { PartnerLeadsClient } from './leads-client';

export const metadata: Metadata = {
  title: 'Partner leads',
  description:
    'Register consent-verified buyer leads with locked commission snapshots and track their builder SLA and milestone progress.',
};

interface PartnerLeadsPageProps {
  searchParams: Promise<{
    projectId?: string | string[];
    route?: string | string[];
  }>;
}

export default async function PartnerLeadsPage({ searchParams }: PartnerLeadsPageProps) {
  const params = await searchParams;
  const projectId = typeof params.projectId === 'string' ? params.projectId : undefined;
  const rawRoute = typeof params.route === 'string' ? params.route : undefined;
  const route: CommissionRoute | undefined =
    rawRoute === 'DIRECT' || rawRoute === 'PLATFORM' ? rawRoute : undefined;

  return (
    <PortalGuard allowedRoles={PARTNER_ROLES}>
      <PortalShell
        title="Buyer leads"
        description="Register DPDP consent-verified buyer leads and follow every lead through builder acceptance, SLA windows and disputes."
        tabs={PARTNER_TABS}
      >
        <PartnerLeadsClient initialProjectId={projectId} initialRoute={route} />
      </PortalShell>
    </PortalGuard>
  );
}
