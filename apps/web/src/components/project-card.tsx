import Link from 'next/link';
import { ArrowUpRight, Building2, MapPin } from 'lucide-react';
import type { PublicProjectListItemDto } from '@propnexa/shared';
import { formatDate, formatInrFromPaise, humanizeEnum } from '@/lib/format';
import { SafeImage } from '@/components/safe-image';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';

export function ProjectCard({ project }: { project: PublicProjectListItemDto }) {
  return (
    <Card className="group flex h-full flex-col overflow-hidden transition-shadow hover:shadow-md">
      <Link href={`/projects/${project.slug}`} className="flex h-full flex-col">
        <div className="relative aspect-[16/10] w-full overflow-hidden bg-navy/5">
          <SafeImage
            src={project.primaryImageUrl}
            alt={`${project.title} project preview`}
            className="h-full w-full transition-transform duration-300 group-hover:scale-[1.02]"
            fallbackLabel={project.category}
          />
          <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
            {project.isFeatured ? <Badge variant="emerald">Featured</Badge> : null}
            <Badge variant="outline">{project.category}</Badge>
          </div>
        </div>

        <div className="flex flex-1 flex-col gap-3 p-5">
          <div>
            <h3 className="text-base font-semibold tracking-tight text-navy">
              {project.title}
            </h3>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Building2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{project.builderBrandName}</span>
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {project.locality}, {project.city}, {project.state}
              </span>
            </p>
          </div>

          <div className="mt-auto space-y-2 border-t border-border pt-3">
            <p className="text-sm font-semibold text-navy tabular-nums">
              {formatInrFromPaise(project.priceMinPaise)} –{' '}
              {formatInrFromPaise(project.priceMaxPaise)}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span>{humanizeEnum(project.possessionStatus)}</span>
              <span className="tabular-nums">
                {project.expectedPossessionDate
                  ? `By ${formatDate(project.expectedPossessionDate)}`
                  : project.isReraExempt
                    ? 'RERA exempt'
                    : project.reraRegistrationNumber
                      ? 'RERA registered'
                      : 'RERA pending'}
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald">
              View project details
              <ArrowUpRight className="h-3.5 w-3.5" />
            </span>
          </div>
        </div>
      </Link>
    </Card>
  );
}
