import type { Metadata } from 'next';
import { ADMIN_ROLES, BOOKING_STATUSES, type BookingStatus } from '@propnexa/shared';
import { PortalGuard } from '@/components/portal-guard';
import { PortalShell } from '@/components/portal-shell';
import { ADMIN_TABS } from '@/components/portal-tabs';
import { AdminBookingsClient } from './bookings-client';

export const metadata: Metadata = {
  title: 'Admin bookings',
  description:
    'Filter builder bookings, verify SUBMITTED bookings to lock tier and commission snapshots, and cancel bookings with append-only reversing ledger rows.',
};

interface AdminBookingsPageProps {
  searchParams: Promise<{ status?: string | string[] }>;
}

export default async function AdminBookingsPage({ searchParams }: AdminBookingsPageProps) {
  const params = await searchParams;
  const rawStatus = typeof params.status === 'string' ? params.status : undefined;
  const initialStatus = (BOOKING_STATUSES as readonly string[]).includes(rawStatus ?? '')
    ? (rawStatus as BookingStatus)
    : undefined;

  return (
    <PortalGuard allowedRoles={ADMIN_ROLES} requireMfa>
      <PortalShell
        title="Booking verification &amp; cancellation"
        description="Verify SUBMITTED bookings to lock tier and commission math permanently, or cancel bookings with append-only reversing ledger entries. Admin routes require TOTP MFA."
        tabs={ADMIN_TABS}
      >
        <AdminBookingsClient initialStatus={initialStatus} />
      </PortalShell>
    </PortalGuard>
  );
}
