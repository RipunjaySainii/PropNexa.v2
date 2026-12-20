import type { ReactNode } from 'react';
import { Inbox, Loader2, RefreshCw } from 'lucide-react';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

/**
 * Shared loading / error / empty surfaces for portal pages so a network or
 * data hiccup never leaves a blank screen.
 */
export function PortalLoadingState({ message }: { message: string }) {
  return (
    <Card aria-busy="true" role="status" aria-live="polite">
      <CardContent className="flex flex-col items-center justify-center gap-2 py-10 text-center">
        <Loader2 className="h-5 w-5 animate-spin text-emerald" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">{message}</p>
      </CardContent>
    </Card>
  );
}

export function PortalErrorState({
  error,
  onRetry,
  children,
}: {
  error: unknown;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="space-y-3" role="alert">
      <ApiErrorAlert error={error} />
      {onRetry || children ? (
        <div className="flex flex-wrap items-center gap-2">
          {onRetry ? (
            <Button type="button" variant="outline" onClick={onRetry}>
              <RefreshCw className="h-4 w-4" />
              Retry
            </Button>
          ) : null}
          {children}
        </div>
      ) : null}
    </div>
  );
}

export function PortalEmptyState({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-white px-4 py-10 text-center">
      <Inbox className="mx-auto h-5 w-5 text-muted-foreground" aria-hidden="true" />
      <p className="mt-2 text-sm font-medium text-navy">{title}</p>
      {description ? (
        <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
          {description}
        </p>
      ) : null}
      {children ? <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div> : null}
    </div>
  );
}
