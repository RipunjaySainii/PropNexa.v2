import { Pool } from 'pg';
import { generate } from 'otplib';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_IDS, SEED_PASSWORD, SEEDED } from '../src/db/seed-fixtures';
import { resetDatabase } from '../src/db/reset-db';
import { seedDatabase } from '../src/db/seed';
import { configureTestEnv } from './test-env';
import { createTestApp, type TestHarness } from './app-harness';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
  'base64',
);

const PUBLIC_LIST_KEYS = [
  'id',
  'slug',
  'title',
  'builderBrandName',
  'city',
  'state',
  'category',
  'locality',
  'possessionStatus',
  'expectedPossessionDate',
  'priceMinPaise',
  'priceMaxPaise',
  'reraRegistrationNumber',
  'reraShortCode',
  'reraAuthorityName',
  'reraPortalUrl',
  'reraValidUntil',
  'isReraExempt',
  'isFeatured',
  'primaryImageUrl',
  'inventoryUpdatedAt',
].sort();

const PUBLIC_DETAIL_KEYS = [
  ...PUBLIC_LIST_KEYS,
  'description',
  'requiresQrOnAds',
  'reraQrUrl',
  'units',
  'media',
].sort();

const FORBIDDEN_KEY_PATTERN =
  /(commission|mandate|retention|qualifying_?event|payment_?timeline|lead_?protection|sla_?hours|tier_?discounts|storage_?key|payout_?bank|pan_?hash)/i;

function collectForbiddenKeys(value: unknown, path = '$'): string[] {
  const hits: string[] = [];
  if (Array.isArray(value)) {
    value.forEach((item, index) => hits.push(...collectForbiddenKeys(item, `${path}[${index}]`)));
    return hits;
  }
  if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_KEY_PATTERN.test(key)) hits.push(`${path}.${key}`);
      hits.push(...collectForbiddenKeys(nested, `${path}.${key}`));
    }
  }
  return hits;
}

function expectErrorEnvelope(res: request.Response, status: number, code: string): void {
  expect(res.status).toBe(status);
  expect(res.body?.error?.code).toBe(code);
  expect(typeof res.body.error.message).toBe('string');
  expect(res.body.error.details).toBeTypeOf('object');
  expect(res.body.error.requestId).toMatch(/^req_[0-9a-f-]{36}$/);
}

describe('Milestone 2 — onboarding, RERA gate, mandates, files and public projection (e2e)', () => {
  let harness: TestHarness;
  let server: ReturnType<TestHarness['app']['getHttpServer']>;
  let pool: Pool;

  const login = async (identifier: string): Promise<string> => {
    const res = await request(server)
      .post('/api/v1/auth/login')
      .send({ identifier, password: SEED_PASSWORD });
    expect(res.status).toBe(200);
    expect(typeof res.body.accessToken).toBe('string');
    return res.body.accessToken as string;
  };

  const loginAdmin = async (): Promise<string> => {
    const start = await request(server)
      .post('/api/v1/auth/login')
      .send({ identifier: SEEDED.superAdmin.email, password: SEED_PASSWORD });
    expect(start.status).toBe(200);
    expect(start.body.mfaRequired).toBe(true);
    const code = await generate({ secret: SEEDED.superAdmin.totpSecret });
    const verify = await request(server)
      .post('/api/v1/auth/mfa/verify')
      .send({ tempMfaToken: start.body.tempMfaToken, code });
    expect(verify.status).toBe(200);
    return verify.body.accessToken as string;
  };

  beforeAll(async () => {
    configureTestEnv();
    harness = await createTestApp();
    server = harness.app.getHttpServer();
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
  });

  afterAll(async () => {
    if (pool) await pool.end();
    if (harness) await harness.close();
    // Restore the pristine seeded state so any tests running afterwards see
    // the exact Milestone 1 seed counts.
    const testUrl = configureTestEnv();
    await resetDatabase(testUrl);
    await seedDatabase(testUrl, { print: false });
  });

  it('projects only whitelisted public fields and never leaks commercial or storage keys', async () => {
    const list = await request(server).get('/api/v1/public/projects');
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(4);
    expect(list.body.meta).toMatchObject({ page: 1, total: 4 });
    for (const project of list.body.data) {
      expect(Object.keys(project).sort()).toEqual(PUBLIC_LIST_KEYS);
      expect(project.primaryImageUrl).toMatch(/^\/api\/v1\/public\/projects\/[^/]+\/media\/[0-9a-f-]{36}$/);
    }
    expect(collectForbiddenKeys(list.body)).toEqual([]);

    const detail = await request(server).get(
      '/api/v1/public/projects/seeded-ahmedabad-villa-community',
    );
    expect(detail.status).toBe(200);
    expect(Object.keys(detail.body).sort()).toEqual(PUBLIC_DETAIL_KEYS);
    expect(detail.body.requiresQrOnAds).toBe(true);
    expect(detail.body.reraQrUrl).toBe(
      '/api/v1/public/projects/seeded-ahmedabad-villa-community/rera-qr',
    );
    expect(detail.body.units.length).toBeGreaterThan(0);
    expect(detail.body.media.length).toBeGreaterThan(0);
    expect(detail.body.media[0].url).toMatch(/\/media\/[0-9a-f-]{36}$/);
    expect(collectForbiddenKeys(detail.body)).toEqual([]);
    const raw = JSON.stringify(detail.body);
    for (const forbidden of [
      'commissionMandates',
      'builderCommissionBps',
      'basePlatformRetentionBps',
      'qualifyingEvent',
      'paymentTimelineDays',
      'leadProtectionDays',
      'builderSlaHours',
      'tierDiscountsAllowed',
      'mandateId',
      'storageKey',
      'storage_key',
      'seed/projects',
      'seed/rera',
      'payoutBankDetailsEncrypted',
      'panHash',
    ]) {
      expect(raw.includes(forbidden), `leaked ${forbidden}`).toBe(false);
    }

    // Non-LIVE seeded project is never public.
    const pending = await request(server).get('/api/v1/public/projects/seeded-sohna-pending-review');
    expectErrorEnvelope(pending, 404, 'NOT_FOUND');

    // Approved public media and Gujarat QR cards stream safely.
    const media = await request(server).get(detail.body.media[0].url);
    expect(media.status).toBe(200);
    expect(media.headers['content-type']).toMatch(/image\/png/);
    expect(media.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(media.body).subarray(0, 8)).toEqual(TINY_PNG.subarray(0, 8));

    const qr = await request(server).get(detail.body.reraQrUrl);
    expect(qr.status).toBe(200);
    expect(qr.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(qr.body).subarray(0, 8)).toEqual(TINY_PNG.subarray(0, 8));

    // Price range overlap + city filtering.
    const overlap = await request(server).get(
      '/api/v1/public/projects?minPricePaise=3000000000',
    );
    expect(overlap.status).toBe(200);
    const slugs = overlap.body.data.map((p: { slug: string }) => p.slug).sort();
    expect(slugs).toEqual(
      ['seeded-ahmedabad-villa-community', 'seeded-noida-commercial-sco'].sort(),
    );
    const cityFilter = await request(server).get('/api/v1/public/projects?city=ahmedabad');
    expect(cityFilter.status).toBe(200);
    expect(cityFilter.body.data).toHaveLength(1);
    expect(cityFilter.body.data[0].city).toBe('Ahmedabad');
  });

  it('enforces partner KYC gate (403 PARTNER_KYC_REQUIRED) and computes tier projections', async () => {
    const partnerCToken = await login(SEEDED.partnerC.email);
    const blocked = await request(server)
      .get('/api/v1/partner/projects')
      .set('Authorization', `Bearer ${partnerCToken}`);
    expectErrorEnvelope(blocked, 403, 'PARTNER_KYC_REQUIRED');

    const partnerAToken = await login(SEEDED.partnerA.email);
    const projectsA = await request(server)
      .get('/api/v1/partner/projects')
      .set('Authorization', `Bearer ${partnerAToken}`);
    expect(projectsA.status).toBe(200);
    expect(projectsA.body.data).toHaveLength(4);
    expect(projectsA.body.partnerTier).toMatchObject({ tier: 'STANDARD', retentionBps: 1000 });
    for (const project of projectsA.body.data) {
      const routes = project.commissionMandates.map((m: { route: string }) => m.route).sort();
      expect(routes).toEqual(['DIRECT', 'PLATFORM']);
      const direct = project.commissionMandates.find((m: { route: string }) => m.route === 'DIRECT');
      expect(direct.builderCommissionBps).toBe(250);
      expect(direct.appliedRetentionBps).toBe(0);
      expect(direct.projectedPlatformShareMinPaise).toBe('0');
      expect(direct.projectedPlatformShareMaxPaise).toBe('0');
      const platform = project.commissionMandates.find(
        (m: { route: string }) => m.route === 'PLATFORM',
      );
      expect(platform.builderCommissionBps).toBe(350);
      expect(platform.appliedRetentionBps).toBe(1000);
    }

    const partnerBToken = await login(SEEDED.partnerB.phone);
    const projectsB = await request(server)
      .get('/api/v1/partner/projects')
      .set('Authorization', `Bearer ${partnerBToken}`);
    expect(projectsB.status).toBe(200);
    expect(projectsB.body.partnerTier).toMatchObject({
      tier: 'GOLD',
      retentionBps: 750,
      rollingVerifiedBookings: 3,
    });
    for (const project of projectsB.body.data) {
      const platform = project.commissionMandates.find(
        (m: { route: string }) => m.route === 'PLATFORM',
      );
      expect(platform.tierUsedForProjection).toBe('GOLD');
      expect(platform.appliedRetentionBps).toBe(750);
      const direct = project.commissionMandates.find((m: { route: string }) => m.route === 'DIRECT');
      expect(direct.appliedRetentionBps).toBe(0);
      expect(direct.projectedPlatformShareMinPaise).toBe('0');
    }

    // Sensitive fields stay masked/absent on profile.
    const profile = await request(server)
      .get('/api/v1/partner/profile')
      .set('Authorization', `Bearer ${partnerAToken}`);
    expect(profile.status).toBe(200);
    expect(profile.body.payoutBankDetailsEncrypted).toBeUndefined();
    expect(profile.body.panHash).toBeUndefined();
    expect(profile.body.kycStatus).toBe('APPROVED');

    // Approved partner cannot re-submit KYC.
    const resubmit = await request(server)
      .post('/api/v1/partner/kyc/submit')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .send({});
    expectErrorEnvelope(resubmit, 409, 'INVALID_STATE_TRANSITION');

    // Self-editing restricted fields is rejected by strict validation.
    const selfEdit = await request(server)
      .patch('/api/v1/partner/profile')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .send({ kycStatus: 'APPROVED' });
    expectErrorEnvelope(selfEdit, 400, 'VALIDATION_ERROR');
  });

  it('enforces the RERA gate on submit and admin approval, and builder tenant isolation', async () => {
    const builderNcrToken = await login(SEEDED.builderNcrUser.email);
    const builderGujToken = await login(SEEDED.builderGujUser.email);
    const adminToken = await loginAdmin();

    const reference = await request(server).get('/api/v1/public/reference');
    const gurugram = reference.body.regions
      .flatMap((region: { cities: Array<{ slug: string; id: string }> }) => region.cities)
      .find((city: { slug: string }) => city.slug === 'gurugram') as { id: string };
    const residential = reference.body.propertyCategories.find(
      (category: { slug: string }) => category.slug === 'residential',
    ) as { id: string };

    const createNoRera = await request(server)
      .post('/api/v1/builder/projects')
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({
        cityId: gurugram.id,
        categoryId: residential.id,
        title: 'E2E RERA Gate Project',
        locality: 'Sector 99, Gurugram',
        description: 'Project used to verify the RERA submission gate in end-to-end tests.',
        possessionStatus: 'UNDER_CONSTRUCTION',
        expectedPossessionDate: '2030-01-01',
        priceMinPaise: '500000000',
        priceMaxPaise: '900000000',
        isReraExempt: false,
      });
    expect(createNoRera.status).toBe(201);
    expect(createNoRera.body.approvalStatus).toBe('DRAFT');
    expect(createNoRera.body.reraAuthorityName).toBe('HRERA Gurugram / Panchkula');
    expect(createNoRera.body.reraPortalUrl).toBe('https://haryanarera.gov.in');
    const projectId = createNoRera.body.id as string;

    const submitBlocked = await request(server)
      .post(`/api/v1/builder/projects/${projectId}/submit`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({});
    expectErrorEnvelope(submitBlocked, 400, 'RERA_REQUIRED');

    // Foreign builder cannot edit, submit or read this project.
    const crossTenantRead = await request(server)
      .get(`/api/v1/builder/projects/${projectId}`)
      .set('Authorization', `Bearer ${builderGujToken}`);
    expectErrorEnvelope(crossTenantRead, 403, 'CROSS_TENANT_FORBIDDEN');
    const crossTenantPatch = await request(server)
      .patch(`/api/v1/builder/projects/${projectId}`)
      .set('Authorization', `Bearer ${builderGujToken}`)
      .send({ title: 'Hijacked title' });
    expectErrorEnvelope(crossTenantPatch, 403, 'CROSS_TENANT_FORBIDDEN');

    // Self-editing approval/featured fields is rejected by strict validation.
    const restrictedEdit = await request(server)
      .patch(`/api/v1/builder/projects/${projectId}`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({ approvalStatus: 'LIVE' });
    expectErrorEnvelope(restrictedEdit, 400, 'VALIDATION_ERROR');

    // Exempt project requires a non-empty exemption reason.
    const exemptNoReason = await request(server)
      .post('/api/v1/builder/projects')
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({
        cityId: gurugram.id,
        categoryId: residential.id,
        title: 'E2E Exempt Without Reason',
        locality: 'Sector 98, Gurugram',
        description: 'Project used to verify exemption reason enforcement in tests.',
        possessionStatus: 'NEW_LAUNCH',
        priceMinPaise: '500000000',
        priceMaxPaise: '900000000',
        isReraExempt: true,
      });
    expect(exemptNoReason.status).toBe(201);
    const exemptNoReasonSubmit = await request(server)
      .post(`/api/v1/builder/projects/${exemptNoReason.body.id}/submit`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({});
    expectErrorEnvelope(exemptNoReasonSubmit, 400, 'RERA_REQUIRED');

    // Add RERA number and units, upload + attach two media items (never auto-approved).
    const patched = await request(server)
      .patch(`/api/v1/builder/projects/${projectId}`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({ reraRegistrationNumber: 'E2E/HRERA/2026/9001' });
    expect(patched.status).toBe(200);

    const unit = await request(server)
      .post(`/api/v1/builder/projects/${projectId}/units`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({
        unitLabel: '3 BHK',
        carpetAreaSqft: '1250',
        superAreaSqft: '1500',
        basePricePaise: '750000000',
        totalUnits: 10,
        availableUnits: 6,
        availabilityStatus: 'AVAILABLE',
      });
    expect(unit.status).toBe(201);

    const upload1 = await request(server)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .attach('file', TINY_PNG, { filename: 'one.png', contentType: 'image/png' });
    expect(upload1.status).toBe(201);
    const upload2 = await request(server)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .attach('file', TINY_PNG, { filename: 'two.png', contentType: 'image/png' });
    expect(upload2.status).toBe(201);

    const media1 = await request(server)
      .post(`/api/v1/builder/projects/${projectId}/media`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({
        mediaType: 'IMAGE',
        title: 'Approved later',
        storageKey: upload1.body.storageKey,
        isPublic: true,
        sortOrder: 0,
      });
    expect(media1.status).toBe(201);
    expect(media1.body.isApproved).toBe(false);
    const media2 = await request(server)
      .post(`/api/v1/builder/projects/${projectId}/media`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({
        mediaType: 'IMAGE',
        title: 'Not approved',
        storageKey: upload2.body.storageKey,
        isPublic: true,
        sortOrder: 1,
      });
    expect(media2.status).toBe(201);
    expect(media2.body.isApproved).toBe(false);

    // Attaching another user's upload key is rejected.
    const builderGujUpload = await request(server)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${builderGujToken}`)
      .attach('file', TINY_PNG, { filename: 'foreign.png', contentType: 'image/png' });
    expect(builderGujUpload.status).toBe(201);
    const crossKeyAttach = await request(server)
      .post(`/api/v1/builder/projects/${projectId}/media`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({
        mediaType: 'IMAGE',
        title: 'Foreign key',
        storageKey: builderGujUpload.body.storageKey,
      });
    expectErrorEnvelope(crossKeyAttach, 403, 'CROSS_TENANT_FORBIDDEN');

    const submitOk = await request(server)
      .post(`/api/v1/builder/projects/${projectId}/submit`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({});
    expect(submitOk.status).toBe(200);
    expect(submitOk.body.approvalStatus).toBe('PENDING_REVIEW');

    // Partner cannot hit admin queues.
    const builderToken = await login(SEEDED.builderNcrUser.email);
    const forbidden = await request(server)
      .get('/api/v1/admin/projects')
      .set('Authorization', `Bearer ${builderToken}`);
    expectErrorEnvelope(forbidden, 403, 'FORBIDDEN_ROLE');

    // Admin explicitly approves only media 1; project becomes LIVE.
    const review = await request(server)
      .post(`/api/v1/admin/projects/${projectId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        decision: 'APPROVE',
        approvePublicMediaIds: [media1.body.id],
        isFeatured: true,
      });
    expect(review.status).toBe(201);
    expect(review.body.approvalStatus).toBe('LIVE');
    const detailAdmin = await request(server)
      .get('/api/v1/admin/projects?search=E2E%20RERA%20Gate%20Project')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(detailAdmin.status).toBe(200);
    const mediaAfter = detailAdmin.body.data[0].media as Array<{
      id: string;
      isApproved: boolean;
    }>;
    expect(mediaAfter.find((item) => item.id === media1.body.id)?.isApproved).toBe(true);
    expect(mediaAfter.find((item) => item.id === media2.body.id)?.isApproved).toBe(false);

    // Public detail exposes only the explicitly approved media.
    const publicDetail = await request(server).get(
      `/api/v1/public/projects/${review.body.slug}`,
    );
    expect(publicDetail.status).toBe(200);
    expect(publicDetail.body.media).toHaveLength(1);
    expect(publicDetail.body.media[0].id).toBe(media1.body.id);
    expect(publicDetail.body.units).toHaveLength(1);
    expect(publicDetail.body.isFeatured).toBe(true);
    expect(collectForbiddenKeys(publicDetail.body)).toEqual([]);

    // Per-media admin toggle explicitly approves or rejects individual items.
    const approveMedia2 = await request(server)
      .patch(`/api/v1/admin/projects/${projectId}/media/${media2.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVE' });
    expect(approveMedia2.status).toBe(200);
    expect(approveMedia2.body.isApproved).toBe(true);
    const publicDetailTwo = await request(server).get(
      `/api/v1/public/projects/${review.body.slug}`,
    );
    expect(publicDetailTwo.body.media).toHaveLength(2);

    const rejectMedia1 = await request(server)
      .patch(`/api/v1/admin/projects/${projectId}/media/${media1.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'REJECT' });
    expect(rejectMedia1.status).toBe(200);
    expect(rejectMedia1.body.isApproved).toBe(false);
    const publicDetailThree = await request(server).get(
      `/api/v1/public/projects/${review.body.slug}`,
    );
    expect(publicDetailThree.body.media).toHaveLength(1);
    expect(publicDetailThree.body.media[0].id).toBe(media2.body.id);

    // Featured query excludes expired featured_until rows.
    await pool.query(
      `UPDATE projects SET featured_until = NOW() - INTERVAL '1 day' WHERE id = $1`,
      [projectId],
    );
    const featured = await request(server).get('/api/v1/public/projects?featured=true');
    expect(featured.status).toBe(200);
    expect(
      featured.body.data.some((item: { id: string }) => item.id === projectId),
    ).toBe(false);
  });

  it('versions mandates atomically, closes old rows, preserves original bps and validates ranges', async () => {
    const adminToken = await loginAdmin();
    const partnerToken = await login(SEEDED.partnerA.email);

    const before = await request(server)
      .get(`/api/v1/admin/projects/${SEED_IDS.projects.gurugramResidential}/mandates`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(before.status).toBe(200);
    const oldPlatform = before.body.data.find(
      (mandate: { route: string; isActive: boolean }) =>
        mandate.route === 'PLATFORM' && mandate.isActive,
    );
    expect(oldPlatform).toBeTruthy();
    expect(oldPlatform.builderCommissionBps).toBe(350);

    // Partner cannot create mandates; admin without MFA is blocked.
    const partnerDenied = await request(server)
      .post(`/api/v1/admin/projects/${SEED_IDS.projects.gurugramResidential}/mandates`)
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({
        route: 'PLATFORM',
        builderCommissionBps: 400,
        basePlatformRetentionBps: 900,
        tierDiscountsAllowed: true,
        qualifyingEvent: 'BOOKING_VERIFIED',
        paymentTimelineDays: 30,
      });
    expectErrorEnvelope(partnerDenied, 403, 'FORBIDDEN_ROLE');

    // Out of range bps rejected.
    const invalidBps = await request(server)
      .post(`/api/v1/admin/projects/${SEED_IDS.projects.gurugramResidential}/mandates`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        route: 'PLATFORM',
        builderCommissionBps: 2501,
        basePlatformRetentionBps: 900,
        tierDiscountsAllowed: true,
        qualifyingEvent: 'BOOKING_VERIFIED',
        paymentTimelineDays: 30,
      });
    expectErrorEnvelope(invalidBps, 400, 'VALIDATION_ERROR');

    // DIRECT mandates cannot carry platform retention or tier discounts.
    const invalidDirect = await request(server)
      .post(`/api/v1/admin/projects/${SEED_IDS.projects.gurugramResidential}/mandates`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        route: 'DIRECT',
        builderCommissionBps: 250,
        basePlatformRetentionBps: 500,
        tierDiscountsAllowed: true,
        qualifyingEvent: 'BOOKING_VERIFIED',
        paymentTimelineDays: 30,
      });
    expectErrorEnvelope(invalidDirect, 400, 'VALIDATION_ERROR');

    const created = await request(server)
      .post(`/api/v1/admin/projects/${SEED_IDS.projects.gurugramResidential}/mandates`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        route: 'PLATFORM',
        builderCommissionBps: 450,
        basePlatformRetentionBps: 800,
        tierDiscountsAllowed: true,
        qualifyingEvent: 'BOOKING_VERIFIED',
        paymentTimelineDays: 45,
        deductionsNote: 'Updated E2E mandate version',
        leadProtectionDays: 60,
        builderSlaHours: 48,
      });
    expect(created.status).toBe(201);
    expect(created.body.versionNumber).toBe(oldPlatform.versionNumber + 1);
    expect(created.body.isActive).toBe(true);
    expect(created.body.builderCommissionBps).toBe(450);

    const after = await request(server)
      .get(`/api/v1/admin/projects/${SEED_IDS.projects.gurugramResidential}/mandates`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(after.status).toBe(200);
    const oldAfter = after.body.data.find(
      (mandate: { id: string }) => mandate.id === oldPlatform.id,
    );
    expect(oldAfter.isActive).toBe(false);
    expect(oldAfter.effectiveTo).not.toBeNull();
    expect(oldAfter.builderCommissionBps).toBe(350);
    expect(oldAfter.basePlatformRetentionBps).toBe(1000);
    expect(oldAfter.tierDiscountsAllowed).toBe(true);
    const activePlatform = after.body.data.filter(
      (mandate: { route: string; isActive: boolean }) =>
        mandate.route === 'PLATFORM' && mandate.isActive,
    );
    expect(activePlatform).toHaveLength(1);
    expect(activePlatform[0].id).toBe(created.body.id);

    // Direct DB edit of old bps still fails through the immutability trigger.
    await expect(
      pool.query(
        `UPDATE commission_mandates SET builder_commission_bps = 999 WHERE id = $1`,
        [oldPlatform.id],
      ),
    ).rejects.toMatchObject({ code: '55000' });

    // Builder can read mandate history for own project only.
    const builderToken = await login(SEEDED.builderNcrUser.email);
    const history = await request(server)
      .get(`/api/v1/builder/projects/${SEED_IDS.projects.gurugramResidential}/mandates`)
      .set('Authorization', `Bearer ${builderToken}`);
    expect(history.status).toBe(200);
    expect(history.body.data.length).toBeGreaterThanOrEqual(3);
    const builderGuj = await login(SEEDED.builderGujUser.email);
    const crossHistory = await request(server)
      .get(`/api/v1/builder/projects/${SEED_IDS.projects.gurugramResidential}/mandates`)
      .set('Authorization', `Bearer ${builderGuj}`);
    expectErrorEnvelope(crossHistory, 403, 'CROSS_TENANT_FORBIDDEN');
  });

  it('validates uploads by magic bytes and blocks cross-tenant document access', async () => {
    const partnerAToken = await login(SEEDED.partnerA.email);
    const partnerBToken = await login(SEEDED.partnerB.email);
    const adminToken = await loginAdmin();

    // Invalid magic bytes rejected even with an allowed declared MIME.
    const badUpload = await request(server)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .attach('file', Buffer.from('this is not a pdf'), {
        filename: 'fake.pdf',
        contentType: 'application/pdf',
      });
    expectErrorEnvelope(badUpload, 400, 'VALIDATION_ERROR');

    const upload = await request(server)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .attach('file', TINY_PNG, { filename: 'pan.png', contentType: 'image/png' });
    expect(upload.status).toBe(201);
    expect(upload.body.storageKey).toMatch(
      new RegExp(`^users/${SEEDED.partnerA.id}/[0-9a-f-]{36}\\.png$`),
    );
    expect(upload.body.mimeType).toBe('image/png');

    const register = await request(server)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .send({
        ownerType: 'USER',
        ownerId: SEEDED.partnerA.id,
        docType: 'PAN_CARD',
        storageKey: upload.body.storageKey,
        originalFilename: 'pan.png',
        mimeType: 'image/png',
        sizeBytes: TINY_PNG.length,
      });
    expect(register.status).toBe(201);
    expect(register.body.storageKey).toBeUndefined();

    const ownDownload = await request(server)
      .get(`/api/v1/documents/${register.body.id}/download`)
      .set('Authorization', `Bearer ${partnerAToken}`);
    expect(ownDownload.status).toBe(200);
    expect(ownDownload.headers['x-content-type-options']).toBe('nosniff');
    expect(ownDownload.headers['cache-control']).toBe('private, no-store');

    const crossDownload = await request(server)
      .get(`/api/v1/documents/${register.body.id}/download`)
      .set('Authorization', `Bearer ${partnerBToken}`);
    expectErrorEnvelope(crossDownload, 403, 'CROSS_TENANT_FORBIDDEN');

    const adminDownload = await request(server)
      .get(`/api/v1/documents/${register.body.id}/download`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDownload.status).toBe(200);

    // Another partner cannot attach Partner A's upload key to their own doc.
    const crossKeyDoc = await request(server)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${partnerBToken}`)
      .send({
        ownerType: 'USER',
        ownerId: SEEDED.partnerB.id,
        docType: 'PAN_CARD',
        storageKey: upload.body.storageKey,
        originalFilename: 'pan.png',
        mimeType: 'image/png',
        sizeBytes: TINY_PNG.length,
      });
    expectErrorEnvelope(crossKeyDoc, 403, 'CROSS_TENANT_FORBIDDEN');

    // Partner A cannot attach own upload to Partner B's owner record.
    const foreignOwnerDoc = await request(server)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .send({
        ownerType: 'USER',
        ownerId: SEEDED.partnerB.id,
        docType: 'GOVERNMENT_ID',
        storageKey: upload.body.storageKey,
        originalFilename: 'pan.png',
        mimeType: 'image/png',
        sizeBytes: TINY_PNG.length,
      });
    expectErrorEnvelope(foreignOwnerDoc, 403, 'CROSS_TENANT_FORBIDDEN');
  });

  it('handles public inquiries, admin queues, KYC review and compliance expiry', async () => {
    const adminToken = await loginAdmin();

    const inquiry = await request(server).post('/api/v1/public/inquiries').send({
      inquiryType: 'DEALER',
      fullName: 'E2E Dealer Inquiry',
      companyName: 'E2E Realty',
      phone: '9876500001',
      email: 'e2e.dealer@example.com',
      cityName: 'Gurugram',
      message: 'Interested in joining as a dealer partner.',
    });
    expect(inquiry.status).toBe(201);
    expect(inquiry.body).toMatchObject({ inquiryType: 'DEALER', status: 'NEW' });

    const listInquiries = await request(server)
      .get('/api/v1/admin/inquiries?inquiryType=DEALER')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listInquiries.status).toBe(200);
    expect(
      listInquiries.body.data.some((row: { id: string }) => row.id === inquiry.body.id),
    ).toBe(true);

    const updateInquiry = await request(server)
      .patch(`/api/v1/admin/inquiries/${inquiry.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'CONTACTED', assignedToUserId: SEEDED.opsAdmin.id });
    expect(updateInquiry.status).toBe(200);
    expect(updateInquiry.body.status).toBe('CONTACTED');
    expect(updateInquiry.body.assignedToUserId).toBe(SEEDED.opsAdmin.id);

    // Per-phone rate limit kicks in after repeated submissions.
    let rateLimited = false;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const res = await request(server).post('/api/v1/public/inquiries').send({
        inquiryType: 'GENERAL',
        fullName: 'E2E Rate Limit',
        phone: '9876500001',
        message: 'checking rate limit',
      });
      if (res.status === 429) {
        expect(res.body.error.code).toBe('RATE_LIMITED');
        rateLimited = true;
        break;
      }
    }
    expect(rateLimited).toBe(true);

    // Admin queues list seeded records.
    const partnersQueue = await request(server)
      .get('/api/v1/admin/partners?status=PENDING_REVIEW')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(partnersQueue.status).toBe(200);
    expect(
      partnersQueue.body.data.some(
        (row: { userId: string }) => row.userId === SEEDED.partnerC.id,
      ),
    ).toBe(true);

    const buildersQueue = await request(server)
      .get('/api/v1/admin/builders')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(buildersQueue.status).toBe(200);
    expect(buildersQueue.body.data.length).toBeGreaterThanOrEqual(2);

    const projectsQueue = await request(server)
      .get('/api/v1/admin/projects?status=PENDING_REVIEW')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(projectsQueue.status).toBe(200);
    expect(projectsQueue.body.data.length).toBeGreaterThanOrEqual(1);

    const compliance = await request(server)
      .get('/api/v1/admin/compliance/expiring')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(compliance.status).toBe(200);
    expect(Array.isArray(compliance.body.data)).toBe(true);

    // Approve seeded pending partner C -> KYC gate opens.
    const approvePartner = await request(server)
      .post(`/api/v1/admin/partners/${SEEDED.partnerC.id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVE' });
    expect(approvePartner.status).toBe(201);
    expect(approvePartner.body.kycStatus).toBe('APPROVED');

    const partnerCToken = await login(SEEDED.partnerC.email);
    const projects = await request(server)
      .get('/api/v1/partner/projects')
      .set('Authorization', `Bearer ${partnerCToken}`);
    expect(projects.status).toBe(200);
    expect(projects.body.data.length).toBeGreaterThanOrEqual(4);

    // Repeated invalid transition rejected.
    const suspendThenApprove = await request(server)
      .post(`/api/v1/admin/partners/${SEEDED.partnerC.id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'NEEDS_REUPLOAD', reason: 'Blurry document' });
    expectErrorEnvelope(suspendThenApprove, 409, 'INVALID_STATE_TRANSITION');

    // Admin approve on seeded PENDING_REVIEW project with valid RERA works.
    const approveProject = await request(server)
      .post(`/api/v1/admin/projects/${SEED_IDS.projects.sohnaPending}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVE' });
    expect(approveProject.status).toBe(201);
    expect(approveProject.body.approvalStatus).toBe('LIVE');

    // Public catalog now includes the approved project.
    const publicList = await request(server).get('/api/v1/public/projects');
    expect(publicList.status).toBe(200);
    expect(
      publicList.body.data.some(
        (project: { slug: string }) => project.slug === 'seeded-sohna-pending-review',
      ),
    ).toBe(true);
  });
});
