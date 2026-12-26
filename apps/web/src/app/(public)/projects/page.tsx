import type { Metadata } from 'next';
import Link from 'next/link';
import { Filter, Search } from 'lucide-react';
import type { PublicProjectListItemDto } from '@propnexa/shared';
import { ProjectCard } from '@/components/project-card';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card, CardContent } from '@/components/ui/card';
import { fetchPublicApi } from '@/lib/public-api';
import { fetchReference } from '@/lib/reference';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Live projects',
  description:
    'Browse live residential, commercial, plotted and villa projects listed by verified builders on DealKarta.',
  alternates: { canonical: '/projects' },
};

const BUDGET_OPTIONS = [
  { value: '', label: 'Any budget', minRupees: null, maxRupees: null },
  { value: 'under-5000000', label: 'Under ₹50 Lakh', minRupees: null, maxRupees: '5000000' },
  {
    value: '5000000-10000000',
    label: '₹50 Lakh – ₹1 Crore',
    minRupees: '5000000',
    maxRupees: '10000000',
  },
  {
    value: '10000000-20000000',
    label: '₹1 Crore – ₹2 Crore',
    minRupees: '10000000',
    maxRupees: '20000000',
  },
  {
    value: '20000000-50000000',
    label: '₹2 Crore – ₹5 Crore',
    minRupees: '20000000',
    maxRupees: '50000000',
  },
  { value: 'above-50000000', label: 'Above ₹5 Crore', minRupees: '50000000', maxRupees: null },
] as const;

const POSSESSION_OPTIONS = [
  { value: '', label: 'Any possession status' },
  { value: 'NEW_LAUNCH', label: 'New launch' },
  { value: 'UNDER_CONSTRUCTION', label: 'Under construction' },
  { value: 'READY_TO_MOVE', label: 'Ready to move' },
];

interface ProjectsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

interface PublicProjectsResponse {
  data: PublicProjectListItemDto[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

function readParam(
  params: Record<string, string | string[] | undefined>,
  key: string,
): string {
  const value = params[key];
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export default async function ProjectsPage({ searchParams }: ProjectsPageProps) {
  const params = await searchParams;
  const search = readParam(params, 'search').trim();
  const city = readParam(params, 'city').trim();
  const category = readParam(params, 'category').trim();
  const possessionStatus = readParam(params, 'possessionStatus').trim();
  const budgetValue = readParam(params, 'budget').trim();
  const featured = readParam(params, 'featured').trim();
  const rawPage = Number.parseInt(readParam(params, 'page') || '1', 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;

  const budget = BUDGET_OPTIONS.find((option) => option.value === budgetValue);
  const directMin = readParam(params, 'minPricePaise').trim();
  const directMax = readParam(params, 'maxPricePaise').trim();

  let minPricePaise: string | undefined;
  let maxPricePaise: string | undefined;
  if (budget) {
    if (budget.minRupees) minPricePaise = (BigInt(budget.minRupees) * 100n).toString();
    if (budget.maxRupees) maxPricePaise = (BigInt(budget.maxRupees) * 100n).toString();
  } else {
    if (/^\d+$/.test(directMin)) minPricePaise = directMin;
    if (/^\d+$/.test(directMax)) maxPricePaise = directMax;
  }

  const apiQuery = new URLSearchParams();
  if (search) apiQuery.set('search', search);
  if (city) apiQuery.set('city', city);
  if (category) apiQuery.set('category', category);
  if (possessionStatus) apiQuery.set('possessionStatus', possessionStatus);
  if (minPricePaise) apiQuery.set('minPricePaise', minPricePaise);
  if (maxPricePaise) apiQuery.set('maxPricePaise', maxPricePaise);
  if (featured === 'true') apiQuery.set('featured', 'true');
  apiQuery.set('page', String(page));
  apiQuery.set('limit', '12');

  const [reference, projectsResponse] = await Promise.all([
    fetchReference(),
    fetchPublicApi<PublicProjectsResponse>(`/public/projects?${apiQuery.toString()}`),
  ]);

  function pageHref(targetPage: number): string {
    const query = new URLSearchParams();
    if (search) query.set('search', search);
    if (city) query.set('city', city);
    if (category) query.set('category', category);
    if (possessionStatus) query.set('possessionStatus', possessionStatus);
    if (budgetValue) query.set('budget', budgetValue);
    if (featured === 'true') query.set('featured', 'true');
    if (directMin) query.set('minPricePaise', directMin);
    if (directMax) query.set('maxPricePaise', directMax);
    if (targetPage > 1) query.set('page', String(targetPage));
    const queryString = query.toString();
    return queryString ? `/projects?${queryString}` : '/projects';
  }

  const projects = projectsResponse?.data ?? [];
  const meta = projectsResponse?.meta;
  const hasActiveFilters = Boolean(
    search || city || category || possessionStatus || budgetValue || featured === 'true',
  );

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="max-w-2xl">
        <h1 className="text-3xl font-semibold tracking-tight text-navy">Live projects</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Explore approved projects published by verified builders. Commission terms are visible to
          signed-in partners with approved KYC.
        </p>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[280px_1fr] lg:items-start">
        <Card className="lg:sticky lg:top-6">
          <CardContent className="p-5">
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-emerald" />
              <h2 className="text-sm font-semibold text-navy">Filter catalog</h2>
            </div>
            <form action="/projects" method="get" className="mt-4 flex flex-col gap-4">
              {featured === 'true' ? <input type="hidden" name="featured" value="true" /> : null}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="filter-search" className="text-xs font-medium text-navy">
                  Search
                </label>
                <input
                  id="filter-search"
                  name="search"
                  type="search"
                  defaultValue={search}
                  placeholder="Project, locality, builder"
                  className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="filter-city" className="text-xs font-medium text-navy">
                  City
                </label>
                <select
                  id="filter-city"
                  name="city"
                  defaultValue={city}
                  className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">All cities</option>
                  {reference?.regions.flatMap((region) =>
                    region.cities.map((cityOption) => (
                      <option key={cityOption.id} value={cityOption.slug}>
                        {cityOption.name}, {region.name}
                      </option>
                    )),
                  )}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="filter-category" className="text-xs font-medium text-navy">
                  Category
                </label>
                <select
                  id="filter-category"
                  name="category"
                  defaultValue={category}
                  className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">All categories</option>
                  {reference?.propertyCategories.map((categoryOption) => (
                    <option key={categoryOption.id} value={categoryOption.slug}>
                      {categoryOption.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="filter-possession" className="text-xs font-medium text-navy">
                  Possession status
                </label>
                <select
                  id="filter-possession"
                  name="possessionStatus"
                  defaultValue={possessionStatus}
                  className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {POSSESSION_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="filter-budget" className="text-xs font-medium text-navy">
                  Budget
                </label>
                <select
                  id="filter-budget"
                  name="budget"
                  defaultValue={budgetValue}
                  className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {BUDGET_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-muted-foreground">
                  Matches projects whose price range overlaps the selected budget.
                </p>
              </div>

              <button type="submit" className={buttonVariants({ variant: 'accent' })}>
                <Search className="h-4 w-4" />
                Apply filters
              </button>
              {hasActiveFilters ? (
                <Link
                  href="/projects"
                  className="text-center text-xs font-medium text-muted-foreground hover:text-navy"
                >
                  Clear all filters
                </Link>
              ) : null}
            </form>
          </CardContent>
        </Card>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {meta ? (
                <>
                  <span className="font-semibold text-navy tabular-nums">{meta.total}</span>{' '}
                  {meta.total === 1 ? 'project' : 'projects'} found
                </>
              ) : (
                'Project catalog'
              )}
            </p>
            {featured === 'true' ? (
              <Link
                href="/projects"
                className="text-xs font-medium text-emerald hover:underline"
              >
                Clear featured filter
              </Link>
            ) : null}
          </div>

          {projectsResponse === null ? (
            <Alert variant="error" className="mt-4">
              The project catalog is temporarily unavailable. Please try again shortly.
            </Alert>
          ) : projects.length === 0 ? (
            <Card className="mt-4">
              <CardContent className="py-12 text-center">
                <p className="text-sm font-medium text-navy">No live projects match these filters.</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Try adjusting your city, category or budget selection.
                </p>
                {hasActiveFilters ? (
                  <div className="mt-4">
                    <Link href="/projects" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                      Clear filters
                    </Link>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : (
            <div className="mt-4 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {projects.map((project) => (
                <ProjectCard key={project.id} project={project} />
              ))}
            </div>
          )}

          {meta && meta.totalPages > 1 ? (
            <div className="mt-6 flex items-center justify-between gap-3">
              {page > 1 ? (
                <Link href={pageHref(page - 1)} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                  Previous
                </Link>
              ) : (
                <span />
              )}
              <span className="text-xs text-muted-foreground tabular-nums">
                Page {meta.page} of {meta.totalPages}
              </span>
              {page < meta.totalPages ? (
                <Link href={pageHref(page + 1)} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                  Next
                </Link>
              ) : (
                <span />
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
