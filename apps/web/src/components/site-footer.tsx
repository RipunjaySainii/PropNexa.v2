import Link from 'next/link';

const FOOTER_COLUMNS: Array<{
  heading: string;
  links: Array<{ href: string; label: string }>;
}> = [
  {
    heading: 'Discover',
    links: [
      { href: '/projects', label: 'Live projects' },
      { href: '/how-it-works', label: 'How it works' },
    ],
  },
  {
    heading: 'For partners',
    links: [
      { href: '/become-a-freelancer', label: 'Become a freelancer' },
      { href: '/join-as-dealer', label: 'Join as a dealer' },
      { href: '/register', label: 'Create partner account' },
    ],
  },
  {
    heading: 'For builders',
    links: [
      { href: '/partner-with-us', label: 'Partner with us' },
      { href: '/login', label: 'Builder sign in' },
    ],
  },
  {
    heading: 'Company & legal',
    links: [
      { href: '/about', label: 'About PropNexa' },
      { href: '/legal/terms', label: 'Terms of use' },
      { href: '/legal/privacy', label: 'Privacy policy' },
      { href: '/legal/commission-policy', label: 'Commission policy' },
      { href: '/legal/rera-disclosure', label: 'RERA disclosure' },
      { href: '/legal/grievance', label: 'Grievance redressal' },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-white">
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid gap-8 md:grid-cols-[1.2fr_2fr]">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald text-sm font-bold text-white">
                P
              </span>
              <span className="flex flex-col leading-none">
                <span className="text-base font-semibold tracking-tight text-navy">PropNexa</span>
                <span className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                  Real estate partner marketplace
                </span>
              </span>
            </div>
            <p className="mt-3 max-w-xs text-xs leading-relaxed text-muted-foreground">
              Your Network. Your Clients. Your Commission. Verified partners, state-aware RERA
              disclosure and transparent versioned commission mandates.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
            {FOOTER_COLUMNS.map((column) => (
              <div key={column.heading}>
                <p className="text-xs font-semibold uppercase tracking-wide text-navy">
                  {column.heading}
                </p>
                <ul className="mt-3 space-y-2">
                  {column.links.map((link) => (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        className="text-xs text-muted-foreground transition-colors hover:text-emerald"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-8 flex flex-col gap-1 border-t border-border pt-5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getFullYear()} PropNexa · Pilot platform</span>
          <span className="font-mono tabular-nums">API v1</span>
        </div>
      </div>
    </footer>
  );
}
