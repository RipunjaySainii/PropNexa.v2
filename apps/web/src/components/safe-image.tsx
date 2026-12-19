'use client';

import { useState } from 'react';
import { resolveAssetUrl } from '@/lib/public-api';
import { cn } from '@/lib/utils';

interface SafeImageProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

/**
 * Renders an image with a graceful fallback when seed/local files are missing
 * or fail to load, so pages never show broken image icons.
 */
export function SafeImage({ src, alt, className, fallbackLabel = 'Preview unavailable' }: SafeImageProps) {
  const [failed, setFailed] = useState(false);
  const resolved = resolveAssetUrl(src);

  if (!resolved || failed) {
    return (
      <div
        className={cn(
          'flex items-center justify-center bg-gradient-to-br from-navy via-navy to-emerald/70 px-4 text-center text-xs font-medium uppercase tracking-wide text-white/80',
          className,
        )}
      >
        {fallbackLabel}
      </div>
    );
  }

  // Local/static uploads are served from the API origin without an image
  // optimizer allowlist, so a plain img element is intentional here.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={resolved}
      alt={alt}
      className={cn('object-cover', className)}
      onError={() => setFailed(true)}
      loading="lazy"
    />
  );
}
