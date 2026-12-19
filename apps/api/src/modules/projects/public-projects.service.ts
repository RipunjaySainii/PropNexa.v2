import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type {
  PublicProjectDetailDto,
  PublicProjectListItemDto,
  PublicProjectMediaDto,
  PublicProjectUnitDto,
  PublicProjectsQueryInput,
} from '@propnexa/shared';
import { AppError } from '../../common/errors/app-error';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import {
  builders,
  cities,
  projectMedia,
  projects,
  projectUnits,
  propertyCategories,
  regions,
  states,
} from '../../db/schema';
import { STORAGE_ADAPTER, type StorageAdapter } from '../../adapters/storage/storage.adapter';

export interface StreamableFilePayload {
  data: Buffer;
  mimeType: string;
}

const PUBLIC_PROJECT_COLUMNS = {
  id: projects.id,
  slug: projects.slug,
  title: projects.title,
  builderBrandName: builders.brandName,
  city: cities.name,
  state: states.name,
  category: propertyCategories.name,
  locality: projects.locality,
  possessionStatus: projects.possessionStatus,
  expectedPossessionDate: projects.expectedPossessionDate,
  priceMinPaise: projects.priceMinPaise,
  priceMaxPaise: projects.priceMaxPaise,
  reraRegistrationNumber: projects.reraRegistrationNumber,
  reraShortCode: projects.reraShortCode,
  reraAuthorityName: projects.reraAuthorityName,
  reraPortalUrl: projects.reraPortalUrl,
  reraValidUntil: projects.reraValidUntil,
  isReraExempt: projects.isReraExempt,
  isFeatured: projects.isFeatured,
  inventoryUpdatedAt: projects.inventoryUpdatedAt,
  primaryImageStorageKey: projects.primaryImageStorageKey,
};

function mimeTypeFromKey(storageKey: string): string {
  const lower = storageKey.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'application/octet-stream';
}

@Injectable()
export class PublicProjectsService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    @Inject(STORAGE_ADAPTER) private readonly storage: StorageAdapter,
  ) {}

  async list(query: PublicProjectsQueryInput) {
    const conditions: SQL[] = [eq(projects.approvalStatus, 'LIVE')];

    if (query.region) {
      conditions.push(
        or(eq(regions.slug, query.region), sql`${regions.id}::text = ${query.region}`)!,
      );
    }
    if (query.city) {
      conditions.push(or(eq(cities.slug, query.city), sql`${cities.id}::text = ${query.city}`)!);
    }
    if (query.category) {
      conditions.push(
        or(
          eq(propertyCategories.slug, query.category),
          sql`${propertyCategories.id}::text = ${query.category}`,
        )!,
      );
    }
    if (query.possessionStatus) {
      conditions.push(eq(projects.possessionStatus, query.possessionStatus));
    }
    if (query.minPricePaise) {
      conditions.push(gte(projects.priceMaxPaise, BigInt(query.minPricePaise)));
    }
    if (query.maxPricePaise) {
      conditions.push(lte(projects.priceMinPaise, BigInt(query.maxPricePaise)));
    }
    if (query.search) {
      const pattern = `%${query.search.replace(/[%_]/g, (character) => `\\${character}`)}%`;
      conditions.push(
        or(
          ilike(projects.title, pattern),
          ilike(projects.locality, pattern),
          ilike(builders.brandName, pattern),
          ilike(cities.name, pattern),
        )!,
      );
    }
    if (query.featured === 'true' || query.featured === '1') {
      conditions.push(
        and(
          eq(projects.isFeatured, true),
          or(isNull(projects.featuredUntil), gt(projects.featuredUntil, new Date()))!,
        )!,
      );
    } else if (query.featured === 'false' || query.featured === '0') {
      conditions.push(eq(projects.isFeatured, false));
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = and(...conditions);

    const rows = await this.db
      .select(PUBLIC_PROJECT_COLUMNS)
      .from(projects)
      .innerJoin(builders, eq(projects.builderId, builders.id))
      .innerJoin(cities, eq(projects.cityId, cities.id))
      .innerJoin(states, eq(cities.stateCode, states.code))
      .innerJoin(propertyCategories, eq(projects.categoryId, propertyCategories.id))
      .innerJoin(regions, eq(cities.regionId, regions.id))
      .where(where)
      .orderBy(desc(projects.isFeatured), asc(projects.title))
      .limit(limit)
      .offset((page - 1) * limit);

    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(projects)
      .innerJoin(builders, eq(projects.builderId, builders.id))
      .innerJoin(cities, eq(projects.cityId, cities.id))
      .innerJoin(states, eq(cities.stateCode, states.code))
      .innerJoin(propertyCategories, eq(projects.categoryId, propertyCategories.id))
      .innerJoin(regions, eq(cities.regionId, regions.id))
      .where(where);

    const mediaByProject = await this.loadApprovedImageMedia(rows.map((row) => row.id));
    const total = Number(countRow?.total ?? 0);

    return {
      data: rows.map((row) => this.toListItem(row, mediaByProject)),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async getBySlug(slug: string): Promise<PublicProjectDetailDto> {
    const [row] = await this.db
      .select({
        ...PUBLIC_PROJECT_COLUMNS,
        description: projects.description,
        requiresQrOnAds: states.requiresQrOnAds,
        reraQrStorageKey: projects.reraQrStorageKey,
      })
      .from(projects)
      .innerJoin(builders, eq(projects.builderId, builders.id))
      .innerJoin(cities, eq(projects.cityId, cities.id))
      .innerJoin(states, eq(cities.stateCode, states.code))
      .innerJoin(propertyCategories, eq(projects.categoryId, propertyCategories.id))
      .where(and(eq(projects.slug, slug), eq(projects.approvalStatus, 'LIVE')))
      .limit(1);

    if (!row) {
      throw new AppError('NOT_FOUND', 'Project not found.');
    }

    const unitRows = await this.db
      .select({
        id: projectUnits.id,
        unitLabel: projectUnits.unitLabel,
        carpetAreaSqft: projectUnits.carpetAreaSqft,
        superAreaSqft: projectUnits.superAreaSqft,
        basePricePaise: projectUnits.basePricePaise,
        totalUnits: projectUnits.totalUnits,
        availableUnits: projectUnits.availableUnits,
        availabilityStatus: projectUnits.availabilityStatus,
      })
      .from(projectUnits)
      .where(eq(projectUnits.projectId, row.id))
      .orderBy(asc(projectUnits.unitLabel));

    const mediaRows = await this.db
      .select({
        id: projectMedia.id,
        mediaType: projectMedia.mediaType,
        title: projectMedia.title,
        sortOrder: projectMedia.sortOrder,
        storageKey: projectMedia.storageKey,
      })
      .from(projectMedia)
      .where(
        and(
          eq(projectMedia.projectId, row.id),
          eq(projectMedia.isPublic, true),
          eq(projectMedia.isApproved, true),
        ),
      )
      .orderBy(asc(projectMedia.sortOrder), asc(projectMedia.createdAt));

    const media: PublicProjectMediaDto[] = mediaRows.map((mediaRow) => ({
      id: mediaRow.id,
      mediaType: mediaRow.mediaType,
      title: mediaRow.title,
      url: `/api/v1/public/projects/${row.slug}/media/${mediaRow.id}`,
      sortOrder: mediaRow.sortOrder,
    }));

    const primaryMedia =
      mediaRows.find((mediaRow) => mediaRow.storageKey === row.primaryImageStorageKey) ??
      mediaRows.find((mediaRow) => mediaRow.mediaType === 'IMAGE') ??
      null;

    const units: PublicProjectUnitDto[] = unitRows.map((unit) => ({
      id: unit.id,
      unitLabel: unit.unitLabel,
      carpetAreaSqft: unit.carpetAreaSqft ?? null,
      superAreaSqft: unit.superAreaSqft ?? null,
      basePricePaise: unit.basePricePaise.toString(),
      totalUnits: unit.totalUnits,
      availableUnits: unit.availableUnits,
      availabilityStatus: unit.availabilityStatus,
    }));

    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      builderBrandName: row.builderBrandName,
      city: row.city,
      state: row.state,
      category: row.category,
      locality: row.locality,
      description: row.description,
      possessionStatus: row.possessionStatus,
      expectedPossessionDate: row.expectedPossessionDate ?? null,
      priceMinPaise: row.priceMinPaise.toString(),
      priceMaxPaise: row.priceMaxPaise.toString(),
      reraRegistrationNumber: row.reraRegistrationNumber ?? null,
      reraShortCode: row.reraShortCode ?? null,
      reraAuthorityName: row.reraAuthorityName ?? null,
      reraPortalUrl: row.reraPortalUrl ?? null,
      reraValidUntil: row.reraValidUntil ?? null,
      isReraExempt: row.isReraExempt,
      isFeatured: row.isFeatured,
      primaryImageUrl: primaryMedia
        ? `/api/v1/public/projects/${row.slug}/media/${primaryMedia.id}`
        : null,
      inventoryUpdatedAt: row.inventoryUpdatedAt ? row.inventoryUpdatedAt.toISOString() : null,
      requiresQrOnAds: row.requiresQrOnAds,
      reraQrUrl:
        row.requiresQrOnAds && row.reraQrStorageKey
          ? `/api/v1/public/projects/${row.slug}/rera-qr`
          : null,
      units,
      media,
    };
  }

  async getPublicMedia(slug: string, mediaId: string): Promise<StreamableFilePayload> {
    const [row] = await this.db
      .select({
        id: projectMedia.id,
        storageKey: projectMedia.storageKey,
        isPublic: projectMedia.isPublic,
        isApproved: projectMedia.isApproved,
      })
      .from(projectMedia)
      .innerJoin(projects, eq(projectMedia.projectId, projects.id))
      .where(
        and(
          eq(projects.slug, slug),
          eq(projects.approvalStatus, 'LIVE'),
          eq(projectMedia.id, mediaId),
          eq(projectMedia.isPublic, true),
          eq(projectMedia.isApproved, true),
        ),
      )
      .limit(1);

    if (!row) {
      throw new AppError('NOT_FOUND', 'Media not found.');
    }

    return {
      data: await this.readStorageObject(row.storageKey),
      mimeType: mimeTypeFromKey(row.storageKey),
    };
  }

  async getPublicReraQr(slug: string): Promise<StreamableFilePayload> {
    const [row] = await this.db
      .select({
        qrStorageKey: projects.reraQrStorageKey,
        requiresQrOnAds: states.requiresQrOnAds,
      })
      .from(projects)
      .innerJoin(cities, eq(projects.cityId, cities.id))
      .innerJoin(states, eq(cities.stateCode, states.code))
      .where(and(eq(projects.slug, slug), eq(projects.approvalStatus, 'LIVE')))
      .limit(1);

    if (!row || !row.requiresQrOnAds || !row.qrStorageKey) {
      throw new AppError('NOT_FOUND', 'RERA QR code not found.');
    }

    return {
      data: await this.readStorageObject(row.qrStorageKey),
      mimeType: mimeTypeFromKey(row.qrStorageKey),
    };
  }

  private async readStorageObject(storageKey: string): Promise<Buffer> {
    try {
      return await this.storage.getObject(storageKey);
    } catch {
      throw new AppError('NOT_FOUND', 'File not found.');
    }
  }

  private async loadApprovedImageMedia(projectIds: string[]) {
    if (projectIds.length === 0) return new Map<string, Array<{ id: string; storageKey: string }>>();
    const rows = await this.db
      .select({
        id: projectMedia.id,
        projectId: projectMedia.projectId,
        mediaType: projectMedia.mediaType,
        storageKey: projectMedia.storageKey,
      })
      .from(projectMedia)
      .where(
        and(
          inArray(projectMedia.projectId, projectIds),
          eq(projectMedia.isPublic, true),
          eq(projectMedia.isApproved, true),
          eq(projectMedia.mediaType, 'IMAGE'),
        ),
      )
      .orderBy(asc(projectMedia.sortOrder), asc(projectMedia.createdAt));

    const grouped = new Map<string, Array<{ id: string; storageKey: string }>>();
    for (const row of rows) {
      const list = grouped.get(row.projectId) ?? [];
      list.push({ id: row.id, storageKey: row.storageKey });
      grouped.set(row.projectId, list);
    }
    return grouped;
  }

  private toListItem(
    row: {
      id: string;
      slug: string;
      title: string;
      builderBrandName: string;
      city: string;
      state: string;
      category: string;
      locality: string;
      possessionStatus: string;
      expectedPossessionDate: string | null;
      priceMinPaise: bigint;
      priceMaxPaise: bigint;
      reraRegistrationNumber: string | null;
      reraShortCode: string | null;
      reraAuthorityName: string | null;
      reraPortalUrl: string | null;
      reraValidUntil: string | null;
      isReraExempt: boolean;
      isFeatured: boolean;
      inventoryUpdatedAt: Date | null;
      primaryImageStorageKey: string | null;
    },
    mediaByProject: Map<string, Array<{ id: string; storageKey: string }>>,
  ): PublicProjectListItemDto {
    const media = mediaByProject.get(row.id) ?? [];
    const primary =
      media.find((item) => item.storageKey === row.primaryImageStorageKey) ?? media[0] ?? null;

    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      builderBrandName: row.builderBrandName,
      city: row.city,
      state: row.state,
      category: row.category,
      locality: row.locality,
      possessionStatus: row.possessionStatus,
      expectedPossessionDate: row.expectedPossessionDate ?? null,
      priceMinPaise: row.priceMinPaise.toString(),
      priceMaxPaise: row.priceMaxPaise.toString(),
      reraRegistrationNumber: row.reraRegistrationNumber ?? null,
      reraShortCode: row.reraShortCode ?? null,
      reraAuthorityName: row.reraAuthorityName ?? null,
      reraPortalUrl: row.reraPortalUrl ?? null,
      reraValidUntil: row.reraValidUntil ?? null,
      isReraExempt: row.isReraExempt,
      isFeatured: row.isFeatured,
      primaryImageUrl: primary ? `/api/v1/public/projects/${row.slug}/media/${primary.id}` : null,
      inventoryUpdatedAt: row.inventoryUpdatedAt ? row.inventoryUpdatedAt.toISOString() : null,
    };
  }
}
