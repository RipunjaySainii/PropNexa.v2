import fs from 'node:fs/promises';
import path from 'node:path';
import argon2 from 'argon2';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { BRAND, mulBps } from '@propnexa/shared';
import { findRepoRoot, loadEnv } from '../config/env';
import { encryptField } from '../common/crypto/aes-gcm';
import {
  hashBuyerPhone,
  hashOtpCode,
} from '../common/crypto/token-hash';
import * as schema from './schema';
import {
  auditLogs,
  bookings,
  builderMembers,
  builders,
  buyerConsents,
  cities,
  commissionLedgerEntries,
  commissionMandates,
  leadCommercialTerms,
  leadDisputes,
  leads,
  leadStatusHistory,
  otpChallenges,
  partnerProfiles,
  projectMedia,
  projects,
  projectUnits,
  propertyCategories,
  users,
} from './schema';
import {
  SEED_IDS,
  SEED_PASSWORD,
  SEEDED,
} from './seed-fixtures';
import { parseCliDatabaseArg, resolveDatabaseUrl } from './db-url';

type Database = NodePgDatabase<typeof schema>;

export interface SeedSummary {
  users: number;
  partnerProfiles: number;
  builders: number;
  builderMembers: number;
  projects: number;
  commissionMandates: number;
  otpChallenges: number;
  leads: number;
  buyerConsents: number;
  leadCommercialTerms: number;
  leadStatusHistory: number;
  bookings: number;
  commissionLedgerEntries: number;
  leadDisputes: number;
  auditLogs: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

async function hasRow(
  db: Database,
  table: any,
  column: any,
  value: unknown,
): Promise<boolean> {
  const [row] = await db.select({ value: column }).from(table).where(eq(column, value)).limit(1);
  return Boolean(row);
}

async function countRows(db: Database, table: any): Promise<number> {
  const [row] = await db.select({ value: sql<number>`count(*)::int` }).from(table);
  return Number(row?.value ?? 0);
}

function dateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export async function seedDatabase(
  databaseUrl?: string,
  options: { print?: boolean } = {},
): Promise<SeedSummary> {
  const env = loadEnv();
  if (env.NODE_ENV === 'production' || process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run the development seed against NODE_ENV=production');
  }
  const resolvedUrl =
    databaseUrl ?? resolveDatabaseUrl(parseCliDatabaseArg(process.argv.slice(2)));
  const pool = new Pool({ connectionString: resolvedUrl });
  const db = drizzle(pool, { schema });

  try {
    const [cityCountRow] = await db.select({ value: sql<number>`count(*)::int` }).from(cities);
    if (Number(cityCountRow?.value ?? 0) === 0) {
      throw new Error('Baseline reference data is missing. Apply db/schema.sql before seeding.');
    }

    const now = new Date();
    const daysAgo = (days: number) => new Date(now.getTime() - days * DAY_MS);
    const pepper = env.PHONE_HASH_PEPPER;

    // -------------------------------------------------------------------------
    // Users
    // -------------------------------------------------------------------------
    const userSpecs = [
      { ...SEEDED.superAdmin, totpSecret: SEEDED.superAdmin.totpSecret },
      { ...SEEDED.opsAdmin, totpSecret: SEEDED.opsAdmin.totpSecret },
      { ...SEEDED.builderNcrUser, totpSecret: undefined },
      { ...SEEDED.builderGujUser, totpSecret: undefined },
      { ...SEEDED.partnerA, totpSecret: undefined },
      { ...SEEDED.partnerB, totpSecret: undefined },
      { ...SEEDED.partnerC, totpSecret: undefined },
    ];
    const missingUsers: typeof userSpecs = [];
    for (const spec of userSpecs) {
      if (!(await hasRow(db, users, users.id, spec.id))) missingUsers.push(spec);
    }
    const passwordHash =
      missingUsers.length > 0
        ? await argon2.hash(SEED_PASSWORD, { type: argon2.argon2id })
        : '';
    for (const spec of missingUsers) {
      const isAdmin = spec.role === 'SUPER_ADMIN' || spec.role === 'OPS_ADMIN';
      await db.insert(users).values({
        id: spec.id,
        email: spec.email,
        phoneE164: spec.phone,
        fullName: spec.fullName,
        passwordHash,
        role: spec.role,
        status: 'ACTIVE',
        emailVerifiedAt: spec.email ? new Date() : null,
        totpSecretEncrypted:
          isAdmin && spec.totpSecret
            ? encryptField(spec.totpSecret, env.FIELD_ENCRYPTION_KEY)
            : null,
        totpEnabled: isAdmin,
        preferredLanguage: 'en',
      });
    }

    // -------------------------------------------------------------------------
    // Partner profiles
    // -------------------------------------------------------------------------
    const [gurugram] = await db
      .select({ id: cities.id })
      .from(cities)
      .where(eq(cities.slug, 'gurugram'))
      .limit(1);
    const [ahmedabad] = await db
      .select({ id: cities.id })
      .from(cities)
      .where(eq(cities.slug, 'ahmedabad'))
      .limit(1);
    if (!gurugram || !ahmedabad) throw new Error('Expected baseline cities are missing');

    const partnerProfileSpecs = [
      {
        userId: SEEDED.partnerA.id,
        partnerKind: SEEDED.partnerA.partnerKind,
        yearsExperience: 5,
        primaryCityId: gurugram.id,
        panLast4: 'A001',
        panHash: 'a'.repeat(64),
        kycStatus: 'APPROVED' as const,
        currentTierCache: 'STANDARD' as const,
      },
      {
        userId: SEEDED.partnerB.id,
        partnerKind: SEEDED.partnerB.partnerKind,
        yearsExperience: 9,
        primaryCityId: ahmedabad.id,
        panLast4: 'B002',
        panHash: 'b'.repeat(64),
        kycStatus: 'APPROVED' as const,
        currentTierCache: 'GOLD' as const,
      },
      {
        userId: SEEDED.partnerC.id,
        partnerKind: SEEDED.partnerC.partnerKind,
        yearsExperience: 2,
        primaryCityId: gurugram.id,
        panLast4: 'C003',
        panHash: 'c'.repeat(64),
        kycStatus: 'PENDING_REVIEW' as const,
        currentTierCache: 'STANDARD' as const,
      },
    ];
    for (const spec of partnerProfileSpecs) {
      if (await hasRow(db, partnerProfiles, partnerProfiles.userId, spec.userId)) continue;
      const approved = spec.kycStatus === 'APPROVED';
      await db.insert(partnerProfiles).values({
        userId: spec.userId,
        partnerKind: spec.partnerKind,
        yearsExperience: spec.yearsExperience,
        primaryCityId: spec.primaryCityId,
        panLast4: spec.panLast4,
        panHash: spec.panHash,
        kycStatus: spec.kycStatus,
        kycReviewedByUserId: approved ? SEEDED.superAdmin.id : null,
        kycReviewedAt: approved ? daysAgo(30) : null,
        currentTierCache: spec.currentTierCache,
        tierCacheUpdatedAt: spec.currentTierCache === 'GOLD' ? daysAgo(10) : daysAgo(30),
      });
    }

    // -------------------------------------------------------------------------
    // Builders and builder memberships
    // -------------------------------------------------------------------------
    const builderSpecs = [
      {
        id: SEED_IDS.builders.ncr,
        legalName: 'SEEDED NCR Developments Private Limited',
        brandName: 'SEEDED NCR Developments',
        gstin: '06AABCU9603R1ZM',
        panLast4: '9603',
        panHash: 'd'.repeat(64),
        authorizedSignatoryName: 'SEEDED NCR Authorized Signatory',
        authorizedSignatoryEmail: 'signatory.ncr@seeded.propnexa.local',
        registeredAddress: 'SEEDED Tower, Golf Course Road, Gurugram, Haryana',
        hqCityId: gurugram.id,
      },
      {
        id: SEED_IDS.builders.gujarat,
        legalName: 'SEEDED Gujarat Landmarks Private Limited',
        brandName: 'SEEDED Gujarat Landmarks',
        gstin: '24AABCU9603R1ZM',
        panLast4: '9604',
        panHash: 'e'.repeat(64),
        authorizedSignatoryName: 'SEEDED Gujarat Authorized Signatory',
        authorizedSignatoryEmail: 'signatory.gujarat@seeded.propnexa.local',
        registeredAddress: 'SEEDED House, SG Highway, Ahmedabad, Gujarat',
        hqCityId: ahmedabad.id,
      },
    ];
    for (const spec of builderSpecs) {
      if (await hasRow(db, builders, builders.id, spec.id)) continue;
      await db.insert(builders).values({
        ...spec,
        verificationStatus: 'APPROVED',
        agreementSignedAt: daysAgo(45),
        verifiedByUserId: SEEDED.superAdmin.id,
        verifiedAt: daysAgo(40),
      });
    }

    const builderMemberSpecs = [
      {
        id: SEED_IDS.builderMembers.ncr,
        builderId: SEED_IDS.builders.ncr,
        userId: SEEDED.builderNcrUser.id,
        memberRole: 'OWNER' as const,
      },
      {
        id: SEED_IDS.builderMembers.gujarat,
        builderId: SEED_IDS.builders.gujarat,
        userId: SEEDED.builderGujUser.id,
        memberRole: 'OWNER' as const,
      },
    ];
    for (const spec of builderMemberSpecs) {
      if (await hasRow(db, builderMembers, builderMembers.id, spec.id)) continue;
      await db.insert(builderMembers).values(spec);
    }

    // -------------------------------------------------------------------------
    // Projects (4 LIVE across all launch categories + 1 PENDING_REVIEW)
    // -------------------------------------------------------------------------
    const categoryRows = await db
      .select({ id: propertyCategories.id, slug: propertyCategories.slug })
      .from(propertyCategories);
    const categoryBySlug = new Map(categoryRows.map((row) => [row.slug, row.id]));
    const cityRows = await db.select({ id: cities.id, slug: cities.slug }).from(cities);
    const cityBySlug = new Map(cityRows.map((row) => [row.slug, row.id]));
    const categoryId = (slug: string): string => {
      const value = categoryBySlug.get(slug);
      if (!value) throw new Error(`Missing category ${slug}`);
      return value;
    };
    const cityId = (slug: string): string => {
      const value = cityBySlug.get(slug);
      if (!value) throw new Error(`Missing city ${slug}`);
      return value;
    };

    const projectSpecs = [
      {
        id: SEED_IDS.projects.gurugramResidential,
        slug: 'seeded-gurugram-residential-heights',
        builderId: SEED_IDS.builders.ncr,
        cityId: cityId('gurugram'),
        categoryId: categoryId('residential'),
        title: 'SEEDED Gurugram Residential Heights',
        locality: 'Sector 79, Gurugram',
        description: 'SEEDED demo residential project for Milestone 1 verification.',
        approvalStatus: 'LIVE' as const,
        possessionStatus: 'UNDER_CONSTRUCTION' as const,
        expectedPossessionDate: '2029-06-30',
        priceMinPaise: 7_500_000_00n,
        priceMaxPaise: 2_50_00_000_00n,
        reraRegistrationNumber: 'SEEDED/HRERA/GGM/2026/0001',
        reraShortCode: null,
        reraAuthorityName: 'HRERA Gurugram / Panchkula',
        reraPortalUrl: 'https://haryanarera.gov.in',
        reraQrStorageKey: null,
        reraValidUntil: '2029-12-31',
        primaryImageStorageKey: 'seed/projects/gurugram-residential.svg',
      },
      {
        id: SEED_IDS.projects.noidaCommercial,
        slug: 'seeded-noida-commercial-sco',
        builderId: SEED_IDS.builders.ncr,
        cityId: cityId('noida'),
        categoryId: categoryId('commercial'),
        title: 'SEEDED Noida Commercial SCO',
        locality: 'Sector 150, Noida',
        description: 'SEEDED demo commercial SCO project for Milestone 1 verification.',
        approvalStatus: 'LIVE' as const,
        possessionStatus: 'NEW_LAUNCH' as const,
        expectedPossessionDate: '2030-03-31',
        priceMinPaise: 1_20_00_000_00n,
        priceMaxPaise: 5_00_00_000_00n,
        reraRegistrationNumber: 'SEEDED/UPRERA/2026/0002',
        reraShortCode: null,
        reraAuthorityName: 'UP RERA',
        reraPortalUrl: 'https://www.up-rera.in',
        reraQrStorageKey: null,
        reraValidUntil: '2029-12-31',
        primaryImageStorageKey: 'seed/projects/noida-commercial.svg',
      },
      {
        id: SEED_IDS.projects.dholeraPlots,
        slug: 'seeded-dholera-plotted-development',
        builderId: SEED_IDS.builders.gujarat,
        cityId: cityId('dholera'),
        categoryId: categoryId('plots-land'),
        title: 'SEEDED Dholera Plotted Development',
        locality: 'Dholera Special Investment Region, Gujarat',
        description: 'SEEDED demo plotted development for Milestone 1 verification.',
        approvalStatus: 'LIVE' as const,
        possessionStatus: 'READY_TO_MOVE' as const,
        expectedPossessionDate: '2026-12-31',
        priceMinPaise: 30_00_000_00n,
        priceMaxPaise: 1_10_00_000_00n,
        reraRegistrationNumber: 'SEEDED/GUJRERA/2026/0003',
        reraShortCode: null,
        reraAuthorityName: 'GujRERA',
        reraPortalUrl: 'https://gujrera.gujarat.gov.in',
        reraQrStorageKey: null,
        reraValidUntil: '2029-12-31',
        primaryImageStorageKey: 'seed/projects/dholera-plots.svg',
      },
      {
        id: SEED_IDS.projects.ahmedabadVillas,
        slug: 'seeded-ahmedabad-villa-community',
        builderId: SEED_IDS.builders.gujarat,
        cityId: cityId('ahmedabad'),
        categoryId: categoryId('villas-farmhouses'),
        title: 'SEEDED Ahmedabad Villa Community',
        locality: 'Sanand Road, Ahmedabad',
        description: 'SEEDED demo villa/farmhouse community with dummy Gujarat RERA short code.',
        approvalStatus: 'LIVE' as const,
        possessionStatus: 'UNDER_CONSTRUCTION' as const,
        expectedPossessionDate: '2028-12-31',
        priceMinPaise: 1_50_00_000_00n,
        priceMaxPaise: 3_50_00_000_00n,
        reraRegistrationNumber: 'SEEDED/GUJRERA/2026/0004',
        reraShortCode: 'SEEDED-RAA-GJ-0001',
        reraAuthorityName: 'GujRERA',
        reraPortalUrl: 'https://gujrera.gujarat.gov.in',
        reraQrStorageKey: 'seed/rera/ahmedabad-villas-qr.png',
        reraValidUntil: '2029-12-31',
        primaryImageStorageKey: 'seed/projects/ahmedabad-villas.svg',
      },
      {
        id: SEED_IDS.projects.sohnaPending,
        slug: 'seeded-sohna-pending-review',
        builderId: SEED_IDS.builders.ncr,
        cityId: cityId('sohna'),
        categoryId: categoryId('residential'),
        title: 'SEEDED Sohna Residential (Pending Review)',
        locality: 'Sohna Road, Haryana',
        description: 'SEEDED demo project awaiting admin approval.',
        approvalStatus: 'PENDING_REVIEW' as const,
        possessionStatus: 'NEW_LAUNCH' as const,
        expectedPossessionDate: '2030-09-30',
        priceMinPaise: 60_00_000_00n,
        priceMaxPaise: 1_40_00_000_00n,
        reraRegistrationNumber: 'SEEDED/HRERA/2026/0005',
        reraShortCode: null,
        reraAuthorityName: 'HRERA Gurugram / Panchkula',
        reraPortalUrl: 'https://haryanarera.gov.in',
        reraQrStorageKey: null,
        reraValidUntil: '2029-12-31',
        primaryImageStorageKey: 'seed/projects/sohna-pending.svg',
      },
    ];
    for (const spec of projectSpecs) {
      if (await hasRow(db, projects, projects.id, spec.id)) continue;
      const isLive = spec.approvalStatus === 'LIVE';
      await db.insert(projects).values({
        ...spec,
        isFeatured: false,
        priceCurrency: 'INR',
        isReraExempt: false,
        inventoryUpdatedAt: daysAgo(3),
        submittedAt: isLive ? daysAgo(25) : daysAgo(2),
        approvedByUserId: isLive ? SEEDED.superAdmin.id : null,
        approvedAt: isLive ? daysAgo(20) : null,
      });
    }

    // -------------------------------------------------------------------------
    // Seed public units and approved public media for the 4 LIVE projects.
    // Tiny valid PNG bytes are written to LOCAL_UPLOAD_DIR so local previews
    // never point at missing files.
    // -------------------------------------------------------------------------
    const uploadRoot = path.resolve(findRepoRoot(), env.LOCAL_UPLOAD_DIR);
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
      'base64',
    );
    const ensureSeedFile = async (key: string): Promise<void> => {
      const target = path.resolve(uploadRoot, ...key.split('/'));
      if (!target.startsWith(`${uploadRoot}${path.sep}`)) {
        throw new Error(`Refusing unsafe seed path: ${key}`);
      }
      try {
        await fs.access(target);
      } catch {
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, tinyPng);
      }
    };

    const liveProjectSeedMedia: Array<{
      projectKey: keyof typeof SEED_IDS.projects;
      projectId: string;
      slug: string;
    }> = [
      {
        projectKey: 'gurugramResidential',
        projectId: SEED_IDS.projects.gurugramResidential,
        slug: 'gurugram-residential',
      },
      {
        projectKey: 'noidaCommercial',
        projectId: SEED_IDS.projects.noidaCommercial,
        slug: 'noida-commercial',
      },
      {
        projectKey: 'dholeraPlots',
        projectId: SEED_IDS.projects.dholeraPlots,
        slug: 'dholera-plots',
      },
      {
        projectKey: 'ahmedabadVillas',
        projectId: SEED_IDS.projects.ahmedabadVillas,
        slug: 'ahmedabad-villas',
      },
    ];
    const unitSpecs = [
      { label: '2 BHK', area: '950.00', price: 7_500_000_00n, total: 40, available: 18 },
      { label: '3 BHK', area: '1350.00', price: 1_15_00_000_00n, total: 24, available: 9 },
    ];

    for (let index = 0; index < liveProjectSeedMedia.length; index += 1) {
      const project = liveProjectSeedMedia[index];
      const mediaKey = `seed/projects/${project.slug}.png`;
      await ensureSeedFile(mediaKey);
      const mediaId = `31000000-0000-4000-8000-00000000000${index + 1}`;
      if (!(await hasRow(db, projectMedia, projectMedia.id, mediaId))) {
        await db.insert(projectMedia).values({
          id: mediaId,
          projectId: project.projectId,
          mediaType: 'IMAGE',
          title: 'Project preview',
          storageKey: mediaKey,
          isPublic: true,
          isApproved: true,
          sortOrder: 0,
        });
      }

      for (let unitIndex = 0; unitIndex < unitSpecs.length; unitIndex += 1) {
        const unit = unitSpecs[unitIndex];
        const unitId = `32000000-0000-4000-8000-${String(index * 10 + unitIndex + 1).padStart(12, '0')}`;
        if (!(await hasRow(db, projectUnits, projectUnits.id, unitId))) {
          await db.insert(projectUnits).values({
            id: unitId,
            projectId: project.projectId,
            unitLabel: unit.label,
            carpetAreaSqft: unit.area,
            superAreaSqft: unit.area,
            basePricePaise: unit.price,
            totalUnits: unit.total,
            availableUnits: unit.available,
            availabilityStatus: 'AVAILABLE',
          });
        }
      }
    }
    await ensureSeedFile('seed/rera/ahmedabad-villas-qr.png');

    // -------------------------------------------------------------------------
    // Active DIRECT + PLATFORM mandates on the 4 LIVE projects
    // -------------------------------------------------------------------------
    const liveProjectIds = [
      SEED_IDS.projects.gurugramResidential,
      SEED_IDS.projects.noidaCommercial,
      SEED_IDS.projects.dholeraPlots,
      SEED_IDS.projects.ahmedabadVillas,
    ];
    const mandateKeys = [
      ['p1Direct', 0],
      ['p1Platform', 0],
      ['p2Direct', 1],
      ['p2Platform', 1],
      ['p3Direct', 2],
      ['p3Platform', 2],
      ['p4Direct', 3],
      ['p4Platform', 3],
    ] as const;
    const mandateRecords = mandateKeys.map(([key, projectIndex]) => {
      const isDirect = key.toLowerCase().includes('direct');
      return {
        key,
        id: SEED_IDS.mandates[key],
        projectId: liveProjectIds[projectIndex],
        route: (isDirect ? 'DIRECT' : 'PLATFORM') as 'DIRECT' | 'PLATFORM',
        versionNumber: 1,
        isActive: true,
        builderCommissionBps: isDirect ? 250 : 350,
        basePlatformRetentionBps: isDirect ? 0 : 1000,
        tierDiscountsAllowed: !isDirect,
        qualifyingEvent: 'BOOKING_VERIFIED',
        paymentTimelineDays: 30,
        deductionsNote: 'SEEDED demo terms: TDS as applicable; GST per tax invoice.',
        leadProtectionDays: 60,
        builderSlaHours: 48,
        effectiveFrom: daysAgo(20),
      };
    });
    for (const mandate of mandateRecords) {
      if (await hasRow(db, commissionMandates, commissionMandates.id, mandate.id)) continue;
      await db.insert(commissionMandates).values({
        id: mandate.id,
        projectId: mandate.projectId,
        route: mandate.route,
        versionNumber: mandate.versionNumber,
        isActive: true,
        builderCommissionBps: mandate.builderCommissionBps,
        basePlatformRetentionBps: mandate.basePlatformRetentionBps,
        tierDiscountsAllowed: mandate.tierDiscountsAllowed,
        qualifyingEvent: mandate.qualifyingEvent,
        paymentTimelineDays: mandate.paymentTimelineDays,
        deductionsNote: mandate.deductionsNote,
        leadProtectionDays: mandate.leadProtectionDays,
        builderSlaHours: mandate.builderSlaHours,
        effectiveFrom: mandate.effectiveFrom,
        createdByUserId: SEEDED.superAdmin.id,
        approvedByUserId: SEEDED.superAdmin.id,
      });
    }
    const mandateByKey = new Map(mandateRecords.map((mandate) => [mandate.key, mandate]));

    // -------------------------------------------------------------------------
    // Leads, buyer consent challenges, immutable snapshots & history
    // -------------------------------------------------------------------------
    const leadSpecs = [
      {
        key: 'submitted',
        id: SEED_IDS.leads.submitted,
        leadCode: 'SEED-L-0001',
        projectId: SEED_IDS.projects.gurugramResidential,
        builderId: SEED_IDS.builders.ncr,
        partnerUserId: SEEDED.partnerA.id,
        partnerRole: SEEDED.partnerA.role,
        commissionRoute: 'PLATFORM' as const,
        mandateKey: 'p1Platform' as const,
        buyerFullName: 'SEEDED Buyer One',
        buyerPhoneE164: '+919810000001',
        status: 'SUBMITTED' as const,
        submittedAt: daysAgo(1),
        slaDueAt: new Date(now.getTime() + 2 * DAY_MS),
        builderRespondedAt: null as Date | null,
        builderRejectionReason: null as string | null,
        protectionExpiresAt: null as Date | null,
        closedAt: null as Date | null,
        history: [{ fromStatus: null as string | null, toStatus: 'SUBMITTED' as const, at: daysAgo(1), actor: SEEDED.partnerA.id, role: SEEDED.partnerA.role, reason: null as string | null }],
      },
      {
        key: 'acceptedDirect',
        id: SEED_IDS.leads.acceptedDirect,
        leadCode: 'SEED-L-0002',
        projectId: SEED_IDS.projects.noidaCommercial,
        builderId: SEED_IDS.builders.ncr,
        partnerUserId: SEEDED.partnerA.id,
        partnerRole: SEEDED.partnerA.role,
        commissionRoute: 'DIRECT' as const,
        mandateKey: 'p2Direct' as const,
        buyerFullName: 'SEEDED Buyer Two',
        buyerPhoneE164: '+919810000002',
        status: 'ACCEPTED' as const,
        submittedAt: daysAgo(4),
        slaDueAt: daysAgo(2),
        builderRespondedAt: daysAgo(3),
        builderRejectionReason: null as string | null,
        protectionExpiresAt: new Date(now.getTime() + 57 * DAY_MS),
        closedAt: null as Date | null,
        history: [
          { fromStatus: null as string | null, toStatus: 'SUBMITTED' as const, at: daysAgo(4), actor: SEEDED.partnerA.id, role: SEEDED.partnerA.role, reason: null as string | null },
          { fromStatus: 'SUBMITTED' as const, toStatus: 'ACCEPTED' as const, at: daysAgo(3), actor: SEEDED.builderNcrUser.id, role: SEEDED.builderNcrUser.role, reason: 'SEEDED demo acceptance' },
        ],
      },
      {
        key: 'rejected',
        id: SEED_IDS.leads.rejected,
        leadCode: 'SEED-L-0003',
        projectId: SEED_IDS.projects.gurugramResidential,
        builderId: SEED_IDS.builders.ncr,
        partnerUserId: SEEDED.partnerA.id,
        partnerRole: SEEDED.partnerA.role,
        commissionRoute: 'PLATFORM' as const,
        mandateKey: 'p1Platform' as const,
        buyerFullName: 'SEEDED Buyer Three',
        buyerPhoneE164: '+919810000003',
        status: 'REJECTED' as const,
        submittedAt: daysAgo(8),
        slaDueAt: daysAgo(6),
        builderRespondedAt: daysAgo(7),
        builderRejectionReason: 'SEEDED demo rejection: buyer already registered with builder.',
        protectionExpiresAt: null as Date | null,
        closedAt: daysAgo(7),
        history: [
          { fromStatus: null as string | null, toStatus: 'SUBMITTED' as const, at: daysAgo(8), actor: SEEDED.partnerA.id, role: SEEDED.partnerA.role, reason: null as string | null },
          { fromStatus: 'SUBMITTED' as const, toStatus: 'REJECTED' as const, at: daysAgo(7), actor: SEEDED.builderNcrUser.id, role: SEEDED.builderNcrUser.role, reason: 'SEEDED demo rejection: buyer already registered with builder.' },
        ],
      },
      {
        key: 'bookedShowcase',
        id: SEED_IDS.leads.bookedShowcase,
        leadCode: 'SEED-L-0004',
        projectId: SEED_IDS.projects.gurugramResidential,
        builderId: SEED_IDS.builders.ncr,
        partnerUserId: SEEDED.partnerB.id,
        partnerRole: SEEDED.partnerB.role,
        commissionRoute: 'PLATFORM' as const,
        mandateKey: 'p1Platform' as const,
        buyerFullName: 'SEEDED Buyer Four (Showcase)',
        buyerPhoneE164: '+919810000004',
        status: 'BOOKED' as const,
        submittedAt: daysAgo(75),
        slaDueAt: daysAgo(73),
        builderRespondedAt: daysAgo(74),
        builderRejectionReason: null as string | null,
        protectionExpiresAt: new Date(now.getTime() + 50 * DAY_MS),
        closedAt: null as Date | null,
        history: [
          { fromStatus: null as string | null, toStatus: 'SUBMITTED' as const, at: daysAgo(75), actor: SEEDED.partnerB.id, role: SEEDED.partnerB.role, reason: null as string | null },
          { fromStatus: 'SUBMITTED' as const, toStatus: 'ACCEPTED' as const, at: daysAgo(74), actor: SEEDED.builderNcrUser.id, role: SEEDED.builderNcrUser.role, reason: 'SEEDED demo acceptance' },
          { fromStatus: 'ACCEPTED' as const, toStatus: 'BOOKED' as const, at: daysAgo(71), actor: SEEDED.builderNcrUser.id, role: SEEDED.builderNcrUser.role, reason: 'SEEDED demo booking' },
        ],
      },
      {
        key: 'bookedSecond',
        id: SEED_IDS.leads.bookedSecond,
        leadCode: 'SEED-L-0005',
        projectId: SEED_IDS.projects.noidaCommercial,
        builderId: SEED_IDS.builders.ncr,
        partnerUserId: SEEDED.partnerB.id,
        partnerRole: SEEDED.partnerB.role,
        commissionRoute: 'PLATFORM' as const,
        mandateKey: 'p2Platform' as const,
        buyerFullName: 'SEEDED Buyer Five',
        buyerPhoneE164: '+919810000005',
        status: 'BOOKED' as const,
        submittedAt: daysAgo(45),
        slaDueAt: daysAgo(43),
        builderRespondedAt: daysAgo(44),
        builderRejectionReason: null as string | null,
        protectionExpiresAt: new Date(now.getTime() + 50 * DAY_MS),
        closedAt: null as Date | null,
        history: [
          { fromStatus: null as string | null, toStatus: 'SUBMITTED' as const, at: daysAgo(45), actor: SEEDED.partnerB.id, role: SEEDED.partnerB.role, reason: null as string | null },
          { fromStatus: 'SUBMITTED' as const, toStatus: 'ACCEPTED' as const, at: daysAgo(44), actor: SEEDED.builderNcrUser.id, role: SEEDED.builderNcrUser.role, reason: 'SEEDED demo acceptance' },
          { fromStatus: 'ACCEPTED' as const, toStatus: 'BOOKED' as const, at: daysAgo(41), actor: SEEDED.builderNcrUser.id, role: SEEDED.builderNcrUser.role, reason: 'SEEDED demo booking' },
        ],
      },
      {
        key: 'bookedThird',
        id: SEED_IDS.leads.bookedThird,
        leadCode: 'SEED-L-0006',
        projectId: SEED_IDS.projects.dholeraPlots,
        builderId: SEED_IDS.builders.gujarat,
        partnerUserId: SEEDED.partnerB.id,
        partnerRole: SEEDED.partnerB.role,
        commissionRoute: 'PLATFORM' as const,
        mandateKey: 'p3Platform' as const,
        buyerFullName: 'SEEDED Buyer Six',
        buyerPhoneE164: '+919810000006',
        status: 'BOOKED' as const,
        submittedAt: daysAgo(15),
        slaDueAt: daysAgo(13),
        builderRespondedAt: daysAgo(14),
        builderRejectionReason: null as string | null,
        protectionExpiresAt: new Date(now.getTime() + 50 * DAY_MS),
        closedAt: null as Date | null,
        history: [
          { fromStatus: null as string | null, toStatus: 'SUBMITTED' as const, at: daysAgo(15), actor: SEEDED.partnerB.id, role: SEEDED.partnerB.role, reason: null as string | null },
          { fromStatus: 'SUBMITTED' as const, toStatus: 'ACCEPTED' as const, at: daysAgo(14), actor: SEEDED.builderGujUser.id, role: SEEDED.builderGujUser.role, reason: 'SEEDED demo acceptance' },
          { fromStatus: 'ACCEPTED' as const, toStatus: 'BOOKED' as const, at: daysAgo(11), actor: SEEDED.builderGujUser.id, role: SEEDED.builderGujUser.role, reason: 'SEEDED demo booking' },
        ],
      },
      {
        key: 'disputed',
        id: SEED_IDS.leads.disputed,
        leadCode: 'SEED-L-0007',
        projectId: SEED_IDS.projects.noidaCommercial,
        builderId: SEED_IDS.builders.ncr,
        partnerUserId: SEEDED.partnerA.id,
        partnerRole: SEEDED.partnerA.role,
        commissionRoute: 'PLATFORM' as const,
        mandateKey: 'p2Platform' as const,
        buyerFullName: 'SEEDED Buyer Seven (Disputed)',
        buyerPhoneE164: '+919810000007',
        status: 'DISPUTED' as const,
        submittedAt: daysAgo(12),
        slaDueAt: daysAgo(10),
        builderRespondedAt: daysAgo(11),
        builderRejectionReason: null as string | null,
        protectionExpiresAt: new Date(now.getTime() + 55 * DAY_MS),
        closedAt: null as Date | null,
        history: [
          { fromStatus: null as string | null, toStatus: 'SUBMITTED' as const, at: daysAgo(12), actor: SEEDED.partnerA.id, role: SEEDED.partnerA.role, reason: null as string | null },
          { fromStatus: 'SUBMITTED' as const, toStatus: 'ACCEPTED' as const, at: daysAgo(11), actor: SEEDED.builderNcrUser.id, role: SEEDED.builderNcrUser.role, reason: 'SEEDED demo acceptance' },
          { fromStatus: 'ACCEPTED' as const, toStatus: 'DISPUTED' as const, at: daysAgo(6), actor: SEEDED.partnerA.id, role: SEEDED.partnerA.role, reason: 'SEEDED demo duplicate ownership dispute' },
        ],
      },
      {
        key: 'competingRejected',
        id: SEED_IDS.leads.competingRejected,
        leadCode: 'SEED-L-0008',
        projectId: SEED_IDS.projects.noidaCommercial,
        builderId: SEED_IDS.builders.ncr,
        partnerUserId: SEEDED.partnerB.id,
        partnerRole: SEEDED.partnerB.role,
        commissionRoute: 'PLATFORM' as const,
        mandateKey: 'p2Platform' as const,
        buyerFullName: 'SEEDED Buyer Seven (Competing)',
        buyerPhoneE164: '+919810000007',
        status: 'REJECTED' as const,
        submittedAt: daysAgo(9),
        slaDueAt: daysAgo(7),
        builderRespondedAt: daysAgo(8),
        builderRejectionReason: 'SEEDED demo rejection: duplicate buyer already accepted for another partner.',
        protectionExpiresAt: null as Date | null,
        closedAt: daysAgo(8),
        history: [
          { fromStatus: null as string | null, toStatus: 'SUBMITTED' as const, at: daysAgo(9), actor: SEEDED.partnerB.id, role: SEEDED.partnerB.role, reason: null as string | null },
          { fromStatus: 'SUBMITTED' as const, toStatus: 'REJECTED' as const, at: daysAgo(8), actor: SEEDED.builderNcrUser.id, role: SEEDED.builderNcrUser.role, reason: 'SEEDED demo rejection: duplicate buyer already accepted for another partner.' },
        ],
      },
    ];

    for (const spec of leadSpecs) {
      const challengeId = SEED_IDS.otpChallenges[spec.key as keyof typeof SEED_IDS.otpChallenges];
      const consentId = SEED_IDS.buyerConsents[spec.key as keyof typeof SEED_IDS.buyerConsents];
      const termsId =
        SEED_IDS.leadCommercialTerms[spec.key as keyof typeof SEED_IDS.leadCommercialTerms];
      const mandate = mandateByKey.get(spec.mandateKey);
      if (!mandate) throw new Error(`Missing mandate ${spec.mandateKey}`);
      const buyerPhoneHash = hashBuyerPhone(spec.buyerPhoneE164, pepper);

      if (!(await hasRow(db, otpChallenges, otpChallenges.id, challengeId))) {
        await db.insert(otpChallenges).values({
          id: challengeId,
          purpose: 'BUYER_CONSENT',
          phoneE164: spec.buyerPhoneE164,
          codeHash: hashOtpCode({
            pepper,
            purpose: 'BUYER_CONSENT',
            phoneE164: spec.buyerPhoneE164,
            code: '135790',
          }),
          contextRefType: 'lead',
          contextRefId: spec.id,
          attemptsCount: 0,
          maxAttempts: 5,
          expiresAt: new Date(spec.submittedAt.getTime() + 10 * 60 * 1000),
          verifiedAt: spec.submittedAt,
          createdAt: spec.submittedAt,
        });
      }

      if (!(await hasRow(db, leads, leads.id, spec.id))) {
        await db.insert(leads).values({
          id: spec.id,
          leadCode: spec.leadCode,
          projectId: spec.projectId,
          builderId: spec.builderId,
          partnerUserId: spec.partnerUserId,
          commissionRoute: spec.commissionRoute,
          buyerFullName: spec.buyerFullName,
          buyerPhoneE164: spec.buyerPhoneE164,
          buyerPhoneHash,
          buyerNotes: 'SEEDED demo lead',
          status: spec.status,
          submittedAt: spec.submittedAt,
          slaDueAt: spec.slaDueAt,
          builderRespondedAt: spec.builderRespondedAt,
          builderRejectionReason: spec.builderRejectionReason,
          protectionExpiresAt: spec.protectionExpiresAt,
          closedAt: spec.closedAt,
          createdAt: spec.submittedAt,
          updatedAt: spec.builderRespondedAt ?? spec.submittedAt,
        });
      }

      if (!(await hasRow(db, buyerConsents, buyerConsents.id, consentId))) {
        await db.insert(buyerConsents).values({
          id: consentId,
          leadId: spec.id,
          otpChallengeId: challengeId,
          buyerPhoneHash,
          consentVersion: 'dpdp-v1.0',
          purposeTextSnapshot: 'SEEDED demo consent for sharing buyer details with the builder.',
          noticeLanguage: 'en',
          verifiedVia: 'OTP_SMS',
          consentedAt: spec.submittedAt,
          ipAddress: '127.0.0.1',
        });
      }

      if (!(await hasRow(db, leadCommercialTerms, leadCommercialTerms.id, termsId))) {
        await db.insert(leadCommercialTerms).values({
          id: termsId,
          leadId: spec.id,
          mandateId: mandate.id,
          mandateVersionNumber: mandate.versionNumber,
          commissionRoute: mandate.route,
          builderCommissionBps: mandate.builderCommissionBps,
          basePlatformRetentionBps: mandate.basePlatformRetentionBps,
          tierDiscountsAllowed: mandate.tierDiscountsAllowed,
          qualifyingEventSnapshot: mandate.qualifyingEvent,
          paymentTimelineDays: mandate.paymentTimelineDays,
          deductionsNoteSnapshot: mandate.deductionsNote,
          leadProtectionDays: mandate.leadProtectionDays,
          builderSlaHours: mandate.builderSlaHours,
          snapshottedAt: spec.submittedAt,
        });
      }

      const [historyCount] = await db
        .select({ value: sql<number>`count(*)::int` })
        .from(leadStatusHistory)
        .where(eq(leadStatusHistory.leadId, spec.id));
      if (Number(historyCount?.value ?? 0) === 0) {
        await db.insert(leadStatusHistory).values(
          spec.history.map((entry) => ({
            leadId: spec.id,
            fromStatus: entry.fromStatus as 'SUBMITTED' | null,
            toStatus: entry.toStatus,
            actorUserId: entry.actor,
            actorRole: entry.role,
            reason: entry.reason,
            metadata: { seeded: true },
            createdAt: entry.at,
          })) as Array<typeof leadStatusHistory.$inferInsert>,
        );
      }
    }

    // -------------------------------------------------------------------------
    // Bookings: Partner B has exactly 3 verified bookings in trailing 90 days
    // Each locked at STANDARD (prior rolling count 0, 1, 2); cache is GOLD.
    // -------------------------------------------------------------------------
    const leadByKey = new Map(leadSpecs.map((spec) => [spec.key, spec]));
    const bookingSpecs = [
      {
        key: 'showcase' as const,
        id: SEED_IDS.bookings.showcase,
        bookingCode: 'SEED-B-0001',
        leadKey: 'bookedShowcase' as const,
        saleValuePaise: 1_000_000_000n, // Rs 1 Cr
        verifiedAt: daysAgo(70),
        priorCount: 0,
      },
      {
        key: 'second' as const,
        id: SEED_IDS.bookings.second,
        bookingCode: 'SEED-B-0002',
        leadKey: 'bookedSecond' as const,
        saleValuePaise: 500_000_000n, // Rs 50 L
        verifiedAt: daysAgo(40),
        priorCount: 1,
      },
      {
        key: 'third' as const,
        id: SEED_IDS.bookings.third,
        bookingCode: 'SEED-B-0003',
        leadKey: 'bookedThird' as const,
        saleValuePaise: 750_000_000n, // Rs 75 L
        verifiedAt: daysAgo(10),
        priorCount: 2,
      },
    ];
    for (const spec of bookingSpecs) {
      if (await hasRow(db, bookings, bookings.id, spec.id)) continue;
      const leadSpec = leadByKey.get(spec.leadKey);
      if (!leadSpec) throw new Error(`Missing lead for booking ${spec.bookingCode}`);
      const gross = mulBps(spec.saleValuePaise, 350);
      const platformShare = mulBps(gross, 1000);
      const partnerShare = gross - platformShare;
      await db.insert(bookings).values({
        id: spec.id,
        bookingCode: spec.bookingCode,
        leadId: leadSpec.id,
        projectId: leadSpec.projectId,
        builderId: leadSpec.builderId,
        partnerUserId: leadSpec.partnerUserId,
        unitIdentifier: `SEEDED-UNIT-${spec.bookingCode.slice(-1)}`,
        saleValuePaise: spec.saleValuePaise,
        bookingAmountPaise: spec.saleValuePaise / 10n,
        bookingDate: dateOnly(spec.verifiedAt),
        evidenceStorageKey: `seed/bookings/${spec.bookingCode.toLowerCase()}-evidence.pdf`,
        status: 'VERIFIED',
        verifiedByUserId: SEEDED.superAdmin.id,
        verifiedAt: spec.verifiedAt,
        lockedCommissionRoute: 'PLATFORM',
        lockedBuilderCommissionBps: 350,
        lockedPartnerTier: 'STANDARD',
        lockedRollingBookingsCount: spec.priorCount,
        lockedPlatformRetentionBps: 1000,
        lockedGrossCommissionPaise: gross,
        lockedPlatformSharePaise: platformShare,
        lockedPartnerGrossSharePaise: partnerShare,
        tierLockedAt: spec.verifiedAt,
        createdAt: daysAgo(72),
        updatedAt: spec.verifiedAt,
      });
    }

    // -------------------------------------------------------------------------
    // Showcase ledger: Rs 1 Cr, 350 bps Platform, Standard 1000 bps retention
    // gross 35,000,000 paise; platform 3,500,000; partner 31,500,000;
    // TDS 1,575,000; paid 29,925,000; net open balance 0.
    // -------------------------------------------------------------------------
    const showcaseLead = leadByKey.get('bookedShowcase')!;
    const ledgerSpecs = [
      {
        id: SEED_IDS.ledger.estimated,
        entryType: 'ESTIMATED' as const,
        bucket: 'PARTNER_RECEIVABLE' as const,
        amountPaise: 31_500_000n,
        reason: 'SEEDED provisional partner share: 90% of gross at STANDARD tier for a Rs 1 Cr booking.',
        idempotencyKey: 'seed:booking-1:estimated',
        reversesEntryId: null as string | null,
        invoiceReference: null as string | null,
        paymentUtrReference: null as string | null,
        evidence: null as string | null,
        createdAt: daysAgo(70),
      },
      {
        id: SEED_IDS.ledger.reversal,
        entryType: 'REVERSAL' as const,
        bucket: 'PARTNER_RECEIVABLE' as const,
        amountPaise: -31_500_000n,
        reason: 'SEEDED reversal of ESTIMATED row on posting APPROVED partner receivable.',
        idempotencyKey: 'seed:booking-1:estimated-reversal',
        reversesEntryId: SEED_IDS.ledger.estimated,
        invoiceReference: null as string | null,
        paymentUtrReference: null as string | null,
        evidence: null as string | null,
        createdAt: daysAgo(69),
      },
      {
        id: SEED_IDS.ledger.approvedPartner,
        entryType: 'APPROVED' as const,
        bucket: 'PARTNER_RECEIVABLE' as const,
        amountPaise: 31_500_000n,
        reason: 'SEEDED approved partner receivable: 90% of gross at STANDARD tier.',
        idempotencyKey: 'seed:booking-1:approved-partner',
        reversesEntryId: null as string | null,
        invoiceReference: null as string | null,
        paymentUtrReference: null as string | null,
        evidence: null as string | null,
        createdAt: daysAgo(69),
      },
      {
        id: SEED_IDS.ledger.approvedPlatform,
        entryType: 'APPROVED' as const,
        bucket: 'PLATFORM_FEE' as const,
        amountPaise: 3_500_000n,
        reason: 'SEEDED platform fee: 10% platform retention on gross at STANDARD tier.',
        idempotencyKey: 'seed:booking-1:approved-platform-fee',
        reversesEntryId: null as string | null,
        invoiceReference: 'SEED-INV-PLAT-0001',
        paymentUtrReference: null as string | null,
        evidence: null as string | null,
        createdAt: daysAgo(69),
      },
      {
        id: SEED_IDS.ledger.tds,
        entryType: 'TDS_DEDUCTION' as const,
        bucket: 'TAX_DEDUCTION' as const,
        amountPaise: -1_575_000n,
        reason: 'SEEDED TDS deduction at 5% of partner gross share.',
        idempotencyKey: 'seed:booking-1:tds',
        reversesEntryId: null as string | null,
        invoiceReference: null as string | null,
        paymentUtrReference: null as string | null,
        evidence: null as string | null,
        createdAt: daysAgo(5),
      },
      {
        id: SEED_IDS.ledger.paid,
        entryType: 'PAID_TO_PARTNER' as const,
        bucket: 'SETTLEMENT_OUTFLOW' as const,
        amountPaise: -29_925_000n,
        reason: 'SEEDED manual bank payout of net partner amount after TDS.',
        idempotencyKey: 'seed:booking-1:paid',
        reversesEntryId: null as string | null,
        invoiceReference: 'SEED-INV-0001',
        paymentUtrReference: 'SEEDUTR0000001',
        evidence: 'seed/payouts/seed-b-0001-transfer-proof.pdf',
        createdAt: daysAgo(4),
      },
    ];
    for (const entry of ledgerSpecs) {
      if (
        await hasRow(
          db,
          commissionLedgerEntries,
          commissionLedgerEntries.idempotencyKey,
          entry.idempotencyKey,
        )
      ) {
        continue;
      }
      await db.insert(commissionLedgerEntries).values({
        id: entry.id,
        bookingId: SEED_IDS.bookings.showcase,
        leadId: showcaseLead.id,
        partnerUserId: showcaseLead.partnerUserId,
        commissionRoute: 'PLATFORM',
        entryType: entry.entryType,
        bucket: entry.bucket,
        amountPaise: entry.amountPaise,
        reversesEntryId: entry.reversesEntryId,
        reason: entry.reason,
        invoiceReference: entry.invoiceReference,
        paymentUtrReference: entry.paymentUtrReference,
        paymentEvidenceStorageKey: entry.evidence,
        idempotencyKey: entry.idempotencyKey,
        createdByUserId: SEEDED.superAdmin.id,
        createdAt: entry.createdAt,
      });
    }

    // -------------------------------------------------------------------------
    // Open duplicate-ownership dispute with competing rejected lead
    // -------------------------------------------------------------------------
    if (await hasRow(db, leadDisputes, leadDisputes.id, SEED_IDS.dispute)) {
      // already seeded
    } else {
      await db.insert(leadDisputes).values({
        id: SEED_IDS.dispute,
        disputeCode: 'SEED-D-0001',
        leadId: SEED_IDS.leads.disputed,
        raisedByUserId: SEEDED.partnerA.id,
        competingLeadId: SEED_IDS.leads.competingRejected,
        category: 'DUPLICATE_OWNERSHIP',
        description:
          'SEEDED demo duplicate-ownership dispute: Partner A contests a competing lead for the same buyer.',
        evidenceStorageKeys: ['seed/disputes/seed-d-0001-evidence.pdf'],
        status: 'OPEN',
        assignedAdminId: SEEDED.opsAdmin.id,
        createdAt: daysAgo(6),
        updatedAt: daysAgo(6),
      });
    }

    // One deterministic seed-completion audit row (append-only; checked before insert)
    const [existingSeedAudit] = await db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'SEED_COMPLETED'), eq(auditLogs.entityId, 'seed-v1')))
      .limit(1);
    if (!existingSeedAudit) {
      await db.insert(auditLogs).values({
        actorUserId: SEEDED.superAdmin.id,
        actorRole: SEEDED.superAdmin.role,
        action: 'SEED_COMPLETED',
        entityType: 'seed',
        entityId: 'seed-v1',
        afterJson: { seeded: true },
        requestId: 'req_seed_cli',
        ipAddress: '127.0.0.1',
      });
    }

    const summary: SeedSummary = {
      users: await countRows(db, users),
      partnerProfiles: await countRows(db, partnerProfiles),
      builders: await countRows(db, builders),
      builderMembers: await countRows(db, builderMembers),
      projects: await countRows(db, projects),
      commissionMandates: await countRows(db, commissionMandates),
      otpChallenges: await countRows(db, otpChallenges),
      leads: await countRows(db, leads),
      buyerConsents: await countRows(db, buyerConsents),
      leadCommercialTerms: await countRows(db, leadCommercialTerms),
      leadStatusHistory: await countRows(db, leadStatusHistory),
      bookings: await countRows(db, bookings),
      commissionLedgerEntries: await countRows(db, commissionLedgerEntries),
      leadDisputes: await countRows(db, leadDisputes),
      auditLogs: await countRows(db, auditLogs),
    };

    if (options.print !== false) {
      console.log(`${BRAND.name} SEEDED demo data (non-production only)`);
      console.log(`Password for all SEEDED accounts: ${SEED_PASSWORD}`);
      console.log(
        `SUPER_ADMIN: ${SEEDED.superAdmin.email} / ${SEEDED.superAdmin.phone} | TOTP secret: ${SEEDED.superAdmin.totpSecret}`,
      );
      console.log(
        `OPS_ADMIN:   ${SEEDED.opsAdmin.email} / ${SEEDED.opsAdmin.phone} | TOTP secret: ${SEEDED.opsAdmin.totpSecret}`,
      );
      console.log(
        `Builder NCR: ${SEEDED.builderNcrUser.email} | Builder Gujarat: ${SEEDED.builderGujUser.email}`,
      );
      console.log(
        `Partner A (STANDARD, 0 verified): ${SEEDED.partnerA.email} / ${SEEDED.partnerA.phone}`,
      );
      console.log(
        `Partner B (GOLD cache, 3 verified): ${SEEDED.partnerB.email} / ${SEEDED.partnerB.phone}`,
      );
      console.log(
        `Partner C (PENDING_REVIEW KYC): ${SEEDED.partnerC.email} / ${SEEDED.partnerC.phone}`,
      );
      console.log(`SEED_SUMMARY ${JSON.stringify(summary)}`);
    }
    return summary;
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  seedDatabase()
    .then(() => {
      // allow event loop to exit naturally
    })
    .catch((error) => {
      console.error('Seed failed:', error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}
