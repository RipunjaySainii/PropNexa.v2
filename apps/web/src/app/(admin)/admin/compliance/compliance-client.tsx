'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Download, FileWarning, RefreshCw, ShieldAlert } from 'lucide-react';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { PortalEmptyState, PortalErrorState, PortalLoadingState } from '@/components/portal-states';
import { StatusBadge } from '@/components/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { downloadApiFile } from '@/lib/api-client';
import { formatDate } from '@/lib/format';
import { usePortalData } from '@/lib/use-portal-data';
import type { AdminDocumentSummary } from '../admin-types';

interface ExpiringProjectRera {
  id: string;
  slug: string;
  title: string;
  approvalStatus: string;
  builderBrandName: string;
  reraRegistrationNumber: string | null;
  reraAuthorityName: string | null;
  reraValidUntil: string | null;
}

interface ComplianceResponse {
  data: AdminDocumentSummary[];
  projectReras: ExpiringProjectRera[];
  meta: {
    cutoffDate: string;
    documentCount: number;
    projectReraCount: number;
  };
}

export function AdminComplianceClient() {
  const { data, error, loading, reload } =
    usePortalData<ComplianceResponse>('/admin/compliance/expiring');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<unknown>(null);

  async function handleDownload(doc: AdminDocumentSummary) {
    setDownloadError(null);
    setDownloadingId(doc.id);
    try {
      await downloadApiFile(`/documents/${doc.id}/download`, doc.originalFilename);
    } catch (err) {
      setDownloadError(err);
    } finally {
      setDownloadingId(null);
    }
  }

  if (loading && !data) {
    return <PortalLoadingState message="Loading expiring compliance records…" />;
  }

  if (error && !data) {
    return <PortalErrorState error={error} onRetry={reload} />;
  }

  if (!data) {
    return (
      <PortalEmptyState
        title="Compliance records are unavailable"
        description="No expiring-compliance response was returned. Reload to try again."
      >
        <Button type="button" variant="outline" onClick={reload}>
          Reload records
        </Button>
      </PortalEmptyState>
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant="amber">Cutoff {formatDate(data.meta.cutoffDate)}</Badge>
            <span className="text-xs text-muted-foreground tabular-nums">
              {data.meta.documentCount} document{data.meta.documentCount === 1 ? '' : 's'} ·{' '}
              {data.meta.projectReraCount} project RERA registration
              {data.meta.projectReraCount === 1 ? '' : 's'}
            </span>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={reload}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </CardContent>
      </Card>

      {downloadError ? <ApiErrorAlert error={downloadError} /> : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FileWarning className="h-4 w-4 text-warning" />
            Expiring compliance documents ({data.data.length})
          </CardTitle>
          <CardDescription>
            Partner and builder compliance documents with expiry dates on or before the cutoff.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No compliance documents are expiring within 30 days.
            </p>
          ) : (
            <ul className="space-y-2">
              {data.data.map((doc) => (
                <li
                  key={doc.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/40 p-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-navy">
                        {doc.docType.replaceAll('_', ' ')}
                      </p>
                      <Badge variant="outline">{doc.ownerType ?? 'OWNER'}</Badge>
                      {doc.stateCode ? <Badge variant="outline">{doc.stateCode}</Badge> : null}
                      <StatusBadge status={doc.verificationStatus} />
                    </div>
                    <p className="mt-1 truncate text-xs text-muted-foreground tabular-nums">
                      {doc.docNumber ? `${doc.docNumber} · ` : ''}
                      {doc.originalFilename} · expires {formatDate(doc.expiresOn)}
                    </p>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground tabular-nums">
                      Owner {doc.ownerId}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={downloadingId === doc.id}
                    onClick={() => void handleDownload(doc)}
                  >
                    <Download className="h-3.5 w-3.5" />
                    {downloadingId === doc.id ? 'Downloading…' : 'Download'}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldAlert className="h-4 w-4 text-warning" />
            Project RERA registrations expiring ({data.projectReras.length})
          </CardTitle>
          <CardDescription>
            Live or paused non-exempt projects whose RERA validity is on or before the cutoff.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.projectReras.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No project RERA registrations are expiring within 30 days.
            </p>
          ) : (
            <ul className="space-y-2">
              {data.projectReras.map((project) => (
                <li
                  key={project.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/40 p-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-navy">{project.title}</p>
                      <StatusBadge status={project.approvalStatus} />
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {project.builderBrandName} · {project.reraAuthorityName ?? 'RERA authority'}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                      <span className="font-mono">{project.reraRegistrationNumber ?? '—'}</span> ·
                      valid until {formatDate(project.reraValidUntil)}
                    </p>
                  </div>
                  <Link
                    href={`/projects/${project.slug}`}
                    className="text-xs font-medium text-emerald hover:underline"
                  >
                    View project
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
