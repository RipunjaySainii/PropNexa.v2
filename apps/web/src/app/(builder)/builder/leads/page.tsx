import type { Metadata } from 'next';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { BUILDER_TABS } from '@/components/portal-tabs';
import { BuilderLeadsClient } from './leads-client';

export const metadata: Metadata = {
  title: 'Builder lead inbox',
  description:
    'Review consented buyer leads with SLA countdowns, same-builder warning badges and accept, reject or milestone actions.',
};

export default function BuilderLeadsPage() {
  return (
    <PortalGuard allowedRoles={['BUILDER_USER']}>
      <PortalShell
        title="Builder leads"
        description="Leads strictly scoped to your builder organisation. Accept or reject within the 48-hour SLA and move accepted leads through site visits and negotiation."
        tabs={BUILDER_TABS}
      >
        <BuilderLeadsClient />
      </PortalShell>
    </PortalGuard>
  );
}
