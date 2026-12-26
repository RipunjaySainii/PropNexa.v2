import { Badge, type BadgeProps } from './ui/badge';

const EMERALD = new Set([
  'APPROVED',
  'LIVE',
  'CONVERTED',
  'AVAILABLE',
  'VERIFIED',
  'ACTIVE',
  'ACCEPTED',
  'SITE_VISIT',
  'NEGOTIATION',
  'BOOKED',
  'RESOLVED',
  'RESOLVED_UPHELD',
  'COMPLETED',
]);
const AMBER = new Set([
  'PENDING',
  'IN_REVIEW',
  'PENDING_REVIEW',
  'NEEDS_REUPLOAD',
  'LIMITED',
  'NEW',
  'CONTACTED',
  'SUBMITTED',
  'DISPUTED',
  'OPEN',
  'UNDER_REVIEW',
  'IN_PROGRESS',
  'RESOLVED_OVERTURNED',
]);
const DANGER = new Set(['REJECTED', 'SUSPENDED', 'EXPIRED', 'SOLD_OUT', 'CANCELLED']);
const SLATE = new Set(['DRAFT', 'NOT_SUBMITTED', 'ARCHIVED', 'CLOSED', 'PAUSED']);

export function statusVariant(status: string): BadgeProps['variant'] {
  if (EMERALD.has(status)) return 'emerald';
  if (AMBER.has(status)) return 'amber';
  if (DANGER.has(status)) return 'danger';
  if (SLATE.has(status)) return 'slate';
  return 'outline';
}

export function StatusBadge({ status }: { status: string | null | undefined }) {
  if (!status) return <Badge variant="outline">—</Badge>;
  return (
    <Badge variant={statusVariant(status)} className="font-mono text-[11px] tabular-nums">
      {status.replaceAll('_', ' ')}
    </Badge>
  );
}
