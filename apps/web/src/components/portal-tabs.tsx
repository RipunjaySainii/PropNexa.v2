'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

export function PortalTabs({
  items,
}: {
  items: Array<{ href: string; label: string }>;
}) {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Portal sections"
      className="flex flex-wrap gap-1 rounded-xl border border-border bg-white p-1.5 shadow-sm"
    >
      {items.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              'rounded-lg px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-background hover:text-navy',
              active && 'bg-navy text-white hover:bg-navy hover:text-white',
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export const PARTNER_TABS = [
  { href: '/partner/dashboard', label: 'Dashboard' },
  { href: '/partner/projects', label: 'Project terms' },
  { href: '/partner/leads', label: 'Leads' },
  { href: '/partner/bookings', label: 'Bookings' },
  { href: '/partner/earnings', label: 'Earnings' },
  { href: '/partner/support', label: 'Support & disputes' },
  { href: '/partner/profile', label: 'Profile & KYC' },
];

export const BUILDER_TABS = [
  { href: '/builder/dashboard', label: 'Dashboard' },
  { href: '/builder/leads', label: 'Leads' },
  { href: '/builder/bookings', label: 'Bookings' },
  { href: '/builder/projects', label: 'Projects' },
  { href: '/builder/profile', label: 'Company profile' },
];

export const ADMIN_TABS = [
  { href: '/admin/dashboard', label: 'Dashboard' },
  { href: '/admin/partners', label: 'Partners' },
  { href: '/admin/builders', label: 'Builders' },
  { href: '/admin/projects', label: 'Projects' },
  { href: '/admin/mandates', label: 'Mandates' },
  { href: '/admin/leads', label: 'Leads' },
  { href: '/admin/bookings', label: 'Bookings' },
  { href: '/admin/ledger', label: 'Ledger' },
  { href: '/admin/disputes', label: 'Disputes' },
  { href: '/admin/data-rights', label: 'Data rights' },
  { href: '/admin/compliance', label: 'Compliance' },
  { href: '/admin/audit', label: 'Audit' },
];
