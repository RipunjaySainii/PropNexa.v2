import { Scale } from 'lucide-react';

/**
 * Rendered across every /legal/* page while policy copy awaits counsel sign-off.
 * Controlled centrally by NEXT_PUBLIC_SHOW_LEGAL_DRAFT_BANNER (default: true).
 */
export function LegalDraftBanner() {
  if (process.env.NEXT_PUBLIC_SHOW_LEGAL_DRAFT_BANNER === 'false') {
    return null;
  }

  return (
    <div
      role="status"
      data-testid="legal-draft-banner"
      className="border-b border-warning/30 bg-warning/5"
    >
      <div className="mx-auto flex w-full max-w-6xl items-start gap-2.5 px-4 py-3 text-xs leading-relaxed text-warning sm:px-6 lg:px-8">
        <Scale className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          <span className="font-semibold">Pending legal review.</span> This page is a pilot draft
          published for transparency and is awaiting final review by Indian counsel. It is not
          legal advice and does not replace the executed platform agreements.
        </p>
      </div>
    </div>
  );
}
