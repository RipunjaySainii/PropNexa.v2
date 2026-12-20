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

async function expectPgImmutableFailure(
  pool: Pool,
  sql: string,
  values: unknown[] = [],
): Promise<void> {
  let caught: unknown = null;
  try {
    await pool.query(sql, values);
  } catch (error) {
    caught = error;
  }
  expect(caught).not.toBeNull();
  expect((caught as { code?: string }).code).toBe('55000');
}

describe('Milestone 5 - invariants and tenant isolation (e2e)', () => {
  let harness: TestHarness;
  let server: ReturnType<TestHarness['app']['getHttpServer']>;
  let pool: Pool;

  let adminToken: string;
  let partnerAToken: string;
  let partnerBToken: string;
  let builderNcrToken: string;
  let builderGujToken: string;

  const login = async (identifier: string): Promise<string> => {
    const res = await request(server)
      .post('/api/v1/auth/login')
      .send({ identifier, password: SEED_PASSWORD });
    expect(res.status).toBe(200);
    expect(typeof res.body.accessToken).toBe('string');
    return res.body.accessToken as string;
  };

  const loginAdminWithTemp = async (): Promise<{ tempMfaToken: string; accessToken: string }> => {
    const start = await request(server)
      .post('/api/v1/auth/login')
      .send({ identifier: SEEDED.superAdmin.email, password: SEED_PASSWORD });
    expect(start.status).toBe(200);
    expect(start.body.mfaRequired).toBe(true);
    expect(typeof start.body.tempMfaToken).toBe('string');
    const code = await generate({ secret: SEEDED.superAdmin.totpSecret });
    const verify = await request(server)
      .post('/api/v1/auth/mfa/verify')
      .send({ tempMfaToken: start.body.tempMfaToken, code });
    expect(verify.status).toBe(200);
    expect(typeof verify.body.accessToken).toBe('string');
    return {
      tempMfaToken: start.body.tempMfaToken as string,
      accessToken: verify.body.accessToken as string,
    };
  };

  const issueConsent = async (params: {
    token: string;
    projectId: string;
    buyerPhone: string;
    consentLanguage?: 'en' | 'hi';
  }): Promise<{ challengeId: string; code: string }> => {
    const res = await request(server)
      .post('/api/v1/partner/leads/consent-otp')
      .set('Authorization', `Bearer ${params.token}`)
      .send({
        projectId: params.projectId,
        buyerPhone: params.buyerPhone,
        consentLanguage: params.consentLanguage ?? 'en',
      });
    expect(res.status).toBe(200);
    expect(typeof res.body.challengeId).toBe('string');
    const code = harness.otp.latestCode(params.buyerPhone, 'BUYER_CONSENT');
    return { challengeId: res.body.challengeId as string, code };
  };

  const submitLead = async (params: {
    token: string;
    projectId: string;
    buyerPhone: string;
    buyerFullName: string;
    challengeId: string;
    code: string;
    commissionRoute?: 'DIRECT' | 'PLATFORM';
  }) =>
    request(server)
      .post('/api/v1/partner/leads')
      .set('Authorization', `Bearer ${params.token}`)
      .send({
        projectId: params.projectId,
        commissionRoute: params.commissionRoute ?? 'PLATFORM',
        buyerFullName: params.buyerFullName,
        buyerPhone: params.buyerPhone,
        consentChallengeId: params.challengeId,
        consentOtpCode: params.code,
      });

  const registerLead = async (params: {
    token: string;
    projectId: string;
    buyerPhone: string;
    buyerFullName: string;
    commissionRoute?: 'DIRECT' | 'PLATFORM';
  }) => {
    const consent = await issueConsent({
      token: params.token,
      projectId: params.projectId,
      buyerPhone: params.buyerPhone,
    });
    return submitLead({
      token: params.token,
      projectId: params.projectId,
      buyerPhone: params.buyerPhone,
      buyerFullName: params.buyerFullName,
      challengeId: consent.challengeId,
      code: consent.code,
      commissionRoute: params.commissionRoute,
    });
  };

  const createBooking = async (params: {
    token: string;
    leadId: string;
    unitIdentifier: string;
    saleValuePaise?: string;
    bookingDate?: string;
  }) =>
    request(server)
      .post('/api/v1/builder/bookings')
      .set('Authorization', `Bearer ${params.token}`)
      .send({
        leadId: params.leadId,
        unitIdentifier: params.unitIdentifier,
        saleValuePaise: params.saleValuePaise ?? '1000000000',
        bookingAmountPaise: '100000000',
        bookingDate: params.bookingDate ?? '2026-12-05',
        evidenceStorageKey: 'seed/bookings/invariant-evidence.pdf',
      });

  const verifyBooking = async (bookingId: string) =>
    request(server)
      .post(`/api/v1/admin/bookings/${bookingId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});

  const cancelBooking = async (bookingId: string, reason: string) =>
    request(server)
      .post(`/api/v1/admin/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason });

  beforeAll(async () => {
    configureTestEnv();
    harness = await createTestApp();
    server = harness.app.getHttpServer();
    pool = new Pool({ connectionString: process.env.DATABASE_URL });

    adminToken = (await loginAdminWithTemp()).accessToken;
    partnerAToken = await login(SEEDED.partnerA.email);
    partnerBToken = await login(SEEDED.partnerB.email);
    builderNcrToken = await login(SEEDED.builderNcrUser.email);
    builderGujToken = await login(SEEDED.builderGujUser.email);
  });

  afterAll(async () => {
    if (pool) await pool.end();
    if (harness) await harness.close();
    const testUrl = configureTestEnv();
    await resetDatabase(testUrl);
    await seedDatabase(testUrl, { print: false });
  });

  it('blocks cross-tenant partner access to leads, bookings, ledger and KYC files', async () => {
    // Partner A cannot read a lead owned by Partner B (and vice versa).
    const readForeignLead = await request(server)
      .get(`/api/v1/partner/leads/${SEED_IDS.leads.bookedShowcase}`)
      .set('Authorization', `Bearer ${partnerAToken}`);
    expectErrorEnvelope(readForeignLead, 403, 'CROSS_TENANT_FORBIDDEN');

    const readForeignLeadReverse = await request(server)
      .get(`/api/v1/partner/leads/${SEED_IDS.leads.submitted}`)
      .set('Authorization', `Bearer ${partnerBToken}`);
    expectErrorEnvelope(readForeignLeadReverse, 403, 'CROSS_TENANT_FORBIDDEN');

    // Lead lists only contain the caller's own rows.
    const listA = await request(server)
      .get('/api/v1/partner/leads?limit=100')
      .set('Authorization', `Bearer ${partnerAToken}`);
    expect(listA.status).toBe(200);
    const listAIds = (listA.body.data as Array<{ id: string }>).map((row) => row.id);
    expect(listAIds).toContain(SEED_IDS.leads.submitted);
    expect(listAIds).not.toContain(SEED_IDS.leads.bookedShowcase);
    expect(listAIds).not.toContain(SEED_IDS.leads.bookedSecond);
    expect(
      (listA.body.data as Array<{ partnerUserId: string }>).every(
        (row) => row.partnerUserId === SEEDED.partnerA.id,
      ),
    ).toBe(true);

    const listB = await request(server)
      .get('/api/v1/partner/leads?limit=100')
      .set('Authorization', `Bearer ${partnerBToken}`);
    expect(listB.status).toBe(200);
    const listBIds = (listB.body.data as Array<{ id: string }>).map((row) => row.id);
    expect(listBIds).toContain(SEED_IDS.leads.bookedShowcase);
    expect(listBIds).not.toContain(SEED_IDS.leads.submitted);
    expect(
      (listB.body.data as Array<{ partnerUserId: string }>).every(
        (row) => row.partnerUserId === SEEDED.partnerB.id,
      ),
    ).toBe(true);

    // Partner A has no seeded bookings; Partner B sees only its three seeded bookings.
    const bookingsA = await request(server)
      .get('/api/v1/partner/bookings?limit=100')
      .set('Authorization', `Bearer ${partnerAToken}`);
    expect(bookingsA.status).toBe(200);
    expect(bookingsA.body.data).toEqual([]);

    const bookingsB = await request(server)
      .get('/api/v1/partner/bookings?limit=100')
      .set('Authorization', `Bearer ${partnerBToken}`);
    expect(bookingsB.status).toBe(200);
    expect(
      (bookingsB.body.data as Array<{ id: string }>).map((row) => row.id).sort(),
    ).toEqual(
      [SEED_IDS.bookings.showcase, SEED_IDS.bookings.second, SEED_IDS.bookings.third].sort(),
    );

    // Ledger list/summary/CSV are scoped to the authenticated partner.
    const ledgerA = await request(server)
      .get('/api/v1/partner/ledger?limit=100')
      .set('Authorization', `Bearer ${partnerAToken}`);
    expect(ledgerA.status).toBe(200);
    expect(ledgerA.body.summary.partnerUserId).toBe(SEEDED.partnerA.id);
    expect(
      (ledgerA.body.data as Array<{ partnerUserId: string; bookingId: string }>).every(
        (row) =>
          row.partnerUserId === SEEDED.partnerA.id &&
          row.bookingId !== SEED_IDS.bookings.showcase,
      ),
    ).toBe(true);

    const ledgerB = await request(server)
      .get('/api/v1/partner/ledger?limit=100')
      .set('Authorization', `Bearer ${partnerBToken}`);
    expect(ledgerB.status).toBe(200);
    expect(ledgerB.body.summary.partnerUserId).toBe(SEEDED.partnerB.id);
    expect(
      (ledgerB.body.data as Array<{ id: string }>).some(
        (row) => row.id === SEED_IDS.ledger.estimated,
      ),
    ).toBe(true);

    const csvA = await request(server)
      .get('/api/v1/partner/ledger/export.csv')
      .set('Authorization', `Bearer ${partnerAToken}`);
    expect(csvA.status).toBe(200);
    expect(csvA.text).not.toContain('SEED-B-0001');

    const csvB = await request(server)
      .get('/api/v1/partner/ledger/export.csv')
      .set('Authorization', `Bearer ${partnerBToken}`);
    expect(csvB.status).toBe(200);
    expect(csvB.text).toContain('SEED-B-0001');

    // KYC files: Partner B uploads a PAN image; Partner A cannot download it or reuse its key.
    const uploadB = await request(server)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${partnerBToken}`)
      .attach('file', TINY_PNG, { filename: 'partner-b-pan.png', contentType: 'image/png' });
    expect(uploadB.status).toBe(201);
    expect(uploadB.body.storageKey).toMatch(
      new RegExp(`^users/${SEEDED.partnerB.id}/[0-9a-f-]{36}\\.png$`),
    );

    const registerB = await request(server)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${partnerBToken}`)
      .send({
        ownerType: 'USER',
        ownerId: SEEDED.partnerB.id,
        docType: 'PAN_CARD',
        storageKey: uploadB.body.storageKey,
        originalFilename: 'partner-b-pan.png',
        mimeType: 'image/png',
        sizeBytes: TINY_PNG.length,
      });
    expect(registerB.status).toBe(201);
    const partnerBDocumentId = registerB.body.id as string;

    const ownDownloadB = await request(server)
      .get(`/api/v1/documents/${partnerBDocumentId}/download`)
      .set('Authorization', `Bearer ${partnerBToken}`);
    expect(ownDownloadB.status).toBe(200);

    const crossDownload = await request(server)
      .get(`/api/v1/documents/${partnerBDocumentId}/download`)
      .set('Authorization', `Bearer ${partnerAToken}`);
    expectErrorEnvelope(crossDownload, 403, 'CROSS_TENANT_FORBIDDEN');

    const reuseForeignKey = await request(server)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .send({
        ownerType: 'USER',
        ownerId: SEEDED.partnerA.id,
        docType: 'PAN_CARD',
        storageKey: uploadB.body.storageKey,
        originalFilename: 'partner-b-pan.png',
        mimeType: 'image/png',
        sizeBytes: TINY_PNG.length,
      });
    expectErrorEnvelope(reuseForeignKey, 403, 'CROSS_TENANT_FORBIDDEN');

    const uploadA = await request(server)
      .post('/api/v1/files/upload')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .attach('file', TINY_PNG, { filename: 'partner-a-pan.png', contentType: 'image/png' });
    expect(uploadA.status).toBe(201);

    const foreignOwner = await request(server)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .send({
        ownerType: 'USER',
        ownerId: SEEDED.partnerB.id,
        docType: 'PAN_CARD',
        storageKey: uploadA.body.storageKey,
        originalFilename: 'partner-a-pan.png',
        mimeType: 'image/png',
        sizeBytes: TINY_PNG.length,
      });
    expectErrorEnvelope(foreignOwner, 403, 'CROSS_TENANT_FORBIDDEN');

    const adminDownload = await request(server)
      .get(`/api/v1/documents/${partnerBDocumentId}/download`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDownload.status).toBe(200);
  });

  it('blocks cross-tenant builder access to leads, project edits and units', async () => {
    const buyerPhone = '+919830000101';
    const { body: lead } = await registerLead({
      token: partnerAToken,
      projectId: SEED_IDS.projects.dholeraPlots,
      buyerPhone,
      buyerFullName: 'Builder Isolation Buyer',
    });
    expect(lead.id).toBeTruthy();
    const gujaratLeadId = lead.id as string;

    // NCR builder cannot read, accept, reject or milestone a Gujarat lead.
    const foreignRead = await request(server)
      .get(`/api/v1/builder/leads/${gujaratLeadId}`)
      .set('Authorization', `Bearer ${builderNcrToken}`);
    expectErrorEnvelope(foreignRead, 403, 'CROSS_TENANT_FORBIDDEN');

    const foreignAccept = await request(server)
      .post(`/api/v1/builder/leads/${gujaratLeadId}/accept`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({});
    expectErrorEnvelope(foreignAccept, 403, 'CROSS_TENANT_FORBIDDEN');

    const foreignReject = await request(server)
      .post(`/api/v1/builder/leads/${gujaratLeadId}/reject`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({ reason: 'Cross-tenant rejection attempt.' });
    expectErrorEnvelope(foreignReject, 403, 'CROSS_TENANT_FORBIDDEN');

    const foreignMilestone = await request(server)
      .post(`/api/v1/builder/leads/${gujaratLeadId}/milestone`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({ status: 'SITE_VISIT' });
    expectErrorEnvelope(foreignMilestone, 403, 'CROSS_TENANT_FORBIDDEN');

    // List endpoints are tenant scoped as well.
    const ncrLeads = await request(server)
      .get('/api/v1/builder/leads?limit=100')
      .set('Authorization', `Bearer ${builderNcrToken}`);
    expect(ncrLeads.status).toBe(200);
    expect(
      (ncrLeads.body.data as Array<{ id: string }>).some((row) => row.id === gujaratLeadId),
    ).toBe(false);

    const gujaratLeads = await request(server)
      .get('/api/v1/builder/leads?limit=100')
      .set('Authorization', `Bearer ${builderGujToken}`);
    expect(gujaratLeads.status).toBe(200);
    expect(
      (gujaratLeads.body.data as Array<{ id: string }>).some((row) => row.id === gujaratLeadId),
    ).toBe(true);

    // NCR builder cannot read/edit the Gujarat project or its units.
    const projectId = SEED_IDS.projects.dholeraPlots;
    const unitRow = await pool.query<{ id: string; unit_label: string; available_units: number }>(
      `SELECT id, unit_label, available_units FROM project_units
       WHERE project_id = $1 ORDER BY unit_label ASC LIMIT 1`,
      [projectId],
    );
    expect(unitRow.rows).toHaveLength(1);
    const unitId = unitRow.rows[0].id;

    const foreignProject = await request(server)
      .get(`/api/v1/builder/projects/${projectId}`)
      .set('Authorization', `Bearer ${builderNcrToken}`);
    expectErrorEnvelope(foreignProject, 403, 'CROSS_TENANT_FORBIDDEN');

    const foreignProjectPatch = await request(server)
      .patch(`/api/v1/builder/projects/${projectId}`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({ title: 'Hijacked Dholera Title' });
    expectErrorEnvelope(foreignProjectPatch, 403, 'CROSS_TENANT_FORBIDDEN');

    const foreignUnitCreate = await request(server)
      .post(`/api/v1/builder/projects/${projectId}/units`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({
        unitLabel: 'Injected Unit',
        basePricePaise: '1000000',
        totalUnits: 1,
        availableUnits: 1,
        availabilityStatus: 'AVAILABLE',
      });
    expectErrorEnvelope(foreignUnitCreate, 403, 'CROSS_TENANT_FORBIDDEN');

    const foreignUnitPatch = await request(server)
      .patch(`/api/v1/builder/units/${unitId}`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({ availableUnits: 999 });
    expectErrorEnvelope(foreignUnitPatch, 403, 'CROSS_TENANT_FORBIDDEN');

    const foreignMandates = await request(server)
      .get(`/api/v1/builder/projects/${projectId}/mandates`)
      .set('Authorization', `Bearer ${builderNcrToken}`);
    expectErrorEnvelope(foreignMandates, 403, 'CROSS_TENANT_FORBIDDEN');

    // Nothing was mutated by the blocked attempts.
    const projectRow = await pool.query<{ title: string }>(
      'SELECT title FROM projects WHERE id = $1',
      [projectId],
    );
    expect(projectRow.rows[0].title).toBe('SEEDED Dholera Plotted Development');
    const unitAfter = await pool.query<{ available_units: number; count: number }>(
      `SELECT available_units,
              (SELECT count(*)::int FROM project_units WHERE project_id = $1) AS count
       FROM project_units WHERE id = $2`,
      [projectId, unitId],
    );
    expect(unitAfter.rows[0].available_units).toBe(unitRow.rows[0].available_units);
    expect(unitAfter.rows[0].count).toBe(2);

    // The owning Gujarat builder still reads, accepts and progresses its own lead.
    const ownRead = await request(server)
      .get(`/api/v1/builder/leads/${gujaratLeadId}`)
      .set('Authorization', `Bearer ${builderGujToken}`);
    expect(ownRead.status).toBe(200);
    expect(ownRead.body.status).toBe('SUBMITTED');

    const ownAccept = await request(server)
      .post(`/api/v1/builder/leads/${gujaratLeadId}/accept`)
      .set('Authorization', `Bearer ${builderGujToken}`)
      .send({});
    expect(ownAccept.status).toBe(200);
    expect(ownAccept.body.status).toBe('ACCEPTED');

    const ownMilestone = await request(server)
      .post(`/api/v1/builder/leads/${gujaratLeadId}/milestone`)
      .set('Authorization', `Bearer ${builderGujToken}`)
      .send({ status: 'SITE_VISIT' });
    expect(ownMilestone.status).toBe(200);
    expect(ownMilestone.body.status).toBe('SITE_VISIT');

    const ownProject = await request(server)
      .get(`/api/v1/builder/projects/${projectId}`)
      .set('Authorization', `Bearer ${builderGujToken}`);
    expect(ownProject.status).toBe(200);
    expect(ownProject.body.title).toBe('SEEDED Dholera Plotted Development');
  });

  it('rejects admin MFA bypass attempts with 401 MFA_REQUIRED across admin routes', async () => {
    const start = await request(server)
      .post('/api/v1/auth/login')
      .send({ identifier: SEEDED.superAdmin.email, password: SEED_PASSWORD });
    expect(start.status).toBe(200);
    expect(start.body.mfaRequired).toBe(true);
    const tempMfaToken = start.body.tempMfaToken as string;
    expect(typeof tempMfaToken).toBe('string');

    const getRoutes = [
      '/api/v1/admin/ping',
      '/api/v1/admin/partners',
      '/api/v1/admin/builders',
      '/api/v1/admin/projects',
      '/api/v1/admin/mandates',
      '/api/v1/admin/leads',
      '/api/v1/admin/bookings',
      '/api/v1/admin/ledger',
      '/api/v1/admin/inquiries',
      '/api/v1/admin/disputes',
      '/api/v1/admin/dashboard',
      '/api/v1/admin/audit-logs',
      '/api/v1/admin/compliance/expiring',
    ];
    for (const route of getRoutes) {
      const res = await request(server)
        .get(route)
        .set('Authorization', `Bearer ${tempMfaToken}`);
      expectErrorEnvelope(res, 401, 'MFA_REQUIRED');
    }

    const postRoutes: Array<{ route: string; body: Record<string, unknown> }> = [
      {
        route: `/api/v1/admin/projects/${SEED_IDS.projects.gurugramResidential}/mandates`,
        body: {
          route: 'PLATFORM',
          builderCommissionBps: 400,
          basePlatformRetentionBps: 850,
          tierDiscountsAllowed: true,
          qualifyingEvent: 'BOOKING_VERIFIED',
          paymentTimelineDays: 30,
          leadProtectionDays: 60,
          builderSlaHours: 48,
        },
      },
      {
        route: `/api/v1/admin/bookings/${SEED_IDS.bookings.showcase}/verify`,
        body: {},
      },
      {
        route: '/api/v1/admin/ledger/entries',
        body: {
          bookingId: SEED_IDS.bookings.showcase,
          entryType: 'ADJUSTMENT',
          amountPaise: '100',
          reason: 'Attempted bypass adjustment.',
          idempotencyKey: 'invariant:bypass:1',
        },
      },
      {
        route: `/api/v1/admin/partners/${SEEDED.partnerC.id}/review`,
        body: { decision: 'APPROVE' },
      },
    ];
    for (const item of postRoutes) {
      const res = await request(server)
        .post(item.route)
        .set('Authorization', `Bearer ${tempMfaToken}`)
        .send(item.body);
      expectErrorEnvelope(res, 401, 'MFA_REQUIRED');
    }

    // Missing token and wrong roles are rejected before any admin logic runs.
    const noToken = await request(server).get('/api/v1/admin/ping');
    expectErrorEnvelope(noToken, 401, 'UNAUTHORIZED');

    const partnerOnAdmin = await request(server)
      .get('/api/v1/admin/ping')
      .set('Authorization', `Bearer ${partnerAToken}`);
    expectErrorEnvelope(partnerOnAdmin, 403, 'FORBIDDEN_ROLE');

    const builderOnAdmin = await request(server)
      .get('/api/v1/admin/ledger')
      .set('Authorization', `Bearer ${builderNcrToken}`);
    expectErrorEnvelope(builderOnAdmin, 403, 'FORBIDDEN_ROLE');

    // No bypass attempt mutated state.
    const partnerRow = await pool.query<{ kyc_status: string }>(
      'SELECT kyc_status FROM partner_profiles WHERE user_id = $1',
      [SEEDED.partnerC.id],
    );
    expect(partnerRow.rows[0].kyc_status).toBe('PENDING_REVIEW');
    const mandateRow = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM commission_mandates WHERE project_id = $1',
      [SEED_IDS.projects.gurugramResidential],
    );
    expect(mandateRow.rows[0].count).toBe(2);
  });

  it('allows exactly one of five concurrent duplicate submissions across partners and flags same-builder cross-project leads', async () => {
    const projectId = SEED_IDS.projects.noidaCommercial;
    const buyerPhone = '+919830000201';

    // 3 consent challenges from Partner A + 2 from Partner B for the same project/buyer.
    const challengeSpecs: Array<{ token: string; partnerUserId: string }> = [
      { token: partnerAToken, partnerUserId: SEEDED.partnerA.id },
      { token: partnerAToken, partnerUserId: SEEDED.partnerA.id },
      { token: partnerAToken, partnerUserId: SEEDED.partnerA.id },
      { token: partnerBToken, partnerUserId: SEEDED.partnerB.id },
      { token: partnerBToken, partnerUserId: SEEDED.partnerB.id },
    ];
    const challenges: Array<{
      token: string;
      partnerUserId: string;
      challengeId: string;
      code: string;
    }> = [];
    for (const [index, spec] of challengeSpecs.entries()) {
      const consent = await issueConsent({
        token: spec.token,
        projectId,
        buyerPhone,
      });
      challenges.push({
        token: spec.token,
        partnerUserId: spec.partnerUserId,
        challengeId: consent.challengeId,
        code: consent.code,
      });
      expect(challenges).toHaveLength(index + 1);
    }

    const responses = await Promise.all(
      challenges.map((challenge, index) =>
        submitLead({
          token: challenge.token,
          projectId,
          buyerPhone,
          buyerFullName: `Concurrent Invariant Buyer ${index + 1}`,
          challengeId: challenge.challengeId,
          code: challenge.code,
        }),
      ),
    );

    const successes = responses.filter((res) => res.status === 201);
    const conflicts = responses.filter((res) => res.status === 409);
    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(4);

    const winnerIndex = responses.findIndex((res) => res.status === 201);
    expect(successes[0].body.partnerUserId).toBe(challenges[winnerIndex].partnerUserId);
    expect(successes[0].body.status).toBe('SUBMITTED');

    for (const conflict of conflicts) {
      expectErrorEnvelope(conflict, 409, 'DUPLICATE_ACTIVE_LEAD');
      expect(conflict.body.error.details).toEqual({ duplicateFound: true });
      const raw = JSON.stringify(conflict.body);
      expect(raw).not.toContain(successes[0].body.id as string);
      expect(raw).not.toContain(successes[0].body.leadCode as string);
    }

    const dbCount = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM leads
       WHERE project_id = $1 AND buyer_phone_e164 = $2`,
      [projectId, buyerPhone],
    );
    expect(dbCount.rows[0].count).toBe(1);

    // Same buyer phone on a different project of the same builder is allowed and flagged.
    const crossProjectPhone = '+919830000202';
    const firstProjectLead = await registerLead({
      token: partnerAToken,
      projectId: SEED_IDS.projects.gurugramResidential,
      buyerPhone: crossProjectPhone,
      buyerFullName: 'Same Builder Cross Project Buyer',
    });
    expect(firstProjectLead.status).toBe(201);
    expect(firstProjectLead.body.isSameBuilderExistingLead).toBe(false);

    const secondProjectLead = await registerLead({
      token: partnerAToken,
      projectId: SEED_IDS.projects.noidaCommercial,
      buyerPhone: crossProjectPhone,
      buyerFullName: 'Same Builder Cross Project Buyer',
    });
    expect(secondProjectLead.status).toBe(201);
    expect(secondProjectLead.body.isSameBuilderExistingLead).toBe(true);
    expect(secondProjectLead.body.id).not.toBe(firstProjectLead.body.id);

    const sameBuyerRows = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM leads
       WHERE buyer_phone_e164 = $1 AND status = 'SUBMITTED'`,
      [crossProjectPhone],
    );
    expect(sameBuyerRows.rows[0].count).toBe(2);
  });

  it('keeps a lead commercial snapshot immutable across a mid-flight mandate edit and verifies using the snapshot', async () => {
    const projectId = SEED_IDS.projects.ahmedabadVillas;
    const buyerPhone = '+919830000301';

    const oldLeadRes = await registerLead({
      token: partnerAToken,
      projectId,
      buyerPhone,
      buyerFullName: 'Mid-Flight Mandate Buyer',
    });
    expect(oldLeadRes.status).toBe(201);
    expect(oldLeadRes.body.commercialTerms).toMatchObject({
      mandateId: SEED_IDS.mandates.p4Platform,
      mandateVersionNumber: 1,
      commissionRoute: 'PLATFORM',
      builderCommissionBps: 350,
      basePlatformRetentionBps: 1000,
      paymentTimelineDays: 30,
    });
    const oldLeadId = oldLeadRes.body.id as string;

    // Admin publishes a v2 PLATFORM mandate with different commercial terms.
    const newMandate = await request(server)
      .post(`/api/v1/admin/projects/${projectId}/mandates`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        route: 'PLATFORM',
        builderCommissionBps: 500,
        basePlatformRetentionBps: 700,
        tierDiscountsAllowed: true,
        qualifyingEvent: 'BOOKING_VERIFIED',
        paymentTimelineDays: 45,
        deductionsNote: 'Invariant mid-flight v2 mandate',
        leadProtectionDays: 60,
        builderSlaHours: 48,
      });
    expect(newMandate.status).toBe(201);
    expect(newMandate.body.versionNumber).toBe(2);
    expect(newMandate.body.builderCommissionBps).toBe(500);
    expect(newMandate.body.basePlatformRetentionBps).toBe(700);
    expect(newMandate.body.paymentTimelineDays).toBe(45);

    // The pre-existing lead still resolves its v1 snapshot.
    const oldLeadAfter = await request(server)
      .get(`/api/v1/partner/leads/${oldLeadId}`)
      .set('Authorization', `Bearer ${partnerAToken}`);
    expect(oldLeadAfter.status).toBe(200);
    expect(oldLeadAfter.body.commercialTerms).toMatchObject({
      mandateId: SEED_IDS.mandates.p4Platform,
      mandateVersionNumber: 1,
      builderCommissionBps: 350,
      basePlatformRetentionBps: 1000,
      paymentTimelineDays: 30,
    });

    // A new lead snapshots v2.
    const newLeadRes = await registerLead({
      token: partnerAToken,
      projectId,
      buyerPhone: '+919830000302',
      buyerFullName: 'Post-Mandate Edit Buyer',
    });
    expect(newLeadRes.status).toBe(201);
    expect(newLeadRes.body.commercialTerms).toMatchObject({
      mandateVersionNumber: 2,
      builderCommissionBps: 500,
      basePlatformRetentionBps: 700,
      paymentTimelineDays: 45,
    });
    expect(newLeadRes.body.commercialTerms.mandateId).toBe(newMandate.body.id);

    // Booking the old lead and verifying it must use the v1 snapshot (350/1000), not v2.
    const accept = await request(server)
      .post(`/api/v1/builder/leads/${oldLeadId}/accept`)
      .set('Authorization', `Bearer ${builderGujToken}`)
      .send({});
    expect(accept.status).toBe(200);
    expect(accept.body.status).toBe('ACCEPTED');

    const booking = await createBooking({
      token: builderGujToken,
      leadId: oldLeadId,
      unitIdentifier: 'INV-GUJ-101',
    });
    expect(booking.status).toBe(201);
    expect(booking.body.status).toBe('SUBMITTED');

    const verified = await verifyBooking(booking.body.id as string);
    expect(verified.status).toBe(200);
    expect(verified.body.status).toBe('VERIFIED');
    expect(verified.body).toMatchObject({
      lockedCommissionRoute: 'PLATFORM',
      lockedBuilderCommissionBps: 350,
      lockedPartnerTier: 'STANDARD',
      lockedPlatformRetentionBps: 1000,
      lockedGrossCommissionPaise: '35000000',
      lockedPlatformSharePaise: '3500000',
      lockedPartnerGrossSharePaise: '31500000',
    });

    const termsRow = await pool.query<{
      builder_commission_bps: number;
      base_platform_retention_bps: number;
      payment_timeline_days: number;
      mandate_version_number: number;
    }>(
      `SELECT builder_commission_bps, base_platform_retention_bps,
              payment_timeline_days, mandate_version_number
       FROM lead_commercial_terms WHERE lead_id = $1`,
      [oldLeadId],
    );
    expect(termsRow.rows[0]).toEqual({
      builder_commission_bps: 350,
      base_platform_retention_bps: 1000,
      payment_timeline_days: 30,
      mandate_version_number: 1,
    });
  });

  it('keeps the booking tier lock permanent after cancellations drop the rolling verified count', async () => {
    const dashboardBefore = await request(server)
      .get('/api/v1/partner/dashboard')
      .set('Authorization', `Bearer ${partnerBToken}`);
    expect(dashboardBefore.status).toBe(200);
    expect(dashboardBefore.body.kpis.rollingVerifiedBookings).toBe(3);
    expect(dashboardBefore.body.tier).toMatchObject({
      currentTier: 'GOLD',
      currentRetentionBps: 750,
    });

    const lead = await registerLead({
      token: partnerBToken,
      projectId: SEED_IDS.projects.gurugramResidential,
      buyerPhone: '+919830000401',
      buyerFullName: 'Tier Lock Invariant Buyer',
    });
    expect(lead.status).toBe(201);
    const leadId = lead.body.id as string;

    const accept = await request(server)
      .post(`/api/v1/builder/leads/${leadId}/accept`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({});
    expect(accept.status).toBe(200);

    const booking = await createBooking({
      token: builderNcrToken,
      leadId,
      unitIdentifier: 'INV-NCR-401',
    });
    expect(booking.status).toBe(201);
    const bookingId = booking.body.id as string;

    const verified = await verifyBooking(bookingId);
    expect(verified.status).toBe(200);
    expect(verified.body).toMatchObject({
      status: 'VERIFIED',
      lockedPartnerTier: 'GOLD',
      lockedRollingBookingsCount: 3,
      lockedPlatformRetentionBps: 750,
      lockedGrossCommissionPaise: '35000000',
      lockedPlatformSharePaise: '2625000',
      lockedPartnerGrossSharePaise: '32375000',
    });

    // Cancel two earlier seeded verified bookings; only 2 rolling verified remain.
    const cancelSecond = await cancelBooking(
      SEED_IDS.bookings.second,
      'Invariant cancellation of earlier verified booking (second).',
    );
    expect(cancelSecond.status).toBe(200);
    expect(cancelSecond.body.status).toBe('CANCELLED');

    const cancelThird = await cancelBooking(
      SEED_IDS.bookings.third,
      'Invariant cancellation of earlier verified booking (third).',
    );
    expect(cancelThird.status).toBe(200);
    expect(cancelThird.body.status).toBe('CANCELLED');

    const rollingRow = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM bookings
       WHERE partner_user_id = $1 AND status = 'VERIFIED'
         AND verified_at >= NOW() - interval '90 days'`,
      [SEEDED.partnerB.id],
    );
    expect(rollingRow.rows[0].count).toBe(2);

    // The locked snapshot on booking #4 remains GOLD / 750 bps forever.
    const lockedRow = await pool.query<{
      locked_partner_tier: string;
      locked_rolling_bookings_count: number;
      locked_platform_retention_bps: number;
      locked_platform_share_paise: string;
      locked_partner_gross_share_paise: string;
    }>(
      `SELECT locked_partner_tier, locked_rolling_bookings_count,
              locked_platform_retention_bps, locked_platform_share_paise,
              locked_partner_gross_share_paise
       FROM bookings WHERE id = $1`,
      [bookingId],
    );
    expect(lockedRow.rows[0]).toEqual({
      locked_partner_tier: 'GOLD',
      locked_rolling_bookings_count: 3,
      locked_platform_retention_bps: 750,
      locked_platform_share_paise: '2625000',
      locked_partner_gross_share_paise: '32375000',
    });

    await expectPgImmutableFailure(
      pool,
      "UPDATE bookings SET locked_partner_tier = 'PLATINUM' WHERE id = $1",
      [bookingId],
    );

    const dashboardAfter = await request(server)
      .get('/api/v1/partner/dashboard')
      .set('Authorization', `Bearer ${partnerBToken}`);
    expect(dashboardAfter.status).toBe(200);
    expect(dashboardAfter.body.kpis.rollingVerifiedBookings).toBe(2);
    expect(dashboardAfter.body.tier).toMatchObject({
      currentTier: 'STANDARD',
      currentRetentionBps: 1000,
      bookingsToNextTier: 1,
    });
  });

  it('rejects direct SQL mutations on all immutable/append-only tables and protected snapshots', async () => {
    // 1. lead_commercial_terms (UPDATE + DELETE)
    await expectPgImmutableFailure(
      pool,
      'UPDATE lead_commercial_terms SET builder_commission_bps = 9999 WHERE id = $1',
      [SEED_IDS.leadCommercialTerms.submitted],
    );
    await expectPgImmutableFailure(
      pool,
      'DELETE FROM lead_commercial_terms WHERE id = $1',
      [SEED_IDS.leadCommercialTerms.submitted],
    );

    // 2. buyer_consents (immutable column UPDATE + DELETE)
    await expectPgImmutableFailure(
      pool,
      "UPDATE buyer_consents SET consent_version = 'tampered' WHERE id = $1",
      [SEED_IDS.buyerConsents.submitted],
    );
    await expectPgImmutableFailure(
      pool,
      'DELETE FROM buyer_consents WHERE id = $1',
      [SEED_IDS.buyerConsents.submitted],
    );

    // buyer_consents allows setting withdrawn_at exactly once; any second change is rejected.
    const withdrawRow = await pool.query(
      'UPDATE buyer_consents SET withdrawn_at = NOW() WHERE id = $1 AND withdrawn_at IS NULL',
      [SEED_IDS.buyerConsents.rejected],
    );
    expect(withdrawRow.rowCount).toBe(1);
    await expectPgImmutableFailure(
      pool,
      'UPDATE buyer_consents SET withdrawn_at = NOW() WHERE id = $1',
      [SEED_IDS.buyerConsents.rejected],
    );

    // 3. lead_status_history (UPDATE + DELETE)
    const historyRow = await pool.query<{ id: string }>(
      'SELECT id::text AS id FROM lead_status_history WHERE lead_id = $1 LIMIT 1',
      [SEED_IDS.leads.submitted],
    );
    expect(historyRow.rows).toHaveLength(1);
    await expectPgImmutableFailure(
      pool,
      "UPDATE lead_status_history SET to_status = 'REJECTED' WHERE id = $1",
      [historyRow.rows[0].id],
    );
    await expectPgImmutableFailure(
      pool,
      'DELETE FROM lead_status_history WHERE id = $1',
      [historyRow.rows[0].id],
    );

    // 4. commission_ledger_entries (UPDATE + DELETE)
    await expectPgImmutableFailure(
      pool,
      'UPDATE commission_ledger_entries SET amount_paise = 1 WHERE id = $1',
      [SEED_IDS.ledger.estimated],
    );
    await expectPgImmutableFailure(
      pool,
      'DELETE FROM commission_ledger_entries WHERE id = $1',
      [SEED_IDS.ledger.estimated],
    );

    // 5. audit_logs (UPDATE + DELETE)
    const auditRow = await pool.query<{ id: string }>(
      'SELECT id::text AS id FROM audit_logs ORDER BY id ASC LIMIT 1',
    );
    expect(auditRow.rows).toHaveLength(1);
    await expectPgImmutableFailure(
      pool,
      "UPDATE audit_logs SET action = 'TAMPERED' WHERE id = $1",
      [auditRow.rows[0].id],
    );
    await expectPgImmutableFailure(
      pool,
      'DELETE FROM audit_logs WHERE id = $1',
      [auditRow.rows[0].id],
    );

    // Protected commission mandate terms cannot be edited or deleted either.
    await expectPgImmutableFailure(
      pool,
      'UPDATE commission_mandates SET builder_commission_bps = 999 WHERE id = $1',
      [SEED_IDS.mandates.p1Platform],
    );
    await expectPgImmutableFailure(
      pool,
      'DELETE FROM commission_mandates WHERE id = $1',
      [SEED_IDS.mandates.p1Platform],
    );

    // Locked booking snapshots cannot be overwritten or have sale value changed.
    await expectPgImmutableFailure(
      pool,
      'UPDATE bookings SET locked_platform_retention_bps = 500 WHERE id = $1',
      [SEED_IDS.bookings.showcase],
    );
    await expectPgImmutableFailure(
      pool,
      'UPDATE bookings SET locked_partner_tier = $2 WHERE id = $1',
      [SEED_IDS.bookings.showcase, 'PLATINUM'],
    );
    await expectPgImmutableFailure(
      pool,
      'UPDATE bookings SET sale_value_paise = 1 WHERE id = $1',
      [SEED_IDS.bookings.showcase],
    );
  });

  it('projects only whitelisted commercial-free fields across all public project endpoints', async () => {
    const mandateRows = await pool.query<{ id: string }>(
      'SELECT id::text AS id FROM commission_mandates',
    );
    const mandateIds = mandateRows.rows.map((row) => row.id);
    expect(mandateIds.length).toBeGreaterThanOrEqual(8);

    const list = await request(server).get('/api/v1/public/projects');
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(4);
    for (const project of list.body.data as Array<Record<string, unknown>>) {
      expect(Object.keys(project).sort()).toEqual(PUBLIC_LIST_KEYS);
    }
    expect(collectForbiddenKeys(list.body)).toEqual([]);
    const listRaw = JSON.stringify(list.body);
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
      'payoutBank',
      'panHash',
      'seeded-sohna-pending-review',
      ...mandateIds,
    ]) {
      expect(listRaw.includes(forbidden), `public list leaked ${forbidden}`).toBe(false);
    }

    const slugs = (list.body.data as Array<{ slug: string }>).map((project) => project.slug);
    expect(slugs).toHaveLength(4);

    for (const slug of slugs) {
      const detail = await request(server).get(`/api/v1/public/projects/${slug}`);
      expect(detail.status).toBe(200);
      expect(Object.keys(detail.body).sort()).toEqual(PUBLIC_DETAIL_KEYS);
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
        'seed/',
        'payoutBank',
        'panHash',
        ...mandateIds,
      ]) {
        expect(raw.includes(forbidden), `${slug} leaked ${forbidden}`).toBe(false);
      }

      // Media and RERA QR endpoints stream only approved public binary assets.
      const media = detail.body.media as Array<{ url: string }>;
      if (media.length > 0) {
        expect(media[0].url).toMatch(/^\/api\/v1\/public\/projects\/[^/]+\/media\/[0-9a-f-]{36}$/);
        const mediaRes = await request(server).get(media[0].url);
        expect(mediaRes.status).toBe(200);
        expect(mediaRes.headers['content-type']).toMatch(/^image\//);
      }
      if (detail.body.reraQrUrl) {
        const qrRes = await request(server).get(detail.body.reraQrUrl as string);
        expect(qrRes.status).toBe(200);
        expect(qrRes.headers['content-type']).toMatch(/^image\//);
      }
    }

    // Default public list still exposes only LIVE projects.
    expect(slugs).not.toContain('seeded-sohna-pending-review');
    const nonLive = await request(server).get(
      '/api/v1/public/projects/seeded-sohna-pending-review',
    );
    expectErrorEnvelope(nonLive, 404, 'NOT_FOUND');
  });
});
