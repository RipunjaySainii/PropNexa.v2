'use client';

import { Alert } from '@/components/ui/alert';
import { ApiError } from '@/lib/api-client';

export function ApiErrorAlert({ error }: { error: unknown }) {
  if (!error) return null;

  if (error instanceof ApiError) {
    return (
      <Alert variant="error">
        <div className="font-medium">{error.message}</div>
        <div className="mt-1 text-xs opacity-80">
          <span className="font-mono tabular-nums">{error.code}</span>
          {error.requestId ? (
            <>
              {' · '}Request{' '}
              <span className="font-mono tabular-nums">{error.requestId}</span>
            </>
          ) : null}
        </div>
      </Alert>
    );
  }

  return (
    <Alert variant="error">
      {error instanceof Error ? error.message : 'Something went wrong. Please try again.'}
    </Alert>
  );
}
