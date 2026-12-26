import type { MetadataRoute } from 'next';
import type { PublicProjectListItemDto } from '@propnexa/shared';
import { fetchPublicApi } from '@/lib/public-api';

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');

const STATIC_ROUTES: Array<{
  path: string;
  changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency'];
  priority: number;
}> = [
  { path: '/', changeFrequency: 'weekly', priority: 1 },
  { path: '/projects', changeFrequency: 'daily', priority: 0.9 },
  { path: '/how-it-works', changeFrequency: 'monthly', priority: 0.7 },
  { path: '/become-a-freelancer', changeFrequency: 'monthly', priority: 0.7 },
  { path: '/join-as-dealer', changeFrequency: 'monthly', priority: 0.7 },
  { path: '/partner-with-us', changeFrequency: 'monthly', priority: 0.7 },
  { path: '/about', changeFrequency: 'monthly', priority: 0.5 },
  { path: '/legal/terms', changeFrequency: 'yearly', priority: 0.3 },
  { path: '/legal/privacy', changeFrequency: 'yearly', priority: 0.3 },
  { path: '/legal/commission-policy', changeFrequency: 'monthly', priority: 0.4 },
  { path: '/legal/rera-disclosure', changeFrequency: 'monthly', priority: 0.4 },
  { path: '/legal/grievance', changeFrequency: 'yearly', priority: 0.3 },
];

interface SitemapProject {
  slug: string;
}

/**
 * Public sitemap. Live project slugs are included when the API is reachable;
 * if the API is unavailable at generation time the static public routes are
 * still emitted so crawlers never receive an error page.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const entries: MetadataRoute.Sitemap = STATIC_ROUTES.map((route) => ({
    url: `${SITE_URL}${route.path === '/' ? '' : route.path}`,
    lastModified: now,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));

  const response = await fetchPublicApi<{ data: SitemapProject[] }>('/public/projects?limit=100');
  for (const project of response?.data ?? []) {
    entries.push({
      url: `${SITE_URL}/projects/${encodeURIComponent(project.slug)}`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.7,
    });
  }

  return entries;
}
