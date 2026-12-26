import type { ReactNode } from 'react';
import { LegalDraftBanner } from '@/components/legal-draft-banner';

export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <LegalDraftBanner />
      {children}
    </>
  );
}
