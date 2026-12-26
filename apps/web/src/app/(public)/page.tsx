import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowRight,
  Building2,
  FileCheck2,
  Handshake,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { PublicProjectListItemDto } from '@propnexa/shared';
import { ProjectCard } from '@/components/project-card';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { BRAND_NAME, BRAND_TAGLINE } from '@/lib/brand';
import { fetchPublicApi } from '@/lib/public-api';
import { fetchReference } from '@/lib/reference';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: {
    absolute: `${BRAND_NAME} — ${BRAND_TAGLINE}`,
  },
  description: `Discover live residential, commercial and plotted projects on ${BRAND_NAME}. Verified partners, state-aware RERA disclosure and transparent, mandate-backed commission terms.`,
  alternates: { canonical: '/' },
};

const BENEFITS = [
  {
    icon: ShieldCheck,
    title: 'State-aware RERA checks',
    description:
      'Registration details, authorities and portal links follow each state’s configuration — including Gujarat Order 108 short codes and QR disclosure.',
  },
  {
    icon: FileCheck2,
    title: 'Versioned commission mandates',
    description:
      'Every project carries explicit DIRECT or PLATFORM mandate versions. New terms create a new version and close the previous one without rewriting history.',
  },
  {
    icon: Users,
    title: 'Verified partner onboarding',
    description:
      'Partners register free, complete profile and KYC review, and only APPROVED partners can view commercial commission terms.',
  },
  {
    icon: Building2,
    title: 'Builder project workspace',
    description:
      'Builders manage project details, unit inventory and media in one portal. Admin review controls what appears on the public catalog.',
  },
];

const STEPS = [
  {
    title: 'Create your free account',
    description:
      'Freelancers, consultants and dealers register with email OTP verification and select their primary city.',
  },
  {
    title: 'Complete KYC review',
    description:
      'Upload PAN and government ID documents. Operations reviews your profile and approves access.',
  },
  {
    title: 'Explore live projects',
    description:
      'Approved partners see live projects with active DIRECT and PLATFORM commission mandates and projected shares.',
  },
  {
    title: 'Work under clear terms',
    description:
      'Commission rates, qualifying events and timelines are recorded per mandate version so expectations stay transparent.',
  },
];

export default async function HomePage() {
  const [reference, featured, latest] = await Promise.all([
    fetchReference(),
    fetchPublicApi<{ data: PublicProjectListItemDto[]; meta?: { total: number } }>(
      '/public/projects?featured=true&limit=3',
    ),
    fetchPublicApi<{ data: PublicProjectListItemDto[]; meta?: { total: number } }>(
      '/public/projects?limit=3',
    ),
  ]);

  const featuredList = featured?.data ?? [];
  const projects = featuredList.length > 0 ? featuredList : (latest?.data ?? []);
  const totalLive = latest?.meta?.total;
  const catalogUnavailable = latest === null && featured === null;

  return (
    <div className="pb-14">
      {/* Hero */}
      <section className="border-b border-border bg-gradient-to-b from-white to-background">
        <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
          <div className="max-w-3xl">
            <Badge variant="emerald">Real estate partner marketplace</Badge>
            <h1 className="mt-4 text-3xl font-semibold tracking-tight text-navy sm:text-5xl">
              Your Real Estate Business Starts Here.
            </h1>
            <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
              {BRAND_NAME} brings verified partners, builders and platform operations onto one
              transparent marketplace. Discover live projects, review clear mandate-backed
              commission routes and manage approvals in role-scoped portals.
            </p>
            <p className="mt-2 text-sm font-medium text-emerald">
              {BRAND_TAGLINE}
            </p>
          </div>

          <form
            action="/projects"
            method="get"
            className="mt-8 grid gap-3 rounded-2xl border border-border bg-white p-4 shadow-sm sm:grid-cols-[1.4fr_1fr_1fr_auto] sm:items-end"
          >
            <div className="flex flex-col gap-1.5">
              <label htmlFor="home-search" className="text-xs font-medium text-navy">
                Search projects
              </label>
              <input
                id="home-search"
                name="search"
                type="search"
                placeholder="Project, locality or builder"
                className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm text-foreground shadow-sm placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="home-city" className="text-xs font-medium text-navy">
                City
              </label>
              <select
                id="home-city"
                name="city"
                className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">All cities</option>
                {reference?.regions.map((region) => (
                  <optgroup key={region.id} label={region.name}>
                    {region.cities.map((city) => (
                      <option key={city.id} value={city.slug}>
                        {city.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="home-category" className="text-xs font-medium text-navy">
                Category
              </label>
              <select
                id="home-category"
                name="category"
                className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">All categories</option>
                {reference?.propertyCategories.map((category) => (
                  <option key={category.id} value={category.slug}>
                    {category.name}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className={buttonVariants({ variant: 'accent', size: 'default' })}>
              <Search className="h-4 w-4" />
              Search
            </button>
          </form>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Link href="/projects" className={buttonVariants({ variant: 'default' })}>
              Browse live projects
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link href="/register" className={buttonVariants({ variant: 'outline' })}>
              Create free partner account
            </Link>
          </div>
        </div>
      </section>

      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
        {/* Benefits */}
        <section className="mt-12">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-semibold tracking-tight text-navy">
              Built for transparent property partnerships
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              A focused platform for onboarding, project discovery and commission clarity.
            </p>
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {BENEFITS.map((benefit) => {
              const Icon = benefit.icon;
              return (
                <Card key={benefit.title} className="h-full">
                  <CardHeader className="pb-2">
                    <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-emerald/10 text-emerald">
                      <Icon className="h-5 w-5" />
                    </span>
                    <CardTitle className="text-base">{benefit.title}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {benefit.description}
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>

        {/* How it works */}
        <section className="mt-14 rounded-2xl border border-border bg-white p-6 sm:p-8">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-navy">How it works</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Four clear steps from registration to working under recorded mandate terms.
              </p>
            </div>
            <Link
              href="/how-it-works"
              className="inline-flex items-center gap-1 text-sm font-medium text-emerald hover:underline"
            >
              Read the full flow
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step, index) => (
              <li key={step.title} className="rounded-xl border border-border bg-background/60 p-4">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-navy text-sm font-semibold text-white tabular-nums">
                  {index + 1}
                </span>
                <h3 className="mt-3 text-sm font-semibold text-navy">{step.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  {step.description}
                </p>
              </li>
            ))}
          </ol>
        </section>

        {/* Projects */}
        <section className="mt-14">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-navy">
                {featuredList.length > 0 ? 'Featured verified projects' : 'Live verified projects'}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {totalLive !== undefined ? (
                  <>
                    <span className="tabular-nums">{totalLive}</span> live{' '}
                    {totalLive === 1 ? 'project' : 'projects'} currently published on DealKarta.
                  </>
                ) : (
                  'Approved projects currently published on DealKarta.'
                )}
              </p>
            </div>
            <Link
              href="/projects"
              className="inline-flex items-center gap-1 text-sm font-medium text-emerald hover:underline"
            >
              View all projects
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {catalogUnavailable ? (
            <Card className="mt-5">
              <CardContent className="py-10 text-center">
                <p className="text-sm font-medium text-navy">
                  The live project catalog is temporarily unavailable.
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Please try again shortly or review how DealKarta works in the meantime.
                </p>
                <div className="mt-4">
                  <Link href="/how-it-works" className={buttonVariants({ variant: 'outline' })}>
                    How it works
                  </Link>
                </div>
              </CardContent>
            </Card>
          ) : projects.length === 0 ? (
            <Card className="mt-5">
              <CardContent className="py-10 text-center">
                <p className="text-sm font-medium text-navy">No live projects published yet.</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Approved projects will appear here as soon as builders publish them.
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="mt-5 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {projects.map((project) => (
                <ProjectCard key={project.id} project={project} />
              ))}
            </div>
          )}
        </section>

        {/* Audience CTAs */}
        <section className="mt-14">
          <h2 className="text-2xl font-semibold tracking-tight text-navy">Choose your path</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Separate onboarding journeys for freelancers, dealers and builders.
          </p>
          <div className="mt-5 grid gap-4 md:grid-cols-3">
            <Card className="flex h-full flex-col">
              <CardHeader>
                <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-emerald/10 text-emerald">
                  <Handshake className="h-5 w-5" />
                </span>
                <CardTitle>Freelancers & consultants</CardTitle>
                <CardDescription>
                  Bring your own clients and work with live projects under transparent commission
                  mandates. Basic registration is free.
                </CardDescription>
              </CardHeader>
              <CardContent className="mt-auto flex flex-wrap gap-3 pt-0">
                <Link
                  href="/become-a-freelancer"
                  className={buttonVariants({ variant: 'accent', size: 'sm' })}
                >
                  Become a freelancer
                </Link>
                <Link href="/register" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                  Register
                </Link>
              </CardContent>
            </Card>

            <Card className="flex h-full flex-col">
              <CardHeader>
                <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-navy/5 text-navy">
                  <Users className="h-5 w-5" />
                </span>
                <CardTitle>Dealers & agencies</CardTitle>
                <CardDescription>
                  Register your dealership or agency, manage KYC and review active mandate terms
                  across projects in your markets.
                </CardDescription>
              </CardHeader>
              <CardContent className="mt-auto flex flex-wrap gap-3 pt-0">
                <Link
                  href="/join-as-dealer"
                  className={buttonVariants({ variant: 'accent', size: 'sm' })}
                >
                  Join as a dealer
                </Link>
              </CardContent>
            </Card>

            <Card className="flex h-full flex-col">
              <CardHeader>
                <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-warning/10 text-warning">
                  <Building2 className="h-5 w-5" />
                </span>
                <CardTitle>Builders & developers</CardTitle>
                <CardDescription>
                  List projects through a structured review workflow, maintain unit inventory and
                  publish approved media to the public catalog.
                </CardDescription>
              </CardHeader>
              <CardContent className="mt-auto flex flex-wrap gap-3 pt-0">
                <Link
                  href="/partner-with-us"
                  className={buttonVariants({ variant: 'accent', size: 'sm' })}
                >
                  Partner with us
                </Link>
              </CardContent>
            </Card>
          </div>
        </section>
      </div>
    </div>
  );
}
