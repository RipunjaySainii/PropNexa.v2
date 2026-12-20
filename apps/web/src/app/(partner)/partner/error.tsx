'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card, CardContent } from '@/components/ui/card';

export default function PartnerError({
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
    <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
      <Card>
        <CardContent className="space-y-4 py-10">
          <h1 className="text-xl font-semibold tracking-tight text-navy">
            Partner portal could not be loaded
          </h1>
          <ApiErrorAlert error={error} />
          <p className="text-sm leading-relaxed text-muted-foreground">
            Your session is still active but this screen hit an unexpected error. Retry, or return
            to the partner dashboard.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonVariants()} onClick={reset}>
              Try again
            </button>
            <Link href="/partner/dashboard" className={buttonVariants({ variant: 'outline' })}>
              Back to dashboard
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
