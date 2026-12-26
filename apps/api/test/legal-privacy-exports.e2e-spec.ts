import { Pool } from 'pg';
import { generate } from 'otplib';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { currentQuarterRange } from '@propnexa/shared';
import { SEED_IDS, SEED_PASSWORD, SEEDED } from '../src/db/seed-fixtures';
import { resetDatabase } from '../src/db/reset-db';
import { seedDatabase } from '../src/db/seed';
import { configureTestEnv } from './test-env';
import { createTestApp, type TestHarness } from './app-harness';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 24 * 60 * 60 * 1000;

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
  values: unknown[],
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

interface AuditRow {
  action: string;
  actor_user_id: string | null;
  actor_role: string | null;
  entity_id: string;
  before_json: Record<string, unknown> | null;
  after_json: Record<string, unknown> | null;
  request_id: string | null;
}

async function latestAudit(pool: Pool, action: string): Promise<AuditRow> {
  const result = await pool.query<AuditRow>(
    `SELECT action, actor_user_id, actor_role, entity_id, before_json, after_json, request_id
     FROM audit_logs
     WHERE action = $1
     ORDER BY id DESC
     LIMIT 1`,
    [action],
  );
  expect(result.rows).toHaveLength(1);
  return result.rows[0];
}

describe('Legal consent, grievance, privacy queue and CSV exports (e2e)', () => {
  let harness: TestHarness;
  let server: ReturnType<TestHarness['app']['getHttpServer']>;
  let pool: Pool;

  let superAdminToken: string;
  let opsAdminToken: string;
  let partnerAToken: string;
  let partnerBToken: string;
  let builderNcrToken: string;

  const login = async (identifier: string): Promise<string> => {
    const res = await request(server)
      .post('/api/v1/auth/login')
      .send({ identifier, password: SEED_PASSWORD });
    expect(res.status).toBe(200);
    expect(typeof res.body.accessToken).toBe('string');
    return res.body.accessToken as string;
  };

  const loginAdmin = async (email: string, totpSecret: string): Promise<string> => {
    const start = await request(server)
      .post('/api/v1/auth/login')
      .send({ identifier: email, password: SEED_PASSWORD });
    expect(start.status).toBe(200);
    expect(start.body.mfaRequired).toBe(true);
    const code = await generate({ secret: totpSecret });
    const verify = await request(server)
      .post('/api/v1/auth/mfa/verify')
      .send({ tempMfaToken: start.body.tempMfaToken, code });
    expect(verify.status).toBe(200);
    return verify.body.accessToken as string;
  };

  beforeAll(async () => {
    configureTestEnv();
    const testUrl = process.env.TEST_DATABASE_URL!;
    await resetDatabase(testUrl);
    await seedDatabase(testUrl, { print: false });
    harness = await createTestApp();
    server = harness.app.getHttpServer();
    pool = new Pool({ connectionString: process.env.DATABASE_URL });

    superAdminToken = await loginAdmin(SEEDED.superAdmin.email, SEEDED.superAdmin.totpSecret);
    opsAdminToken = await loginAdmin(SEEDED.opsAdmin.email, SEEDED.opsAdmin.totpSecret);
    partnerAToken = await login(SEEDED.partnerA.email);
    partnerBToken = await login(SEEDED.partnerB.email);
    builderNcrToken = await login(SEEDED.builderNcrUser.email);
  });

  afterAll(async () => {
    if (pool) await pool.end();
    if (harness) await harness.close();
    const testUrl = configureTestEnv();
    await resetDatabase(testUrl);
    await seedDatabase(testUrl, { print: false });
  });

  it('records structured grievances with category, unique ticket code and 7-day SLA through backward-compatible inquiry APIs', async () => {
    const invalidCategory = await request(server)
      .post('/api/v1/public/inquiries')
      .send({
        inquiryType: 'DEALER',
        fullName: 'Wrong Type Grievance',
        phone: '+919830001001',
        message: 'Grievance categories are only for GENERAL inquiries.',
        grievanceCategory: 'DATA_PRIVACY',
      });
    expectErrorEnvelope(invalidCategory, 400, 'VALIDATION_ERROR');

    const created = await request(server)
      .post('/api/v1/public/inquiries')
      .send({
        inquiryType: 'GENERAL',
        fullName: 'Grievance E2E User',
        phone: '+919830001002',
        email: 'grievance.e2e@example.com',
        cityName: 'Gurugram',
        message: 'I request correction of my contact details and a copy of my consent record.',
        grievanceCategory: 'DATA_PRIVACY',
      });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      inquiryType: 'GENERAL',
      status: 'NEW',
      grievanceCategory: 'DATA_PRIVACY',
    });
    expect(created.body.id).toMatch(UUID_RE);
    expect(created.body.grievanceTicketCode).toMatch(/^PNX-G-\d{4}-\d{6}$/);
    expect(typeof created.body.grievanceSlaDueAt).toBe('string');
    const slaDiffMs = new Date(created.body.grievanceSlaDueAt as string).getTime() - Date.now();
    expect(slaDiffMs).toBeGreaterThan(7 * DAY_MS - 60_000);
    expect(slaDiffMs).toBeLessThan(7 * DAY_MS + 60_000);

    const dbRow = await pool.query<{
      grievance_category: string;
      grievance_ticket_code: string;
      grievance_sla_due_at: Date;
      status: string;
    }>(
      `SELECT grievance_category, grievance_ticket_code, grievance_sla_due_at, status
       FROM partnership_inquiries
       WHERE id = $1`,
      [created.body.id],
    );
    expect(dbRow.rows).toHaveLength(1);
    expect(dbRow.rows[0].grievance_category).toBe('DATA_PRIVACY');
    expect(dbRow.rows[0].grievance_ticket_code).toBe(created.body.grievanceTicketCode);
    expect(
      Math.abs(
        dbRow.rows[0].grievance_sla_due_at.getTime() -
          new Date(created.body.grievanceSlaDueAt as string).getTime(),
      ),
    ).toBeLessThan(1000);

    const createdAudit = await latestAudit(pool, 'PUBLIC_INQUIRY_CREATED');
    expect(createdAudit.entity_id).toBe(created.body.id);
    expect(createdAudit.after_json).toMatchObject({
      inquiryType: 'GENERAL',
      status: 'NEW',
      grievanceCategory: 'DATA_PRIVACY',
      grievanceTicketCode: created.body.grievanceTicketCode,
      grievanceSlaDueAt: created.body.grievanceSlaDueAt,
      grievanceSlaDays: 7,
    });
    expect(createdAudit.request_id).toMatch(/^req_/);

    const adminList = await request(server)
      .get('/api/v1/admin/inquiries?grievanceCategory=DATA_PRIVACY&limit=100')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(adminList.status).toBe(200);
    expect(adminList.body.meta.total).toBeGreaterThanOrEqual(1);
    const listed = adminList.body.data.find(
      (item: { id: string }) => item.id === created.body.id,
    );
    expect(listed).toMatchObject({
      grievanceCategory: 'DATA_PRIVACY',
      grievanceTicketCode: created.body.grievanceTicketCode,
      grievanceSlaDueAt: created.body.grievanceSlaDueAt,
    });
    expect(
      adminList.body.data.every(
        (item: { grievanceCategory: string | null }) =>
          item.grievanceCategory === 'DATA_PRIVACY',
      ),
    ).toBe(true);

    const updated = await request(server)
      .patch(`/api/v1/admin/inquiries/${created.body.id}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ status: 'CONTACTED' });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      id: created.body.id,
      status: 'CONTACTED',
      grievanceCategory: 'DATA_PRIVACY',
      grievanceTicketCode: created.body.grievanceTicketCode,
      grievanceSlaDueAt: created.body.grievanceSlaDueAt,
    });
  });

  it('withdraws buyer consent once, replays idempotently without UPDATE and denies cross-tenant or wrong-role callers', async () => {
    const leadId = SEED_IDS.leads.acceptedDirect;
    const consentId = SEED_IDS.buyerConsents.acceptedDirect;

    const unauth = await request(server).post(
      `/api/v1/partner/leads/${leadId}/consent/withdraw`,
    );
    expectErrorEnvelope(unauth, 401, 'UNAUTHORIZED');

    const wrongRole = await request(server)
      .post(`/api/v1/partner/leads/${leadId}/consent/withdraw`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({});
    expectErrorEnvelope(wrongRole, 403, 'FORBIDDEN_ROLE');

    const crossTenant = await request(server)
      .post(`/api/v1/partner/leads/${SEED_IDS.leads.submitted}/consent/withdraw`)
      .set('Authorization', `Bearer ${partnerBToken}`)
      .send({ reason: 'Foreign partner must not withdraw this consent.' });
    expectErrorEnvelope(crossTenant, 403, 'CROSS_TENANT_FORBIDDEN');
    const foreignConsent = await pool.query<{ withdrawn_at: Date | null }>(
      'SELECT withdrawn_at FROM buyer_consents WHERE id = $1',
      [SEED_IDS.buyerConsents.submitted],
    );
    expect(foreignConsent.rows[0].withdrawn_at).toBeNull();

    const invalidId = await request(server)
      .post('/api/v1/partner/leads/not-a-uuid/consent/withdraw')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .send({});
    expectErrorEnvelope(invalidId, 404, 'NOT_FOUND');

    const missingLead = await request(server)
      .post('/api/v1/partner/leads/99999999-9999-4999-8999-999999999999/consent/withdraw')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .send({});
    expectErrorEnvelope(missingLead, 404, 'NOT_FOUND');

    const first = await request(server)
      .post(`/api/v1/partner/leads/${leadId}/consent/withdraw`)
      .set('Authorization', `Bearer ${partnerAToken}`)
      .send({ reason: '  Buyer requested privacy withdrawal.  ' });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      leadId,
      consentId,
      alreadyWithdrawn: false,
    });
    expect(new Date(first.body.withdrawnAt as string).toString()).not.toBe('Invalid Date');

    const consentAfterFirst = await pool.query<{ withdrawn_at: Date | null }>(
      'SELECT withdrawn_at FROM buyer_consents WHERE id = $1',
      [consentId],
    );
    expect(consentAfterFirst.rows[0].withdrawn_at).not.toBeNull();
    expect(consentAfterFirst.rows[0].withdrawn_at!.toISOString()).toBe(first.body.withdrawnAt);

    const firstAudit = await pool.query<{
      actor_user_id: string;
      actor_role: string;
      before_json: Record<string, unknown>;
      after_json: Record<string, unknown>;
    }>(
      `SELECT actor_user_id, actor_role, before_json, after_json
       FROM audit_logs
       WHERE action = 'CONSENT_WITHDRAWN' AND entity_id = $1
       ORDER BY id DESC
       LIMIT 1`,
      [consentId],
    );
    expect(firstAudit.rows).toHaveLength(1);
    expect(firstAudit.rows[0]).toMatchObject({
      actor_user_id: SEEDED.partnerA.id,
      actor_role: SEEDED.partnerA.role,
      before_json: { leadId, consentId, withdrawnAt: null },
      after_json: {
        leadId,
        consentId,
        withdrawnAt: first.body.withdrawnAt,
        reason: 'Buyer requested privacy withdrawal.',
        alreadyWithdrawn: false,
      },
    });

    // Repeating withdrawal must not issue a second UPDATE (DB trigger would reject it).
    const second = await request(server)
      .post(`/api/v1/partner/leads/${leadId}/consent/withdraw`)
      .set('Authorization', `Bearer ${partnerAToken}`)
      .send({ reason: 'Repeat click after network retry.' });
    expect(second.status).toBe(200);
    expect(second.body).toEqual({
      leadId,
      consentId,
      withdrawnAt: first.body.withdrawnAt,
      alreadyWithdrawn: true,
    });

    const consentAfterSecond = await pool.query<{ withdrawn_at: Date | null }>(
      'SELECT withdrawn_at FROM buyer_consents WHERE id = $1',
      [consentId],
    );
    expect(consentAfterSecond.rows[0].withdrawn_at!.toISOString()).toBe(first.body.withdrawnAt);

    const withdrawAuditCount = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM audit_logs
       WHERE action = 'CONSENT_WITHDRAWN' AND entity_id = $1`,
      [consentId],
    );
    expect(withdrawAuditCount.rows[0].count).toBe(1);
    const replayAudit = await pool.query<{
      actor_user_id: string;
      actor_role: string;
      before_json: Record<string, unknown>;
      after_json: Record<string, unknown>;
    }>(
      `SELECT actor_user_id, actor_role, before_json, after_json
       FROM audit_logs
       WHERE action = 'CONSENT_WITHDRAWAL_REPLAYED' AND entity_id = $1
       ORDER BY id DESC
       LIMIT 1`,
      [consentId],
    );
    expect(replayAudit.rows).toHaveLength(1);
    expect(replayAudit.rows[0]).toMatchObject({
      actor_user_id: SEEDED.partnerA.id,
      actor_role: SEEDED.partnerA.role,
      before_json: { alreadyWithdrawn: true, withdrawnAt: first.body.withdrawnAt },
      after_json: {
        alreadyWithdrawn: true,
        reason: 'Repeat click after network retry.',
        withdrawnAt: first.body.withdrawnAt,
      },
    });
  });

  it('runs the MFA/RBAC data-rights queue through PENDING -> IN_REVIEW -> COMPLETED and REJECTED while preserving protected records', async () => {
    const snapshotQuery = async () => {
      const [ledger, terms, history, consents, audits] = await Promise.all([
        pool.query(
          'SELECT * FROM commission_ledger_entries ORDER BY id',
        ),
        pool.query('SELECT * FROM lead_commercial_terms ORDER BY id'),
        pool.query('SELECT * FROM lead_status_history ORDER BY id'),
        pool.query('SELECT * FROM buyer_consents ORDER BY id'),
        pool.query<{ id: string }>('SELECT id::text AS id FROM audit_logs ORDER BY id'),
      ]);
      return {
        ledger: ledger.rows,
        terms: terms.rows,
        history: history.rows,
        consents: consents.rows,
        auditIds: audits.rows.map((row) => row.id),
      };
    };

    const before = await snapshotQuery();
    expect(before.ledger.length).toBeGreaterThan(0);
    expect(before.auditIds.length).toBeGreaterThan(0);

    const createRequest1 = await request(server)
      .post('/api/v1/partner/data-rights-requests')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .send({
        requestType: 'ERASURE',
        leadId: SEED_IDS.leads.acceptedDirect,
        notes: 'Please erase non-statutory contact details tied to this lead.',
      });
    expect(createRequest1.status).toBe(201);
    expect(createRequest1.body).toMatchObject({
      requesterUserId: SEEDED.partnerA.id,
      requesterFullName: SEEDED.partnerA.fullName,
      requesterEmail: SEEDED.partnerA.email,
      leadId: SEED_IDS.leads.acceptedDirect,
      leadCode: 'SEED-L-0002',
      requestType: 'ERASURE',
      status: 'PENDING',
      notes: 'Please erase non-statutory contact details tied to this lead.',
      resolutionNotes: null,
      reviewedByUserId: null,
      reviewedAt: null,
    });
    expect(createRequest1.body.id).toMatch(UUID_RE);
    const request1Id = createRequest1.body.id as string;

    const createRequest2 = await request(server)
      .post('/api/v1/partner/data-rights-requests')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .send({
        requestType: 'CORRECTION',
        notes: 'Please correct the spelling of my full name on my profile.',
      });
    expect(createRequest2.status).toBe(201);
    expect(createRequest2.body).toMatchObject({
      requestType: 'CORRECTION',
      status: 'PENDING',
      leadId: null,
      leadCode: null,
    });
    const request2Id = createRequest2.body.id as string;

    const partnerBRequest = await request(server)
      .post('/api/v1/partner/data-rights-requests')
      .set('Authorization', `Bearer ${partnerBToken}`)
      .send({
        requestType: 'CONSENT_WITHDRAWAL',
        notes: 'Partner B privacy request for isolation checks.',
      });
    expect(partnerBRequest.status).toBe(201);
    const partnerBRequestId = partnerBRequest.body.id as string;

    const crossTenantCreate = await request(server)
      .post('/api/v1/partner/data-rights-requests')
      .set('Authorization', `Bearer ${partnerBToken}`)
      .send({
        requestType: 'ERASURE',
        leadId: SEED_IDS.leads.acceptedDirect,
        notes: 'Partner B cannot attach Partner A lead to its request.',
      });
    expectErrorEnvelope(crossTenantCreate, 403, 'CROSS_TENANT_FORBIDDEN');

    const missingLeadCreate = await request(server)
      .post('/api/v1/partner/data-rights-requests')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .send({
        requestType: 'ERASURE',
        leadId: '99999999-9999-4999-8999-999999999999',
        notes: 'Request referencing a lead that does not exist.',
      });
    expectErrorEnvelope(missingLeadCreate, 404, 'NOT_FOUND');

    const invalidNotes = await request(server)
      .post('/api/v1/partner/data-rights-requests')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .send({ requestType: 'CORRECTION', notes: 'no' });
    expectErrorEnvelope(invalidNotes, 400, 'VALIDATION_ERROR');

    const partnerAList = await request(server)
      .get('/api/v1/partner/data-rights-requests?status=PENDING&requestType=ERASURE&limit=100')
      .set('Authorization', `Bearer ${partnerAToken}`);
    expect(partnerAList.status).toBe(200);
    expect(partnerAList.body.data.map((item: { id: string }) => item.id)).toEqual([request1Id]);
    expect(partnerAList.body.meta.total).toBe(1);

    const partnerBList = await request(server)
      .get('/api/v1/partner/data-rights-requests?limit=100')
      .set('Authorization', `Bearer ${partnerBToken}`);
    expect(partnerBList.status).toBe(200);
    const partnerBIds = partnerBList.body.data.map((item: { id: string }) => item.id);
    expect(partnerBIds).toContain(partnerBRequestId);
    expect(partnerBIds).not.toContain(request1Id);
    expect(partnerBIds).not.toContain(request2Id);

    // Admin queue requires authentication, admin role and MFA.
    const unauthAdmin = await request(server).get('/api/v1/admin/data-rights-requests');
    expectErrorEnvelope(unauthAdmin, 401, 'UNAUTHORIZED');

    const partnerOnAdmin = await request(server)
      .get('/api/v1/admin/data-rights-requests')
      .set('Authorization', `Bearer ${partnerAToken}`);
    expectErrorEnvelope(partnerOnAdmin, 403, 'FORBIDDEN_ROLE');

    const builderOnAdmin = await request(server)
      .get('/api/v1/admin/data-rights-requests')
      .set('Authorization', `Bearer ${builderNcrToken}`);
    expectErrorEnvelope(builderOnAdmin, 403, 'FORBIDDEN_ROLE');

    const preMfaStart = await request(server)
      .post('/api/v1/auth/login')
      .send({ identifier: SEEDED.superAdmin.email, password: SEED_PASSWORD });
    expect(preMfaStart.status).toBe(200);
    const preMfa = await request(server)
      .get('/api/v1/admin/data-rights-requests')
      .set('Authorization', `Bearer ${preMfaStart.body.tempMfaToken}`);
    expectErrorEnvelope(preMfa, 401, 'MFA_REQUIRED');

    // OPS_ADMIN can list/filter/search and review the queue.
    const opsList = await request(server)
      .get(
        '/api/v1/admin/data-rights-requests?status=PENDING&requestType=ERASURE&search=non-statutory',
      )
      .set('Authorization', `Bearer ${opsAdminToken}`);
    expect(opsList.status).toBe(200);
    expect(opsList.body.data.map((item: { id: string }) => item.id)).toEqual([request1Id]);

    const directComplete = await request(server)
      .patch(`/api/v1/admin/data-rights-requests/${request1Id}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ status: 'COMPLETED' });
    expectErrorEnvelope(directComplete, 409, 'INVALID_STATE_TRANSITION');

    const rejectWithoutNotes = await request(server)
      .patch(`/api/v1/admin/data-rights-requests/${request2Id}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ status: 'REJECTED' });
    expectErrorEnvelope(rejectWithoutNotes, 400, 'VALIDATION_ERROR');

    const inReview = await request(server)
      .patch(`/api/v1/admin/data-rights-requests/${request1Id}`)
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({ status: 'IN_REVIEW' });
    expect(inReview.status).toBe(200);
    expect(inReview.body).toMatchObject({
      id: request1Id,
      status: 'IN_REVIEW',
      reviewedByUserId: SEEDED.opsAdmin.id,
      resolutionNotes: null,
    });
    expect(typeof inReview.body.reviewedAt).toBe('string');

    const completed = await request(server)
      .patch(`/api/v1/admin/data-rights-requests/${request1Id}`)
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({
        status: 'COMPLETED',
        resolutionNotes:
          'Erased non-retained contact fields; statutory ledger, commercial terms and audit rows retained.',
      });
    expect(completed.status).toBe(200);
    expect(completed.body).toMatchObject({
      id: request1Id,
      status: 'COMPLETED',
      reviewedByUserId: SEEDED.opsAdmin.id,
      resolutionNotes:
        'Erased non-retained contact fields; statutory ledger, commercial terms and audit rows retained.',
    });

    const terminal = await request(server)
      .patch(`/api/v1/admin/data-rights-requests/${request1Id}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ status: 'REJECTED', resolutionNotes: 'Cannot reopen a completed request.' });
    expectErrorEnvelope(terminal, 409, 'INVALID_STATE_TRANSITION');

    const rejected = await request(server)
      .patch(`/api/v1/admin/data-rights-requests/${request2Id}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        status: 'REJECTED',
        resolutionNotes: 'Unable to verify requester identity; please resubmit with registered email.',
      });
    expect(rejected.status).toBe(200);
    expect(rejected.body).toMatchObject({
      id: request2Id,
      status: 'REJECTED',
      reviewedByUserId: SEEDED.superAdmin.id,
      resolutionNotes:
        'Unable to verify requester identity; please resubmit with registered email.',
    });

    const dbRequest1 = await pool.query<{
      status: string;
      reviewed_by_user_id: string;
      resolution_notes: string | null;
    }>(
      `SELECT status, reviewed_by_user_id, resolution_notes
       FROM data_rights_requests WHERE id = $1`,
      [request1Id],
    );
    expect(dbRequest1.rows[0]).toEqual({
      status: 'COMPLETED',
      reviewed_by_user_id: SEEDED.opsAdmin.id,
      resolution_notes:
        'Erased non-retained contact fields; statutory ledger, commercial terms and audit rows retained.',
    });

    const partnerAAfter = await request(server)
      .get('/api/v1/partner/data-rights-requests?limit=100')
      .set('Authorization', `Bearer ${partnerAToken}`);
    expect(partnerAAfter.status).toBe(200);
    expect(partnerAAfter.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: request1Id,
          status: 'COMPLETED',
          resolutionNotes:
            'Erased non-retained contact fields; statutory ledger, commercial terms and audit rows retained.',
        }),
        expect.objectContaining({
          id: request2Id,
          status: 'REJECTED',
          resolutionNotes:
            'Unable to verify requester identity; please resubmit with registered email.',
        }),
      ]),
    );

    const createdAudit = await pool.query<AuditRow>(
      `SELECT action, actor_user_id, actor_role, entity_id, before_json, after_json, request_id
       FROM audit_logs
       WHERE action = 'DATA_RIGHTS_REQUEST_CREATED' AND entity_id = $1
       ORDER BY id DESC LIMIT 1`,
      [request1Id],
    );
    expect(createdAudit.rows).toHaveLength(1);
    expect(createdAudit.rows[0]).toMatchObject({
      actor_user_id: SEEDED.partnerA.id,
      actor_role: SEEDED.partnerA.role,
      before_json: null,
      after_json: {
        dataRightsRequestId: request1Id,
        requesterUserId: SEEDED.partnerA.id,
        requesterRole: SEEDED.partnerA.role,
        leadId: SEED_IDS.leads.acceptedDirect,
        requestType: 'ERASURE',
        status: 'PENDING',
      },
    });
    expect(createdAudit.rows[0].request_id).toMatch(/^req_/);

    const reviewAudits = await pool.query<AuditRow>(
      `SELECT action, actor_user_id, actor_role, entity_id, before_json, after_json, request_id
       FROM audit_logs
       WHERE action = 'DATA_RIGHTS_REQUEST_UPDATED' AND entity_id = $1
       ORDER BY id ASC`,
      [request1Id],
    );
    expect(reviewAudits.rows).toHaveLength(2);
    expect(reviewAudits.rows[0]).toMatchObject({
      actor_user_id: SEEDED.opsAdmin.id,
      actor_role: SEEDED.opsAdmin.role,
      before_json: { status: 'PENDING' },
      after_json: {
        dataRightsRequestId: request1Id,
        previousStatus: 'PENDING',
        newStatus: 'IN_REVIEW',
        reviewedByUserId: SEEDED.opsAdmin.id,
      },
    });
    expect(reviewAudits.rows[1]).toMatchObject({
      actor_user_id: SEEDED.opsAdmin.id,
      actor_role: SEEDED.opsAdmin.role,
      before_json: { status: 'IN_REVIEW' },
      after_json: {
        dataRightsRequestId: request1Id,
        previousStatus: 'IN_REVIEW',
        newStatus: 'COMPLETED',
        resolutionNotes:
          'Erased non-retained contact fields; statutory ledger, commercial terms and audit rows retained.',
        reviewedByUserId: SEEDED.opsAdmin.id,
      },
    });
    expect(reviewAudits.rows.every((row) => /^req_/.test(row.request_id ?? ''))).toBe(true);

    const rejectAudit = await pool.query<AuditRow>(
      `SELECT action, actor_user_id, actor_role, entity_id, before_json, after_json, request_id
       FROM audit_logs
       WHERE action = 'DATA_RIGHTS_REQUEST_UPDATED' AND entity_id = $1
       ORDER BY id DESC LIMIT 1`,
      [request2Id],
    );
    expect(rejectAudit.rows).toHaveLength(1);
    expect(rejectAudit.rows[0]).toMatchObject({
      actor_user_id: SEEDED.superAdmin.id,
      actor_role: SEEDED.superAdmin.role,
      before_json: { status: 'PENDING' },
      after_json: {
        previousStatus: 'PENDING',
        newStatus: 'REJECTED',
        reviewedByUserId: SEEDED.superAdmin.id,
      },
    });

    // Data-rights rows can never be hard-deleted.
    await expectPgImmutableFailure(
      pool,
      'DELETE FROM data_rights_requests WHERE id = $1',
      [request1Id],
    );

    // Protected append-only/immutable records are byte-for-byte preserved.
    const after = await snapshotQuery();
    expect(after.ledger).toEqual(before.ledger);
    expect(after.terms).toEqual(before.terms);
    expect(after.history).toEqual(before.history);
    expect(after.consents).toEqual(before.consents);
    const preservedAudits = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM audit_logs WHERE id::text = ANY($1::text[])',
      [before.auditIds],
    );
    expect(preservedAudits.rows[0].count).toBe(before.auditIds.length);
    expect(after.auditIds.length).toBeGreaterThan(before.auditIds.length);
  });

  it('protects Admin/Ops CSV exports with MFA/RBAC, formula-injection escaping, date filtering and audit logs', async () => {
    const formulaPartnerName = '=HYPERLINK("http://evil.example","Partner B")';
    const formulaReason = '=HYPERLINK("http://evil.example","click")';
    const escapedFormulaPartnerName =
      `"'=HYPERLINK(""http://evil.example"",""Partner B"")"`;
    const escapedFormulaReason = `"'=HYPERLINK(""http://evil.example"",""click"")"`;

    const renamed = await request(server)
      .patch('/api/v1/partner/profile')
      .set('Authorization', `Bearer ${partnerBToken}`)
      .send({ fullName: formulaPartnerName });
    expect(renamed.status).toBe(200);

    const formulaEntry = await request(server)
      .post('/api/v1/admin/ledger/entries')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        bookingId: SEED_IDS.bookings.showcase,
        entryType: 'ADJUSTMENT',
        amountPaise: '-101',
        reason: formulaReason,
        idempotencyKey: 'e2e:formula-injection:adjustment',
      });
    expect(formulaEntry.status).toBe(201);

    // RBAC and MFA denial on admin CSV exports.
    const unauth = await request(server).get('/api/v1/admin/ledger/export.csv');
    expectErrorEnvelope(unauth, 401, 'UNAUTHORIZED');

    const partnerOnAdminExport = await request(server)
      .get('/api/v1/admin/ledger/export.csv')
      .set('Authorization', `Bearer ${partnerAToken}`);
    expectErrorEnvelope(partnerOnAdminExport, 403, 'FORBIDDEN_ROLE');

    const builderOnAdminExport = await request(server)
      .get('/api/v1/admin/bookings/export.csv')
      .set('Authorization', `Bearer ${builderNcrToken}`);
    expectErrorEnvelope(builderOnAdminExport, 403, 'FORBIDDEN_ROLE');

    const preMfaStart = await request(server)
      .post('/api/v1/auth/login')
      .send({ identifier: SEEDED.superAdmin.email, password: SEED_PASSWORD });
    expect(preMfaStart.status).toBe(200);
    const preMfa = await request(server)
      .get('/api/v1/admin/ledger/export.csv')
      .set('Authorization', `Bearer ${preMfaStart.body.tempMfaToken}`);
    expectErrorEnvelope(preMfa, 401, 'MFA_REQUIRED');

    const quarter = currentQuarterRange();

    // Default admin ledger/GST export uses the current UTC quarter.
    const ledgerDefault = await request(server)
      .get('/api/v1/admin/ledger/export.csv')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(ledgerDefault.status).toBe(200);
    expect(ledgerDefault.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(ledgerDefault.headers['x-content-type-options']).toBe('nosniff');
    expect(ledgerDefault.headers['content-disposition']).toBe(
      `attachment; filename="dealkarta-ledger-gst-summary-${quarter.from}-to-${quarter.to}.csv"`,
    );
    expect(ledgerDefault.text.startsWith(
      'Partner User ID,Partner Name,Partner Email,Agency ID,Agency Legal Name,Agency GSTIN,Entry Count,Received From Builder (INR),Received From Builder (Paise),TDS Deduction (INR),TDS Deduction (Paise),GST Component (INR),GST Component (Paise),Paid To Partner (INR),Paid To Partner (Paise),Net Ledger Movement (INR),Net Ledger Movement (Paise)\r\n',
    )).toBe(true);
    const ledgerDefaultAudit = await latestAudit(pool, 'ADMIN_LEDGER_GST_EXPORTED');
    expect(ledgerDefaultAudit.actor_user_id).toBe(SEEDED.superAdmin.id);
    expect(ledgerDefaultAudit.actor_role).toBe('SUPER_ADMIN');
    expect(ledgerDefaultAudit.after_json).toMatchObject({
      exportType: 'ADMIN_LEDGER_GST_SUMMARY',
      actorUserId: SEEDED.superAdmin.id,
      actorRole: 'SUPER_ADMIN',
      filter: { from: quarter.from, to: quarter.to },
      rowCount: expect.any(Number),
      requestId: expect.any(String),
    });
    expect(ledgerDefaultAudit.request_id).toMatch(/^req_/);
    expect(ledgerDefaultAudit.after_json?.requestId).toBe(ledgerDefaultAudit.request_id);

    // Explicit date range includes formula-escaped partner names.
    const ledgerAll = await request(server)
      .get('/api/v1/admin/ledger/export.csv?from=2000-01-01&to=2099-12-31')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(ledgerAll.status).toBe(200);
    expect(ledgerAll.headers['content-disposition']).toBe(
      'attachment; filename="dealkarta-ledger-gst-summary-2000-01-01-to-2099-12-31.csv"',
    );
    expect(ledgerAll.text).toContain(escapedFormulaPartnerName);
    expect(ledgerAll.text).not.toMatch(/(^|\r\n)=HYPERLINK/);
    const ledgerAllAudit = await latestAudit(pool, 'ADMIN_LEDGER_GST_EXPORTED');
    expect(ledgerAllAudit.after_json).toMatchObject({
      filter: { from: '2000-01-01', to: '2099-12-31' },
      rowCount: expect.any(Number),
    });
    expect(Number(ledgerAllAudit.after_json?.rowCount)).toBeGreaterThan(0);

    // Empty date range yields only the header and logs rowCount 0.
    const ledgerEmpty = await request(server)
      .get('/api/v1/admin/ledger/export.csv?from=2000-01-01&to=2000-01-02')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(ledgerEmpty.status).toBe(200);
    expect(ledgerEmpty.text.split('\r\n').filter(Boolean)).toHaveLength(1);
    const ledgerEmptyAudit = await latestAudit(pool, 'ADMIN_LEDGER_GST_EXPORTED');
    expect(ledgerEmptyAudit.after_json).toMatchObject({
      filter: { from: '2000-01-01', to: '2000-01-02' },
      rowCount: 0,
    });

    const invalidDate = await request(server)
      .get('/api/v1/admin/ledger/export.csv?from=2026-02-30')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expectErrorEnvelope(invalidDate, 400, 'VALIDATION_ERROR');

    const invertedRange = await request(server)
      .get('/api/v1/admin/bookings/export.csv?from=2026-12-31&to=2026-01-01')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expectErrorEnvelope(invertedRange, 400, 'VALIDATION_ERROR');

    // OPS_ADMIN can run the booking transaction export; default range is the current quarter.
    const bookingsDefault = await request(server)
      .get('/api/v1/admin/bookings/export.csv')
      .set('Authorization', `Bearer ${opsAdminToken}`);
    expect(bookingsDefault.status).toBe(200);
    expect(bookingsDefault.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(bookingsDefault.headers['x-content-type-options']).toBe('nosniff');
    expect(bookingsDefault.headers['content-disposition']).toBe(
      `attachment; filename="dealkarta-agency-booking-transactions-${quarter.from}-to-${quarter.to}.csv"`,
    );
    expect(bookingsDefault.text.startsWith(
      'Booking ID,Booking Code,Lead Code,Booking Date,Booking Status,Unit Identifier,Project Title,Builder Brand Name,Builder Legal Name,Partner User ID,Partner Name,Partner Email,Agency ID,Agency Legal Name,Agency GSTIN,Commission Route,Locked Partner Tier,Locked Builder Commission (bps),Locked Platform Retention (bps),Sale Value (INR),Sale Value (Paise),Booking Amount (INR),Booking Amount (Paise),Gross Commission (INR),Gross Commission (Paise),Platform Share (INR),Platform Share (Paise),Partner Gross Share (INR),Partner Gross Share (Paise),Created At,Verified At,Cancelled At,Cancellation Reason\r\n',
    )).toBe(true);
    const bookingsDefaultAudit = await latestAudit(
      pool,
      'ADMIN_BOOKING_TRANSACTIONS_EXPORTED',
    );
    expect(bookingsDefaultAudit.actor_user_id).toBe(SEEDED.opsAdmin.id);
    expect(bookingsDefaultAudit.actor_role).toBe('OPS_ADMIN');
    expect(bookingsDefaultAudit.after_json).toMatchObject({
      exportType: 'ADMIN_AGENCY_PARTNER_BOOKING_TRANSACTIONS',
      actorUserId: SEEDED.opsAdmin.id,
      actorRole: 'OPS_ADMIN',
      filter: { from: quarter.from, to: quarter.to },
      rowCount: expect.any(Number),
      requestId: expect.any(String),
    });
    expect(bookingsDefaultAudit.after_json?.requestId).toBe(bookingsDefaultAudit.request_id);

    const bookingDateRow = await pool.query<{ day: string }>(
      `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day
       FROM bookings WHERE id = $1`,
      [SEED_IDS.bookings.showcase],
    );
    const bookingDay = bookingDateRow.rows[0].day;
    const bookingsOnDate = await request(server)
      .get(`/api/v1/admin/bookings/export.csv?from=${bookingDay}&to=${bookingDay}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(bookingsOnDate.status).toBe(200);
    expect(bookingsOnDate.headers['content-disposition']).toBe(
      `attachment; filename="dealkarta-agency-booking-transactions-${bookingDay}-to-${bookingDay}.csv"`,
    );
    expect(bookingsOnDate.text).toContain('SEED-B-0001');
    expect(bookingsOnDate.text).toContain(escapedFormulaPartnerName);
    expect(bookingsOnDate.text).not.toMatch(/(^|\r\n)=HYPERLINK/);
    const bookingsOnDateLines = bookingsOnDate.text.split('\r\n').filter(Boolean);
    expect(bookingsOnDateLines.length).toBeGreaterThan(1);
    const bookingsOnDateAudit = await latestAudit(
      pool,
      'ADMIN_BOOKING_TRANSACTIONS_EXPORTED',
    );
    expect(bookingsOnDateAudit.after_json).toMatchObject({
      filter: { from: bookingDay, to: bookingDay },
      rowCount: bookingsOnDateLines.length - 1,
    });

    const bookingsEmpty = await request(server)
      .get('/api/v1/admin/bookings/export.csv?from=2000-01-01&to=2000-01-02')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(bookingsEmpty.status).toBe(200);
    expect(bookingsEmpty.text.split('\r\n').filter(Boolean)).toHaveLength(1);
    const bookingsEmptyAudit = await latestAudit(
      pool,
      'ADMIN_BOOKING_TRANSACTIONS_EXPORTED',
    );
    expect(bookingsEmptyAudit.after_json).toMatchObject({
      filter: { from: '2000-01-01', to: '2000-01-02' },
      rowCount: 0,
    });

    // Partner ledger export keeps its existing contract while escaping formulas and auditing.
    const partnerCsv = await request(server)
      .get('/api/v1/partner/ledger/export.csv')
      .set('Authorization', `Bearer ${partnerBToken}`);
    expect(partnerCsv.status).toBe(200);
    expect(partnerCsv.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(partnerCsv.headers['x-content-type-options']).toBe('nosniff');
    expect(partnerCsv.headers['content-disposition']).toMatch(
      /^attachment; filename="dealkarta-commission-statement-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    expect(partnerCsv.text.startsWith(
      'Booking Code,Entry Type,Bucket,Amount (INR),Amount (Paise),Reason,Invoice Reference,Payment UTR Reference,Created At\r\n',
    )).toBe(true);
    expect(partnerCsv.text).toContain(escapedFormulaReason);
    expect(partnerCsv.text).not.toMatch(/(^|\r\n)=HYPERLINK/);
    const partnerLines = partnerCsv.text.split('\r\n').filter(Boolean);
    expect(partnerLines.length).toBeGreaterThan(1);
    const partnerAudit = await latestAudit(pool, 'PARTNER_LEDGER_EXPORTED');
    expect(partnerAudit.actor_user_id).toBe(SEEDED.partnerB.id);
    expect(partnerAudit.actor_role).toBe(SEEDED.partnerB.role);
    expect(partnerAudit.after_json).toMatchObject({
      exportType: 'PARTNER_COMMISSION_STATEMENT',
      actorUserId: SEEDED.partnerB.id,
      actorRole: SEEDED.partnerB.role,
      filter: { partnerUserId: SEEDED.partnerB.id, from: null, to: null },
      rowCount: partnerLines.length - 1,
      requestId: expect.any(String),
    });
    expect(partnerAudit.after_json?.requestId).toBe(partnerAudit.request_id);
  });
});
