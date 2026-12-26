import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowLeft,
  Building2,
  ExternalLink,
  FileText,
  Lock,
  MapPin,
  QrCode,
  ShieldCheck,
} from 'lucide-react';
import type { PublicProjectDetailDto } from '@propnexa/shared';
import { SafeImage } from '@/components/safe-image';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { formatDate, formatInrFromPaise, humanizeEnum } from '@/lib/format';
import { fetchPublicApi, resolveAssetUrl } from '@/lib/public-api';

export const dynamic = 'force-dynamic';

interface ProjectDetailPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({
  params,
}: ProjectDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  const project = await fetchPublicApi<PublicProjectDetailDto>(
    `/public/projects/${encodeURIComponent(slug)}`,
  );
  if (!project) {
    return { title: 'Project not found', robots: { index: false, follow: false } };
  }
  const description = `${project.title} by ${project.builderBrandName} in ${project.locality}, ${project.city}, ${project.state}. ${project.description.slice(0, 160)}`;
  const canonical = `/projects/${encodeURIComponent(slug)}`;
  return {
    title: project.title,
    description,
    alternates: { canonical },
    openGraph: {
      type: 'website',
      title: project.title,
      description,
      url: canonical,
    },
  };
}

export default async function ProjectDetailPage({ params }: ProjectDetailPageProps) {
  const { slug } = await params;
  const project = await fetchPublicApi<PublicProjectDetailDto>(
    `/public/projects/${encodeURIComponent(slug)}`,
  );

  if (!project) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6">
        <Card>
          <CardHeader>
            <CardTitle>Project not available</CardTitle>
            <CardDescription>
              This project may not be published, may have been paused, or the link may be
              incorrect.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/projects" className={buttonVariants({ variant: 'outline' })}>
              <ArrowLeft className="h-4 w-4" />
              Back to live projects
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const imageMedia = project.media.filter((item) => item.mediaType === 'IMAGE');
  const otherMedia = project.media.filter((item) => item.mediaType !== 'IMAGE');
  const galleryImages = imageMedia.filter(
    (item) => item.id !== undefined && item.url !== project.primaryImageUrl,
  );

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <Link
        href="/projects"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-navy"
      >
        <ArrowLeft className="h-4 w-4" />
        All live projects
      </Link>

      <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_360px] lg:items-start">
        <div className="space-y-6">
          <Card className="overflow-hidden">
            <div className="aspect-[16/9] w-full bg-navy/5">
              <SafeImage
                src={project.primaryImageUrl}
                alt={`${project.title} primary project image`}
                className="h-full w-full"
                fallbackLabel={project.category}
              />
            </div>
            <CardContent className="space-y-4 p-6">
              <div className="flex flex-wrap gap-1.5">
                {project.isFeatured ? <Badge variant="emerald">Featured</Badge> : null}
                <Badge variant="outline">{project.category}</Badge>
                <Badge variant="slate">{humanizeEnum(project.possessionStatus)}</Badge>
                {project.isReraExempt ? (
                  <Badge variant="outline">RERA exempt</Badge>
                ) : (
                  <Badge variant="emerald">RERA registered</Badge>
                )}
              </div>

              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-navy sm:text-3xl">
                  {project.title}
                </h1>
                <p className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">
                  <Building2 className="h-4 w-4 shrink-0" />
                  {project.builderBrandName}
                </p>
                <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
                  <MapPin className="h-4 w-4 shrink-0" />
                  {project.locality}, {project.city}, {project.state}
                </p>
              </div>

              <div className="grid gap-3 rounded-xl border border-border bg-background/60 p-4 sm:grid-cols-3">
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                    Price range
                  </p>
                  <p className="mt-1 text-sm font-semibold text-navy tabular-nums">
                    {formatInrFromPaise(project.priceMinPaise)} –{' '}
                    {formatInrFromPaise(project.priceMaxPaise)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                    Expected possession
                  </p>
                  <p className="mt-1 text-sm font-medium text-navy tabular-nums">
                    {project.expectedPossessionDate
                      ? formatDate(project.expectedPossessionDate)
                      : 'As per project schedule'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                    Inventory updated
                  </p>
                  <p className="mt-1 text-sm font-medium text-navy tabular-nums">
                    {project.inventoryUpdatedAt
                      ? formatDate(project.inventoryUpdatedAt)
                      : 'Not published yet'}
                  </p>
                </div>
              </div>

              <div>
                <h2 className="text-base font-semibold text-navy">About the project</h2>
                <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
                  {project.description}
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Unit inventory</CardTitle>
              <CardDescription>
                Indicative unit types and availability shared by the builder.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {project.units.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Unit-level inventory has not been published for this project yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                        <th className="py-2 pr-4 font-medium">Unit type</th>
                        <th className="py-2 pr-4 font-medium">Carpet / super area</th>
                        <th className="py-2 pr-4 font-medium">Base price</th>
                        <th className="py-2 pr-4 font-medium">Available / total</th>
                        <th className="py-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {project.units.map((unit) => (
                        <tr key={unit.id} className="border-b border-border/60 last:border-0">
                          <td className="py-3 pr-4 font-medium text-navy">{unit.unitLabel}</td>
                          <td className="py-3 pr-4 text-muted-foreground tabular-nums">
                            {unit.carpetAreaSqft ? `${unit.carpetAreaSqft} sq ft` : '—'}
                            {unit.superAreaSqft ? ` / ${unit.superAreaSqft} sq ft` : ''}
                          </td>
                          <td className="py-3 pr-4 font-medium text-navy tabular-nums">
                            {formatInrFromPaise(unit.basePricePaise)}
                          </td>
                          <td className="py-3 pr-4 text-muted-foreground tabular-nums">
                            {unit.availableUnits} / {unit.totalUnits}
                          </td>
                          <td className="py-3">
                            <Badge
                              variant={
                                unit.availabilityStatus === 'AVAILABLE'
                                  ? 'emerald'
                                  : unit.availabilityStatus === 'LIMITED'
                                    ? 'amber'
                                    : 'slate'
                              }
                            >
                              {humanizeEnum(unit.availabilityStatus)}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Approved project media</CardTitle>
              <CardDescription>
                Only media approved by DealKarta operations is shown publicly.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {project.media.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No approved public media has been published for this project yet.
                </p>
              ) : (
                <div className="space-y-4">
                  {galleryImages.length > 0 ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {galleryImages.map((media) => (
                        <div
                          key={media.id}
                          className="overflow-hidden rounded-lg border border-border bg-navy/5"
                        >
                          <div className="aspect-[16/10] w-full">
                            <SafeImage
                              src={media.url}
                              alt={media.title ?? `${project.title} media`}
                              className="h-full w-full"
                            />
                          </div>
                          {media.title ? (
                            <p className="px-3 py-2 text-xs font-medium text-navy">{media.title}</p>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {otherMedia.length > 0 ? (
                    <ul className="space-y-2">
                      {otherMedia.map((media) => (
                        <li key={media.id}>
                          <a
                            href={resolveAssetUrl(media.url) ?? '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-2 rounded-md border border-border bg-white px-3 py-2 text-sm font-medium text-navy transition-colors hover:border-emerald hover:text-emerald"
                          >
                            <FileText className="h-4 w-4" />
                            {media.title ?? humanizeEnum(media.mediaType)}
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Compliance & commercial callout column */}
        <aside className="space-y-4 lg:sticky lg:top-6">
          {project.requiresQrOnAds ? (
            <Card className="border-emerald/30">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="emerald">
                    <QrCode className="mr-1 h-3.5 w-3.5" />
                    Order 108 disclosure
                  </Badge>
                  <span className="font-mono text-[11px] font-semibold text-navy tabular-nums">
                    {project.reraShortCode ?? 'RERA'}
                  </span>
                </div>
                <CardTitle className="text-base">Gujarat RERA ad disclosure</CardTitle>
                <CardDescription>
                  This project is listed in Gujarat. Gujarat Order 108 requires the RERA short code
                  and QR disclosure on advertisements.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {project.reraQrUrl ? (
                  <div className="mx-auto w-36 overflow-hidden rounded-lg border border-border bg-white p-2">
                    <SafeImage
                      src={project.reraQrUrl}
                      alt="Gujarat RERA QR code"
                      className="aspect-square w-full"
                      fallbackLabel="QR code"
                    />
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-border bg-background/60 p-3 text-center text-xs text-muted-foreground">
                    RERA QR image has not been uploaded for this project.
                  </div>
                )}
                <dl className="space-y-2 text-xs">
                  <div>
                    <dt className="text-muted-foreground">RERA short code</dt>
                    <dd className="font-mono font-semibold text-navy tabular-nums">
                      {project.reraShortCode ?? '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Registration number</dt>
                    <dd className="break-words font-mono font-medium text-navy tabular-nums">
                      {project.reraRegistrationNumber ?? '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Authority</dt>
                    <dd className="font-medium text-navy">{project.reraAuthorityName ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Valid until</dt>
                    <dd className="font-medium text-navy tabular-nums">
                      {formatDate(project.reraValidUntil)}
                    </dd>
                  </div>
                </dl>
                {project.reraPortalUrl ? (
                  <a
                    href={project.reraPortalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonVariants({ variant: 'outline', size: 'sm' }) + ' w-full'}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Verify on RERA portal
                  </a>
                ) : null}
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader className="pb-3">
                <span className="mb-1 flex h-9 w-9 items-center justify-center rounded-lg bg-emerald/10 text-emerald">
                  <ShieldCheck className="h-5 w-5" />
                </span>
                <CardTitle className="text-base">RERA registration</CardTitle>
                <CardDescription>
                  State RERA details recorded against this project.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <dl className="space-y-2 text-xs">
                  <div>
                    <dt className="text-muted-foreground">Status</dt>
                    <dd className="font-medium text-navy">
                      {project.isReraExempt ? 'Exempt from RERA registration' : 'Registered'}
                    </dd>
                  </div>
                  {!project.isReraExempt ? (
                    <>
                      <div>
                        <dt className="text-muted-foreground">Registration number</dt>
                        <dd className="break-words font-mono font-medium text-navy tabular-nums">
                          {project.reraRegistrationNumber ?? '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Authority</dt>
                        <dd className="font-medium text-navy">
                          {project.reraAuthorityName ?? '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Valid until</dt>
                        <dd className="font-medium text-navy tabular-nums">
                          {formatDate(project.reraValidUntil)}
                        </dd>
                      </div>
                    </>
                  ) : null}
                </dl>
                {!project.isReraExempt && project.reraPortalUrl ? (
                  <a
                    href={project.reraPortalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonVariants({ variant: 'outline', size: 'sm' }) + ' w-full'}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Visit RERA portal
                  </a>
                ) : null}
              </CardContent>
            </Card>
          )}

          <Card className="border-navy/20 bg-navy text-white">
            <CardHeader className="pb-3">
              <span className="mb-1 flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-emerald">
                <Lock className="h-5 w-5" />
              </span>
              <CardTitle className="text-base text-white">Commission terms are partner-only</CardTitle>
              <CardDescription className="text-white/70">
                Login as an approved partner to view commission terms for this project.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs leading-relaxed text-white/75">
                Signed-in partners with APPROVED KYC can review active DIRECT and PLATFORM
                commission mandates, builder commission rates, retention and projected partner
                share based on their current tier.
              </p>
              <div className="flex flex-col gap-2">
                <Link href="/login" className={buttonVariants({ variant: 'accent', size: 'sm' })}>
                  Sign in as partner
                </Link>
                <Link
                  href="/register"
                  className="inline-flex h-9 items-center justify-center rounded-md border border-white/25 px-3 text-sm font-medium text-white transition-colors hover:bg-white/10"
                >
                  Register as partner
                </Link>
                <Link
                  href="/partner/projects"
                  className="text-center text-xs text-emerald underline-offset-4 hover:underline"
                >
                  Approved partner? Open partner projects
                </Link>
              </div>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
