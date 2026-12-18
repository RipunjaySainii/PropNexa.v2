import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button-variants';

export default function NotFound() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col items-start gap-4 px-4 py-16 sm:px-6 lg:px-8">
      <span className="rounded-full border border-border bg-white px-3 py-1 font-mono text-xs text-muted-foreground tabular-nums">
        404
      </span>
      <h1 className="text-2xl font-semibold tracking-tight text-navy sm:text-3xl">
        Page not found
      </h1>
      <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
        The page you requested does not exist in this Milestone 1 shell. Public project
        discovery and role dashboards are added in later milestones.
      </p>
      <Link href="/" className={buttonVariants({ variant: 'default' })}>
        Back to home
      </Link>
    </div>
  );
}
