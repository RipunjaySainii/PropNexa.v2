'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card, CardContent } from '@/components/ui/card';

export default function PublicError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
      <Card>
        <CardContent className="space-y-4 py-10">
          <h1 className="text-xl font-semibold tracking-tight text-navy">
            This page could not be loaded
          </h1>
          <ApiErrorAlert error={error} />
          <p className="text-sm leading-relaxed text-muted-foreground">
            The page hit an unexpected error. Try again, or head back to the public project
            catalog.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonVariants()} onClick={reset}>
              Try again
            </button>
            <Link href="/" className={buttonVariants({ variant: 'outline' })}>
              Back to home
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
