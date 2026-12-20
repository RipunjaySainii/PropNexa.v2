import type { Metadata } from 'next';
import { ADMIN_ROLES } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { ADMIN_TABS } from '@/components/portal-tabs';
import { AdminDashboardClient } from './dashboard-client';

export const metadata: Metadata = {
  title: 'Admin dashboard',
  description:
    'Operations overview of pending KYC, builder and project reviews, SLA-breached leads, open disputes, bookings awaiting verification and expiring compliance documents.',
};

export default function AdminDashboardPage() {
  return (
    <PortalGuard allowedRoles={ADMIN_ROLES} requireMfa>
      <PortalShell
        title="Operations dashboard"
        description="Pending queues across KYC, builders, projects, leads, disputes, booking verification and expiring compliance. Admin routes require TOTP MFA."
        tabs={ADMIN_TABS}
      >
        <AdminDashboardClient />
      </PortalShell>
    </PortalGuard>
  );
}
