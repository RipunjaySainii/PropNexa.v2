import type { Metadata } from 'next';
import { ADMIN_ROLES } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { ADMIN_TABS } from '@/components/portal-tabs';
import { AdminLedgerClient } from './ledger-client';

export const metadata: Metadata = {
  title: 'Admin commission ledger',
  description:
    'Filter the append-only commission ledger across partners and bookings and append manual UTR payout, TDS, GST, received-from-builder and adjustment entries.',
};

export default function AdminLedgerPage() {
  return (
    <PortalGuard allowedRoles={ADMIN_ROLES} requireMfa>
      <PortalShell
        title="Commission ledger"
        description="Append-only ledger across every booking and partner. Filter by entry type, bucket, route, partner, booking or search, and append manual payout/tax entries with idempotency keys. Admin routes require TOTP MFA."
        tabs={ADMIN_TABS}
      >
        <AdminLedgerClient />
      </PortalShell>
    </PortalGuard>
  );
}
