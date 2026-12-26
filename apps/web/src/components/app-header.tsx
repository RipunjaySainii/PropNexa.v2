'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LogOut, ShieldCheck } from 'lucide-react';
import { isAdminRole, isPartnerRole } from '@propnexa/shared';
import { BRAND_MARK_ALT, BRAND_NAME, BRAND_TAGLINE } from '@/lib/brand';
import { cn } from '@/lib/utils';
import { useAuth } from './auth-provider';
import { Button } from './ui/button';

const PUBLIC_LINKS = [
  { href: '/', label: 'Home' },
  { href: '/projects', label: 'Projects' },
  { href: '/how-it-works', label: 'How it works' },
  { href: '/partner-with-us', label: 'For builders' },
];

export function AppHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isLoading, logout } = useAuth();

  const roleLinks: Array<{ href: string; label: string }> = [];
  if (user) {
    if (isPartnerRole(user.role)) {
      roleLinks.push(
        { href: '/partner/projects', label: 'Partner projects' },
        { href: '/partner/profile', label: 'Partner profile' },
      );
    } else if (user.role === 'BUILDER_USER') {
      roleLinks.push(
        { href: '/builder/projects', label: 'Builder projects' },
        { href: '/builder/profile', label: 'Builder profile' },
      );
    } else if (isAdminRole(user.role)) {
      roleLinks.push({ href: '/admin/partners', label: 'Admin queues' });
    }
  }
  const navLinks = [...PUBLIC_LINKS, ...roleLinks];

  async function handleLogout() {
    await logout();
    router.push('/login');
  }

  return (
    <header className="bg-navy text-white">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
        <div className="flex items-center justify-between gap-3">
          <Link href="/" className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-white p-0.5 shadow-sm ring-1 ring-white/20">
              <Image
                src="/brand/dealkarta-mark.png"
                alt={BRAND_MARK_ALT}
                width={40}
                height={40}
                preload
                fetchPriority="high"
                className="h-full w-full object-contain"
              />
            </span>
            <span className="flex min-w-0 flex-col leading-none">
              <span className="truncate text-base font-semibold tracking-tight text-white">
                {BRAND_NAME}
              </span>
              <span className="mt-1 hidden text-[10px] uppercase tracking-[0.18em] text-white/60 sm:block">
                {BRAND_TAGLINE}
              </span>
            </span>
          </Link>
          {isLoading ? (
            <span className="text-xs text-white/60 lg:hidden">Checking session.</span>
          ) : user ? (
            <span className="flex items-center gap-1 text-xs text-emerald lg:hidden">
              <ShieldCheck className="h-3.5 w-3.5" />
              Signed in
            </span>
          ) : null}
        </div>

        <nav className="flex flex-wrap items-center gap-1">
          {navLinks.map((link) => {
            const active =
              link.href === '/'
                ? pathname === '/'
                : pathname === link.href ||
                  pathname.startsWith(`${link.href}/`) ||
                  (link.href === '/admin/partners' && pathname.startsWith('/admin/'));
            return (
              <Link
                key={link.href}
                href={link.href}
                className={cn(
                  'rounded-md px-3 py-1.5 text-sm text-white/75 transition-colors hover:bg-white/10 hover:text-white',
                  active && 'bg-white/10 text-white',
                )}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
          {isLoading ? (
            <span className="text-xs tabular-nums text-white/60">Checking session.</span>
          ) : user ? (
            <>
              <div className="flex flex-col items-start leading-tight lg:items-end">
                <span className="max-w-[180px] truncate text-sm font-medium">
                  {user.fullName}
                </span>
                <span className="font-mono text-[10px] uppercase tracking-wide text-emerald tabular-nums">
                  {user.role}
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-white hover:bg-white/10"
                onClick={() => void handleLogout()}
              >
                <LogOut className="h-4 w-4" />
                Logout
              </Button>
            </>
          ) : (
            <>
              <Link
                href="/register"
                className="rounded-md px-3 py-1.5 text-sm text-white/80 transition-colors hover:bg-white/10 hover:text-white"
              >
                Register
              </Link>
              <Link
                href="/login"
                className="rounded-md bg-emerald px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-emerald/90"
              >
                Sign in
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
