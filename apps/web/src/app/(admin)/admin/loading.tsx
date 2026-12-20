import { PortalLoadingState } from '@/components/portal-states';

export default function AdminLoading() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <PortalLoadingState message="Loading operations console…" />
    </div>
  );
}
