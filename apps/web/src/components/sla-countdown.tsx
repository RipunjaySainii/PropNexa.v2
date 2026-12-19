'use client';

import { useEffect, useState } from 'react';
import { formatDateTime } from '@/lib/format';

function formatRemaining(totalMinutes: number): string {
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

/**
 * Live builder SLA countdown. Renders a deterministic due timestamp until the
 * component mounts so server and client markup never diverge.
 */
export function SlaCountdown({
  slaDueAt,
  status,
}: {
  slaDueAt: string;
  status?: string;
}) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  if (status && status !== 'SUBMITTED') {
    return (
      <span className="inline-flex items-center rounded-full border border-border bg-background px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
        Responded · SLA closed
      </span>
    );
  }

  if (now === null) {
    return (
      <span className="inline-flex items-center rounded-full border border-border bg-white px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
        Due {formatDateTime(slaDueAt)}
      </span>
    );
  }

  const diffMs = new Date(slaDueAt).getTime() - now;
  const remaining = formatRemaining(Math.floor(Math.abs(diffMs) / 60_000));

  if (diffMs <= 0) {
    return (
      <span className="inline-flex items-center rounded-full border border-danger/20 bg-danger/10 px-2.5 py-0.5 text-[11px] font-semibold text-danger tabular-nums">
        Overdue by {remaining}
      </span>
    );
  }

  const urgent = diffMs < 6 * 60 * 60 * 1000;
  return (
    <span
      className={
        urgent
          ? 'inline-flex items-center rounded-full border border-warning/20 bg-warning/10 px-2.5 py-0.5 text-[11px] font-semibold text-warning tabular-nums'
          : 'inline-flex items-center rounded-full border border-emerald/20 bg-emerald/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald tabular-nums'
      }
    >
      {remaining} left before SLA
    </span>
  );
}
