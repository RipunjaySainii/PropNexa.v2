'use client';

import { ApiErrorAlert } from '@/components/api-error-alert';
import { Alert } from '@/components/ui/alert';
import { ApiError } from '@/lib/api-client';

/**
 * Inline auth error display with a friendlier 429 message while keeping the
 * canonical API error code and request ID visible.
 */
export function AuthErrorAlert({ error }: { error: unknown }) {
  if (!error) return null;

  if (error instanceof ApiError && error.status === 429) {
    return (
      <Alert variant="warning">
        <div className="font-medium">
          Too many requests. Please wait before requesting another code or trying again.
        </div>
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

  return <ApiErrorAlert error={error} />;
}
