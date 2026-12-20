import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { AuthProvider } from '@/components/auth-provider';
import { AppHeader } from '@/components/app-header';
import { SiteFooter } from '@/components/site-footer';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

function resolveSiteUrl(): URL {
  const raw = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed;
  } catch {
    // fall through to local default
  }
  return new URL('http://localhost:3000');
}

const SITE_DESCRIPTION =
  'PropNexa is a real estate partner marketplace connecting verified freelancers, dealers and builders with state-aware RERA disclosure and transparent, mandate-backed commission terms.';

export const metadata: Metadata = {
  metadataBase: resolveSiteUrl(),
  applicationName: 'PropNexa',
  title: {
    default: 'PropNexa — Your Network. Your Clients. Your Commission.',
    template: '%s · PropNexa',
  },
  description: SITE_DESCRIPTION,
  robots: { index: true, follow: true },
  openGraph: {
    type: 'website',
    siteName: 'PropNexa',
    title: 'PropNexa — Your Network. Your Clients. Your Commission.',
    description: SITE_DESCRIPTION,
    locale: 'en_IN',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'PropNexa — Your Network. Your Clients. Your Commission.',
    description: SITE_DESCRIPTION,
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body
        className={`${inter.variable} min-h-screen bg-background font-sans text-foreground antialiased`}
      >
        <AuthProvider>
          <div className="flex min-h-screen flex-col">
            <AppHeader />
            <main className="flex-1">{children}</main>
            <SiteFooter />
          </div>
        </AuthProvider>
      </body>
    </html>
  );
}
