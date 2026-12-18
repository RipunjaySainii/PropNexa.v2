import { Inject, Injectable } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import {
  cities,
  languages,
  propertyCategories,
  regions,
  states,
} from '../../db/schema';

@Injectable()
export class ReferenceService {
  constructor(@Inject(DRIZZLE_DB) private readonly db: Database) {}

  async getPublicReference() {
    const [languageRows, stateRows, regionRows, cityRows, categoryRows] = await Promise.all([
      this.db
        .select({
          code: languages.code,
          name: languages.name,
          displayOrder: languages.displayOrder,
        })
        .from(languages)
        .where(eq(languages.isActive, true))
        .orderBy(asc(languages.displayOrder)),
      this.db
        .select({
          code: states.code,
          name: states.name,
          reraAuthorityName: states.reraAuthorityName,
          reraPortalUrl: states.reraPortalUrl,
          requiresQrOnAds: states.requiresQrOnAds,
        })
        .from(states)
        .where(eq(states.isActive, true))
        .orderBy(asc(states.name)),
      this.db
        .select({
          id: regions.id,
          slug: regions.slug,
          name: regions.name,
          displayOrder: regions.displayOrder,
        })
        .from(regions)
        .where(eq(regions.isActive, true))
        .orderBy(asc(regions.displayOrder)),
      this.db
        .select({
          id: cities.id,
          regionId: cities.regionId,
          stateCode: cities.stateCode,
          slug: cities.slug,
          name: cities.name,
          isHub: cities.isHub,
          displayOrder: cities.displayOrder,
        })
        .from(cities)
        .where(eq(cities.isActive, true))
        .orderBy(asc(cities.displayOrder)),
      this.db
        .select({
          id: propertyCategories.id,
          slug: propertyCategories.slug,
          name: propertyCategories.name,
          description: propertyCategories.description,
          displayOrder: propertyCategories.displayOrder,
        })
        .from(propertyCategories)
        .where(eq(propertyCategories.isActive, true))
        .orderBy(asc(propertyCategories.displayOrder)),
    ]);

    return {
      languages: languageRows,
      states: stateRows,
      regions: regionRows.map((region) => ({
        id: region.id,
        slug: region.slug,
        name: region.name,
        cities: cityRows
          .filter((city) => city.regionId === region.id)
          .map(({ regionId: _regionId, displayOrder: _displayOrder, ...city }) => city),
      })),
      propertyCategories: categoryRows.map(
        ({ displayOrder: _displayOrder, ...category }) => category,
      ),
    };
  }
}
