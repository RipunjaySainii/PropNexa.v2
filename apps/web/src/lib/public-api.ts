const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1'
).replace(/\/+$/, '');

export function getApiOrigin(): string {
  try {
    return new URL(API_BASE_URL).origin;
  } catch {
    return 'http://localhost:4000';
  }
}

export function resolveAssetUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith('/api/v1')) return `${getApiOrigin()}${url}`;
  if (url.startsWith('/')) return `${API_BASE_URL}${url}`;
  return `${getApiOrigin()}/${url}`;
}

/**
 * Server-side read helper for public endpoints. Returns null on any failure so
 * marketing/SEO pages can render a graceful empty state instead of crashing.
 */
export async function fetchPublicApi<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}
