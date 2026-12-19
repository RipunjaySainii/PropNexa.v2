import type { ReactNode } from 'react';
import { PortalTabs } from '@/components/portal-tabs';

export function PortalShell({
  title,
  description,
  tabs,
  children,
}: {
  title: string;
  description?: string;
  tabs?: Array<{ href: string; label: string }>;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-5 max-w-3xl">
        <h1 className="text-2xl font-semibold tracking-tight text-navy sm:text-3xl">{title}</h1>
        {description ? (
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {tabs && tabs.length > 0 ? (
        <div className="mb-6">
          <PortalTabs items={tabs} />
        </div>
      ) : null}
      {children}
    </div>
  );
}
