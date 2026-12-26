import Link from 'next/link';
import { ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PrivacyPurposeNoticeProps {
  /** Plain-language statement of why the nearby fields are collected. */
  purpose: string;
  className?: string;
}

export function PrivacyPurposeNotice({ purpose, className }: PrivacyPurposeNoticeProps) {
  return (
    <p
      data-testid="privacy-purpose-notice"
      className={cn(
        'flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground',
        className,
      )}
    >
      <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald" aria-hidden="true" />
      <span>
        {purpose}{' '}
        <Link
          href="/legal/privacy"
          className="font-medium text-emerald underline-offset-2 hover:underline"
        >
          Privacy policy
        </Link>
      </span>
    </p>
  );
}
