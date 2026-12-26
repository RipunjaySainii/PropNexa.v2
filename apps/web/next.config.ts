import fs from 'node:fs';
import path from 'node:path';
import { config as loadDotenv } from 'dotenv';
import type { NextConfig } from 'next';

function findRepoRoot(startDir: string): string {
  let current = path.resolve(startDir);
  for (let depth = 0; depth < 10; depth += 1) {
    const pkgPath = path.join(current, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { name?: string };
        if (pkg.name === 'propnexa') return current;
      } catch {
        // keep walking
      }
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return process.cwd();
}

// Load the monorepo root .env when present without overriding real process env.
const envPath = path.join(findRepoRoot(process.cwd()), '.env');
if (fs.existsSync(envPath)) {
  loadDotenv({ path: envPath, override: false, quiet: true });
}

const apiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
if (!apiBaseUrl) {
  throw new Error(
    'NEXT_PUBLIC_API_BASE_URL is required. Copy .env.example to .env or export NEXT_PUBLIC_API_BASE_URL before building.',
  );
}
try {
  const parsed = new URL(apiBaseUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('protocol must be http or https');
  }
} catch (error) {
  throw new Error(
    `NEXT_PUBLIC_API_BASE_URL must be a valid http(s) URL: ${
      error instanceof Error ? error.message : String(error)
    }`,
  );
}

const legalDraftBanner = (process.env.NEXT_PUBLIC_SHOW_LEGAL_DRAFT_BANNER ?? 'true')
  .trim()
  .toLowerCase();
if (legalDraftBanner !== 'true' && legalDraftBanner !== 'false') {
  throw new Error('NEXT_PUBLIC_SHOW_LEGAL_DRAFT_BANNER must be either "true" or "false".');
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Brand assets are pre-rendered PNGs served from public/brand. Skipping the
  // runtime optimizer keeps production next start/standalone image-free of sharp.
  images: {
    unoptimized: true,
  },
  env: {
    NEXT_PUBLIC_SHOW_LEGAL_DRAFT_BANNER: legalDraftBanner,
  },
};

export default nextConfig;
