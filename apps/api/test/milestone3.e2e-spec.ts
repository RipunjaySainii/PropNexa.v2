import { Pool } from 'pg';
import { generate } from 'otplib';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_IDS, SEED_PASSWORD, SEEDED } from '../src/db/seed-fixtures';
import { resetDatabase } from '../src/db/reset-db';
import { seedDatabase } from '../src/db/seed';
import { LeadExpiryService } from '../src/modules/leads/lead-expiry.service';
import { configureTestEnv } from './test-env';
import { createTestApp, type TestHarness } from './app-harness';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function expectErrorEnvelope(res: request.Response, status: number, code: string): void {
  expect(res.status).toBe(status);
  expect(res.body?.error?.code).toBe(code);
  expect(typeof res.body.error.message).toBe('string');
  expect(res.body.error.details).toBeTypeOf('object');
  expect(res.body.error.requestId).toMatch(/^req_[0-9a-f-]{36}$/);
}

describe('Milestone 3 — lead engine, consent OTP, snapshots, builder SLA and disputes (e2e)', () => {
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

  const issueConsent = async (params: {
    token: string;
    projectId: string;
    buyerPhone: string;
    normalizedPhone?: string;
    consentLanguage?: 'en' | 'hi';
  }) => {
    const res = await request(server)
      .post('/api/v1/partner/leads/consent-otp')
      .set('Authorization', `Bearer ${params.token}`)
      .send({
        projectId: params.projectId,
        buyerPhone: params.buyerPhone,
        consentLanguage: params.consentLanguage ?? 'en',
      });
    expect(res.status).toBe(200);
    expect(res.body.challengeId).toMatch(UUID_RE);
    expect(res.body.consentVersion).toBe('dpdp-v1.0');
    expect(res.body.expiresAt).toBeTruthy();
    expect(typeof res.body.purposeTextSnapshot).toBe('string');
    expect(res.body.purposeTextSnapshot.length).toBeGreaterThan(20);
    const code = harness.otp.latestCode(
      params.normalizedPhone ?? params.buyerPhone,
      'BUYER_CONSENT',
    );
    return {
      challengeId: res.body.challengeId as string,
      code,
      purposeTextSnapshot: res.body.purposeTextSnapshot as string,
    };
  };

  const submitLead = async (params: {
    token: string;
    projectId: string;
    buyerPhone: string;
    buyerFullName?: string;
    commissionRoute?: 'DIRECT' | 'PLATFORM';
    challengeId: string;
    otpCode: string;
    buyerEmail?: string;
    buyerNotes?: string;
  }) =>
    request(server)
      .post('/api/v1/partner/leads')
      .set('Authorization', `Bearer ${params.token}`)
      .send({
        projectId: params.projectId,
        commissionRoute: params.commissionRoute ?? 'PLATFORM',
        buyerFullName: params.buyerFullName ?? 'E2E Buyer',
        buyerPhone: params.buyerPhone,
        ...(params.buyerEmail ? { buyerEmail: params.buyerEmail } : {}),
        ...(params.buyerNotes ? { buyerNotes: params.buyerNotes } : {}),
        consentChallengeId: params.challengeId,
        consentOtpCode: params.otpCode,
      });

  const registerLead = async (params: {
    token: string;
    projectId: string;
    buyerPhone: string;
    normalizedPhone?: string;
    buyerFullName?: string;
    commissionRoute?: 'DIRECT' | 'PLATFORM';
  }) => {
    const consent = await issueConsent({
      token: params.token,
      projectId: params.projectId,
      buyerPhone: params.buyerPhone,
      normalizedPhone: params.normalizedPhone,
    });
    const res = await submitLead({
      token: params.token,
      projectId: params.projectId,
      buyerPhone: params.buyerPhone,
      buyerFullName: params.buyerFullName,
      commissionRoute: params.commissionRoute,
      challengeId: consent.challengeId,
      otpCode: consent.code,
    });
    return { res, consent };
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
    const testUrl = configureTestEnv();
    await resetDatabase(testUrl);
    await seedDatabase(testUrl, { print: false });
  });

  it('registers a consented lead atomically under the 350 bps mandate and keeps its snapshot immutable after a 450 bps version is published', async () => {
    const partnerToken = await login(SEEDED.partnerA.email);
    const partnerBToken = await login(SEEDED.partnerB.email);
    const partnerCToken = await login(SEEDED.partnerC.email);
    const builderGujToken = await login(SEEDED.builderGujUser.email);
    const adminToken = await loginAdmin();

    // Pending-KYC partner cannot send buyer consent OTPs.
    const kycBlocked = await request(server)
      .post('/api/v1/partner/leads/consent-otp')
      .set('Authorization', `Bearer ${partnerCToken}`)
      .send({
        projectId: SEED_IDS.projects.ahmedabadVillas,
        buyerPhone: '+919820000102',
        consentLanguage: 'en',
      });
    expectErrorEnvelope(kycBlocked, 403, 'PARTNER_KYC_REQUIRED');

    // Formatted phone input is normalized to E.164 for OTP matching, consent and snapshots.
    const { res: created, consent } = await registerLead({
      token: partnerToken,
      projectId: SEED_IDS.projects.ahmedabadVillas,
      buyerPhone: '9820000102',
      normalizedPhone: '+919820000102',
      buyerFullName: 'Snapshot Buyer',
      commissionRoute: 'PLATFORM',
    });
    expect(created.status).toBe(201);
    const lead = created.body;
    expect(lead.id).toMatch(UUID_RE);
    expect(lead.leadCode).toMatch(/^PNX-L-/);
    expect(lead.status).toBe('SUBMITTED');
    expect(lead.buyerPhoneE164).toBe('+919820000102');
    expect(lead.projectId).toBe(SEED_IDS.projects.ahmedabadVillas);
    expect(lead.builderId).toBe(SEED_IDS.builders.gujarat);
    expect(lead.partnerUserId).toBe(SEEDED.partnerA.id);
    expect(lead.commissionRoute).toBe('PLATFORM');
    expect(lead.isSameBuilderExistingLead).toBe(false);
    expect(lead.builderRespondedAt).toBeNull();
    expect(lead.protectionExpiresAt).toBeNull();
    expect(new Date(lead.slaDueAt).getTime() - new Date(lead.submittedAt).getTime()).toBe(
      48 * 60 * 60 * 1000,
    );
    expect(lead.commercialTerms).toMatchObject({
      leadId: lead.id,
      mandateId: SEED_IDS.mandates.p4Platform,
      mandateVersionNumber: 1,
      commissionRoute: 'PLATFORM',
      builderCommissionBps: 350,
      basePlatformRetentionBps: 1000,
      tierDiscountsAllowed: true,
      qualifyingEventSnapshot: 'BOOKING_VERIFIED',
      paymentTimelineDays: 30,
      leadProtectionDays: 60,
      builderSlaHours: 48,
    });
    expect(lead.consent).toMatchObject({
      consentVersion: 'dpdp-v1.0',
      noticeLanguage: 'en',
      verifiedVia: 'OTP_SMS',
      withdrawnAt: null,
      purposeTextSnapshot: consent.purposeTextSnapshot,
    });
    expect(lead.consent.consentedAt).toBeTruthy();
    expect(lead.history).toHaveLength(1);
    expect(lead.history[0]).toMatchObject({
      fromStatus: null,
      toStatus: 'SUBMITTED',
      actorUserId: SEEDED.partnerA.id,
      actorRole: SEEDED.partnerA.role,
    });
    expect(JSON.stringify(lead)).not.toContain('codeHash');

    // Consent proof, terms snapshot, history, verified OTP and audit log were persisted together.
    const challengeRow = await pool.query<{ verified_at: Date | null; phone_e164: string }>(
      `SELECT verified_at, phone_e164 FROM otp_challenges WHERE id = $1`,
      [consent.challengeId],
    );
    expect(challengeRow.rows[0].verified_at).not.toBeNull();
    expect(challengeRow.rows[0].phone_e164).toBe('+919820000102');

    const consentRow = await pool.query<{ lead_id: string; consent_version: string }>(
      `SELECT lead_id, consent_version FROM buyer_consents WHERE lead_id = $1`,
      [lead.id],
    );
    expect(consentRow.rows).toEqual([{ lead_id: lead.id, consent_version: 'dpdp-v1.0' }]);

    const termsRow = await pool.query<{ builder_commission_bps: number }>(
      `SELECT builder_commission_bps FROM lead_commercial_terms WHERE lead_id = $1`,
      [lead.id],
    );
    expect(termsRow.rows[0].builder_commission_bps).toBe(350);

    const auditRow = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM audit_logs WHERE entity_id = $1 AND action = 'LEAD_SUBMITTED'`,
      [lead.id],
    );
    expect(auditRow.rows[0].count).toBe(1);

    // Partner list/detail read own lead with snapshot and timeline.
    const list = await request(server)
      .get('/api/v1/partner/leads?status=SUBMITTED&search=Snapshot%20Buyer')
      .set('Authorization', `Bearer ${partnerToken}`);
    expect(list.status).toBe(200);
    expect(list.body.data.some((item: { id: string }) => item.id === lead.id)).toBe(true);
    expect(list.body.meta.total).toBeGreaterThanOrEqual(1);

    const detail = await request(server)
      .get(`/api/v1/partner/leads/${lead.id}`)
      .set('Authorization', `Bearer ${partnerToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.commercialTerms.builderCommissionBps).toBe(350);
    expect(detail.body.history).toHaveLength(1);

    // Cross-partner read blocked.
    const foreignPartner = await request(server)
      .get(`/api/v1/partner/leads/${lead.id}`)
      .set('Authorization', `Bearer ${partnerBToken}`);
    expectErrorEnvelope(foreignPartner, 403, 'CROSS_TENANT_FORBIDDEN');

    // Duplicate consent-OTP pre-check reveals only the generic duplicate flag.
    const duplicatePrecheck = await request(server)
      .post('/api/v1/partner/leads/consent-otp')
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({
        projectId: SEED_IDS.projects.ahmedabadVillas,
        buyerPhone: '+919820000102',
        consentLanguage: 'en',
      });
    expectErrorEnvelope(duplicatePrecheck, 409, 'DUPLICATE_ACTIVE_LEAD');
    expect(duplicatePrecheck.body.error.details).toEqual({ duplicateFound: true });
    // The duplicate pre-check never reveals the owning partner or lead identity.
    const duplicatePrecheckText = JSON.stringify(duplicatePrecheck.body);
    expect(duplicatePrecheckText).not.toContain(SEEDED.partnerA.fullName);
    expect(duplicatePrecheckText).not.toContain(SEEDED.partnerA.email);
    expect(duplicatePrecheckText).not.toContain(lead.leadCode);
    expect(duplicatePrecheckText).not.toContain(lead.id);

    // Builder is notified transactionally and can read the lead with consent proof.
    const notifications = await request(server)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${builderGujToken}`);
    expect(notifications.status).toBe(200);
    const leadNotification = notifications.body.data.find(
      (item: { templateKey: string; payload?: { leadId?: string } }) =>
        item.templateKey === 'LEAD_SUBMITTED' && item.payload?.leadId === lead.id,
    );
    expect(leadNotification).toBeTruthy();
    expect(leadNotification.status).toBe('SENT');
    expect(notifications.body.unreadCount).toBeGreaterThanOrEqual(1);

    const builderDetail = await request(server)
      .get(`/api/v1/builder/leads/${lead.id}`)
      .set('Authorization', `Bearer ${builderGujToken}`);
    expect(builderDetail.status).toBe(200);
    expect(builderDetail.body.consent).toMatchObject({
      consentVersion: 'dpdp-v1.0',
      verifiedVia: 'OTP_SMS',
    });
    expect(builderDetail.body.consent.consentedAt).toBeTruthy();
    expect(JSON.stringify(builderDetail.body)).not.toContain('codeHash');

    // Admin publishes a new 450 bps mandate version on the same project.
    const mandate = await request(server)
      .post(`/api/v1/admin/projects/${SEED_IDS.projects.ahmedabadVillas}/mandates`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        route: 'PLATFORM',
        builderCommissionBps: 450,
        basePlatformRetentionBps: 800,
        tierDiscountsAllowed: true,
        qualifyingEvent: 'BOOKING_VERIFIED',
        paymentTimelineDays: 45,
        deductionsNote: 'Milestone 3 version test',
        leadProtectionDays: 60,
        builderSlaHours: 48,
      });
    expect(mandate.status).toBe(201);
    expect(mandate.body.versionNumber).toBe(2);
    expect(mandate.body.builderCommissionBps).toBe(450);

    // Existing lead still reads 350 bps and v1 snapshot data.
    const afterPublish = await request(server)
      .get(`/api/v1/partner/leads/${lead.id}`)
      .set('Authorization', `Bearer ${partnerToken}`);
    expect(afterPublish.status).toBe(200);
    expect(afterPublish.body.commercialTerms.builderCommissionBps).toBe(350);
    expect(afterPublish.body.commercialTerms.mandateVersionNumber).toBe(1);
    expect(afterPublish.body.commercialTerms.mandateId).toBe(SEED_IDS.mandates.p4Platform);
    expect(afterPublish.body.commercialTerms.paymentTimelineDays).toBe(30);

    const adminLead = await request(server)
      .get(`/api/v1/admin/leads?search=${encodeURIComponent(lead.leadCode)}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminLead.status).toBe(200);
    expect(adminLead.body.data[0].id).toBe(lead.id);
    expect(adminLead.body.data[0].commercialTerms.builderCommissionBps).toBe(350);
    expect(adminLead.body.data[0].partnerEmail).toBe(SEEDED.partnerA.email);

    // Direct SQL mutation of the snapshot is rejected by the immutability trigger.
    await expect(
      pool.query(
        `UPDATE lead_commercial_terms SET builder_commission_bps = 999 WHERE lead_id = $1`,
        [lead.id],
      ),
    ).rejects.toMatchObject({ code: '55000' });

    // A new lead submitted after publishing snapshots the new 450 bps version.
    const { res: newLead } = await registerLead({
      token: partnerToken,
      projectId: SEED_IDS.projects.ahmedabadVillas,
      buyerPhone: '+919820000111',
      buyerFullName: 'New Version Buyer',
    });
    expect(newLead.status).toBe(201);
    expect(newLead.body.commercialTerms.builderCommissionBps).toBe(450);
    expect(newLead.body.commercialTerms.mandateVersionNumber).toBe(2);
    expect(newLead.body.commercialTerms.paymentTimelineDays).toBe(45);
  });

  it('allows exactly 1 of 5 concurrent lead registrations for the same buyer phone and project, returning 409 for the other 4', async () => {
    const partnerToken = await login(SEEDED.partnerA.email);
    const buyerPhone = '+919820000101';
    const projectId = SEED_IDS.projects.noidaCommercial;

    const challenges: Array<{ challengeId: string; code: string }> = [];
    for (let i = 0; i < 5; i += 1) {
      const consent = await issueConsent({
        token: partnerToken,
        projectId,
        buyerPhone,
      });
      challenges.push(consent);
    }

    const responses = await Promise.all(
      challenges.map((challenge, index) =>
        submitLead({
          token: partnerToken,
          projectId,
          buyerPhone,
          buyerFullName: `Concurrent Buyer ${index + 1}`,
          challengeId: challenge.challengeId,
          otpCode: challenge.code,
        }),
      ),
    );

    const success = responses.filter((res) => res.status === 201);
    const conflicts = responses.filter((res) => res.status === 409);
    expect(success).toHaveLength(1);
    expect(conflicts).toHaveLength(4);
    for (const conflict of conflicts) {
      expectErrorEnvelope(conflict, 409, 'DUPLICATE_ACTIVE_LEAD');
    }
    expect(success[0].body.status).toBe('SUBMITTED');

    const dbRows = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM leads
       WHERE project_id = $1
         AND buyer_phone_e164 = $2`,
      [projectId, buyerPhone],
    );
    expect(dbRows.rows[0].count).toBe(1);

    const activeRows = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM leads
       WHERE project_id = $1
         AND status IN ('SUBMITTED','ACCEPTED','SITE_VISIT','NEGOTIATION','BOOKED','DISPUTED')`,
      [projectId],
    );
    expect(activeRows.rows[0].count).toBeGreaterThanOrEqual(1);
  });

  it('flags cross-project same-builder leads as soft warnings without blocking submission', async () => {
    const partnerToken = await login(SEEDED.partnerA.email);
    const buyerPhone = '+919820000103';

    const { res: first } = await registerLead({
      token: partnerToken,
      projectId: SEED_IDS.projects.gurugramResidential,
      buyerPhone,
      buyerFullName: 'Cross Project Buyer',
    });
    expect(first.status).toBe(201);
    expect(first.body.builderId).toBe(SEED_IDS.builders.ncr);
    expect(first.body.isSameBuilderExistingLead).toBe(false);

    const { res: second } = await registerLead({
      token: partnerToken,
      projectId: SEED_IDS.projects.noidaCommercial,
      buyerPhone,
      buyerFullName: 'Cross Project Buyer',
    });
    expect(second.status).toBe(201);
    expect(second.body.id).not.toBe(first.body.id);
    expect(second.body.builderId).toBe(SEED_IDS.builders.ncr);
    expect(second.body.projectId).toBe(SEED_IDS.projects.noidaCommercial);
    expect(second.body.isSameBuilderExistingLead).toBe(true);

    const firstRefresh = await request(server)
      .get(`/api/v1/partner/leads/${first.body.id}`)
      .set('Authorization', `Bearer ${partnerToken}`);
    expect(firstRefresh.status).toBe(200);
    expect(firstRefresh.body.isSameBuilderExistingLead).toBe(false);

    const builderToken = await login(SEEDED.builderNcrUser.email);
    const inbox = await request(server)
      .get('/api/v1/builder/leads?search=Cross%20Project%20Buyer')
      .set('Authorization', `Bearer ${builderToken}`);
    expect(inbox.status).toBe(200);
    expect(inbox.body.data.map((item: { id: string }) => item.id).sort()).toEqual(
      [first.body.id, second.body.id].sort(),
    );
    const flagged = inbox.body.data.find(
      (item: { id: string }) => item.id === second.body.id,
    );
    expect(flagged.isSameBuilderExistingLead).toBe(true);
  });

  it('requires a rejection reason and frees the unique slot for re-submission after rejection', async () => {
    const partnerToken = await login(SEEDED.partnerA.email);
    const builderGujToken = await login(SEEDED.builderGujUser.email);
    const builderNcrToken = await login(SEEDED.builderNcrUser.email);
    const buyerPhone = '+919820000104';
    const projectId = SEED_IDS.projects.dholeraPlots;

    const { res: initial } = await registerLead({
      token: partnerToken,
      projectId,
      buyerPhone,
      buyerFullName: 'Rejection Buyer',
    });
    expect(initial.status).toBe(201);
    const firstLeadId = initial.body.id as string;

    // Duplicate pre-check blocked while active.
    const duplicate = await request(server)
      .post('/api/v1/partner/leads/consent-otp')
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({ projectId, buyerPhone, consentLanguage: 'en' });
    expectErrorEnvelope(duplicate, 409, 'DUPLICATE_ACTIVE_LEAD');

    // Mandatory non-empty rejection reason.
    const blankReason = await request(server)
      .post(`/api/v1/builder/leads/${firstLeadId}/reject`)
      .set('Authorization', `Bearer ${builderGujToken}`)
      .send({ reason: '   ' });
    expectErrorEnvelope(blankReason, 400, 'VALIDATION_ERROR');

    const missingReason = await request(server)
      .post(`/api/v1/builder/leads/${firstLeadId}/reject`)
      .set('Authorization', `Bearer ${builderGujToken}`)
      .send({});
    expectErrorEnvelope(missingReason, 400, 'VALIDATION_ERROR');

    // Wrong builder tenant cannot reject or read.
    const wrongBuilder = await request(server)
      .post(`/api/v1/builder/leads/${firstLeadId}/reject`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({ reason: 'Not my lead' });
    expectErrorEnvelope(wrongBuilder, 403, 'CROSS_TENANT_FORBIDDEN');

    const wrongBuilderRead = await request(server)
      .get(`/api/v1/builder/leads/${firstLeadId}`)
      .set('Authorization', `Bearer ${builderNcrToken}`);
    expectErrorEnvelope(wrongBuilderRead, 403, 'CROSS_TENANT_FORBIDDEN');

    // Proper rejection releases the partial unique index slot.
    const rejected = await request(server)
      .post(`/api/v1/builder/leads/${firstLeadId}/reject`)
      .set('Authorization', `Bearer ${builderGujToken}`)
      .send({ reason: 'Buyer requested not to be contacted' });
    expect(rejected.status).toBe(200);
    expect(rejected.body.status).toBe('REJECTED');
    expect(rejected.body.builderRejectionReason).toBe('Buyer requested not to be contacted');
    expect(rejected.body.builderRespondedAt).toBeTruthy();
    expect(rejected.body.protectionExpiresAt).toBeNull();
    expect(rejected.body.closedAt).toBeTruthy();
    expect(rejected.body.history.map((entry: { toStatus: string }) => entry.toStatus)).toEqual([
      'SUBMITTED',
      'REJECTED',
    ]);

    // Second rejection is an invalid state transition.
    const rejectAgain = await request(server)
      .post(`/api/v1/builder/leads/${firstLeadId}/reject`)
      .set('Authorization', `Bearer ${builderGujToken}`)
      .send({ reason: 'Duplicate action' });
    expectErrorEnvelope(rejectAgain, 409, 'INVALID_STATE_TRANSITION');

    const { res: resubmitted } = await registerLead({
      token: partnerToken,
      projectId,
      buyerPhone,
      buyerFullName: 'Rejection Buyer',
    });
    expect(resubmitted.status).toBe(201);
    expect(resubmitted.body.id).not.toBe(firstLeadId);
    expect(resubmitted.body.status).toBe('SUBMITTED');

    const oldLead = await request(server)
      .get(`/api/v1/partner/leads/${firstLeadId}`)
      .set('Authorization', `Bearer ${partnerToken}`);
    expect(oldLead.status).toBe(200);
    expect(oldLead.body.status).toBe('REJECTED');
  });

  it('enforces ACCEPTED -> SITE_VISIT -> NEGOTIATION milestone chain, builder scoping and dashboard metrics', async () => {
    const partnerToken = await login(SEEDED.partnerA.email);
    const builderNcrToken = await login(SEEDED.builderNcrUser.email);
    const builderGujToken = await login(SEEDED.builderGujUser.email);
    const buyerPhone = '+919820000105';

    const { res: created } = await registerLead({
      token: partnerToken,
      projectId: SEED_IDS.projects.gurugramResidential,
      buyerPhone,
      buyerFullName: 'Milestone Buyer',
    });
    expect(created.status).toBe(201);
    const leadId = created.body.id as string;

    // Other builder cannot accept.
    const wrongTenant = await request(server)
      .post(`/api/v1/builder/leads/${leadId}/accept`)
      .set('Authorization', `Bearer ${builderGujToken}`);
    expectErrorEnvelope(wrongTenant, 403, 'CROSS_TENANT_FORBIDDEN');

    // Cannot jump straight to NEGOTIATION before acceptance.
    const prematureMilestone = await request(server)
      .post(`/api/v1/builder/leads/${leadId}/milestone`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({ status: 'SITE_VISIT' });
    expectErrorEnvelope(prematureMilestone, 409, 'INVALID_STATE_TRANSITION');

    const accepted = await request(server)
      .post(`/api/v1/builder/leads/${leadId}/accept`)
      .set('Authorization', `Bearer ${builderNcrToken}`);
    expect(accepted.status).toBe(200);
    expect(accepted.body.status).toBe('ACCEPTED');
    expect(accepted.body.builderRespondedAt).toBeTruthy();
    expect(accepted.body.protectionExpiresAt).toBeTruthy();
    const protectionMs =
      new Date(accepted.body.protectionExpiresAt).getTime() -
      new Date(accepted.body.builderRespondedAt).getTime();
    expect(protectionMs).toBe(60 * 24 * 60 * 60 * 1000);

    // Accepting again is invalid.
    const acceptAgain = await request(server)
      .post(`/api/v1/builder/leads/${leadId}/accept`)
      .set('Authorization', `Bearer ${builderNcrToken}`);
    expectErrorEnvelope(acceptAgain, 409, 'INVALID_STATE_TRANSITION');

    // Skipping SITE_VISIT to NEGOTIATION is rejected.
    const skipSiteVisit = await request(server)
      .post(`/api/v1/builder/leads/${leadId}/milestone`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({ status: 'NEGOTIATION' });
    expectErrorEnvelope(skipSiteVisit, 409, 'INVALID_STATE_TRANSITION');

    const siteVisit = await request(server)
      .post(`/api/v1/builder/leads/${leadId}/milestone`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({ status: 'SITE_VISIT' });
    expect(siteVisit.status).toBe(200);
    expect(siteVisit.body.status).toBe('SITE_VISIT');

    const repeatSiteVisit = await request(server)
      .post(`/api/v1/builder/leads/${leadId}/milestone`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({ status: 'SITE_VISIT' });
    expectErrorEnvelope(repeatSiteVisit, 409, 'INVALID_STATE_TRANSITION');

    const negotiation = await request(server)
      .post(`/api/v1/builder/leads/${leadId}/milestone`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({ status: 'NEGOTIATION' });
    expect(negotiation.status).toBe(200);
    expect(negotiation.body.status).toBe('NEGOTIATION');
    expect(negotiation.body.history.map((entry: { toStatus: string }) => entry.toStatus)).toEqual([
      'SUBMITTED',
      'ACCEPTED',
      'SITE_VISIT',
      'NEGOTIATION',
    ]);

    const repeatNegotiation = await request(server)
      .post(`/api/v1/builder/leads/${leadId}/milestone`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({ status: 'NEGOTIATION' });
    expectErrorEnvelope(repeatNegotiation, 409, 'INVALID_STATE_TRANSITION');

    // Audit + immutable history rows recorded for each transition.
    const auditRows = await pool.query<{ action: string }>(
      `SELECT action FROM audit_logs WHERE entity_id = $1 ORDER BY id`,
      [leadId],
    );
    expect(auditRows.rows.map((row) => row.action)).toEqual(
      expect.arrayContaining(['LEAD_SUBMITTED', 'LEAD_ACCEPTED', 'LEAD_MILESTONE_UPDATED']),
    );
    const historyRow = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM lead_status_history WHERE lead_id = $1`,
      [leadId],
    );
    expect(historyRow.rows[0].count).toBe(4);

    // Builder inbox listing is strictly scoped by builder_members.builder_id.
    const ncrList = await request(server)
      .get('/api/v1/builder/leads?limit=100')
      .set('Authorization', `Bearer ${builderNcrToken}`);
    expect(ncrList.status).toBe(200);
    expect(ncrList.body.data.length).toBeGreaterThanOrEqual(1);
    for (const item of ncrList.body.data) {
      expect(item.builderId).toBe(SEED_IDS.builders.ncr);
    }
    expect(ncrList.body.data.some((item: { id: string }) => item.id === leadId)).toBe(true);

    const gujList = await request(server)
      .get('/api/v1/builder/leads?limit=100')
      .set('Authorization', `Bearer ${builderGujToken}`);
    expect(gujList.status).toBe(200);
    for (const item of gujList.body.data) {
      expect(item.builderId).toBe(SEED_IDS.builders.gujarat);
    }
    expect(gujList.body.data.some((item: { id: string }) => item.id === leadId)).toBe(false);

    // Builder dashboard exposes real counts and SLA alerts.
    const dashboard = await request(server)
      .get('/api/v1/builder/dashboard')
      .set('Authorization', `Bearer ${builderNcrToken}`);
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.metrics).toMatchObject({
      pendingSlaLeads: expect.any(Number),
      overdueSlaLeads: expect.any(Number),
      acceptedLeads: expect.any(Number),
      siteVisitLeads: expect.any(Number),
      negotiationLeads: expect.any(Number),
      totalSiteVisits: expect.any(Number),
      bookingsAwaitingVerification: expect.any(Number),
    });
    expect(dashboard.body.metrics.negotiationLeads).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(dashboard.body.slaAlerts)).toBe(true);
    for (const alert of dashboard.body.slaAlerts) {
      expect(alert.leadId).toMatch(UUID_RE);
      expect(alert.leadCode).toMatch(/^(PNX|SEED)-L-/);
    }

    // Partner gets in-app notifications from accept + milestones and can mark one read.
    const partnerNotifications = await request(server)
      .get('/api/v1/notifications?limit=100')
      .set('Authorization', `Bearer ${partnerToken}`);
    expect(partnerNotifications.status).toBe(200);
    const templates = partnerNotifications.body.data.map(
      (item: { templateKey: string }) => item.templateKey,
    );
    expect(templates).toEqual(
      expect.arrayContaining(['LEAD_ACCEPTED', 'LEAD_MILESTONE_UPDATED']),
    );
    const milestoneNotification = partnerNotifications.body.data.find(
      (item: { templateKey: string; payload?: { leadId?: string } }) =>
        item.templateKey === 'LEAD_MILESTONE_UPDATED' && item.payload?.leadId === leadId,
    );
    expect(milestoneNotification).toBeTruthy();
    // Another user cannot mark this partner's notification as read.
    const crossUserRead = await request(server)
      .post(`/api/v1/notifications/${milestoneNotification.id}/read`)
      .set('Authorization', `Bearer ${builderGujToken}`);
    expectErrorEnvelope(crossUserRead, 404, 'NOT_FOUND');
    const beforeUnread = partnerNotifications.body.unreadCount as number;
    const read = await request(server)
      .post(`/api/v1/notifications/${milestoneNotification.id}/read`)
      .set('Authorization', `Bearer ${partnerToken}`);
    expect(read.status).toBe(200);
    expect(read.body.readAt).toBeTruthy();
    expect(read.body.status).toBe('READ');
    const afterNotifications = await request(server)
      .get('/api/v1/notifications?limit=100')
      .set('Authorization', `Bearer ${partnerToken}`);
    expect(afterNotifications.body.unreadCount).toBe(beforeUnread - 1);
  });

  it('rejects wrong consent OTP attempts, enforces attempt limits and persists failed-attempt counts', async () => {
    const partnerToken = await login(SEEDED.partnerA.email);
    const buyerPhone = '+919820000109';
    const projectId = SEED_IDS.projects.noidaCommercial;
    const consent = await issueConsent({ token: partnerToken, projectId, buyerPhone });
    const wrongCode = consent.code === '000000' ? '111111' : '000000';

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const res = await submitLead({
        token: partnerToken,
        projectId,
        buyerPhone,
        buyerFullName: 'Bad OTP Buyer',
        challengeId: consent.challengeId,
        otpCode: wrongCode,
      });
      expectErrorEnvelope(res, 400, 'CONSENT_OTP_INVALID');
    }

    const attemptsRow = await pool.query<{ attempts_count: number; verified_at: Date | null }>(
      `SELECT attempts_count, verified_at FROM otp_challenges WHERE id = $1`,
      [consent.challengeId],
    );
    expect(attemptsRow.rows[0].attempts_count).toBe(5);
    expect(attemptsRow.rows[0].verified_at).toBeNull();

    const locked = await submitLead({
      token: partnerToken,
      projectId,
      buyerPhone,
      buyerFullName: 'Bad OTP Buyer',
      challengeId: consent.challengeId,
      otpCode: consent.code,
    });
    expectErrorEnvelope(locked, 429, 'RATE_LIMITED');

    const leadsCount = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM leads WHERE buyer_phone_e164 = $1`,
      [buyerPhone],
    );
    expect(leadsCount.rows[0].count).toBe(0);

    // Hindi consent snapshot is persisted with the challenge and returned as purpose text.
    const hindiPhone = '+919820000112';
    const hindiConsent = await issueConsent({
      token: partnerToken,
      projectId,
      buyerPhone: hindiPhone,
      consentLanguage: 'hi',
    });
    expect(hindiConsent.purposeTextSnapshot).toContain('सहमति');
    const hindiLead = await submitLead({
      token: partnerToken,
      projectId,
      buyerPhone: hindiPhone,
      buyerFullName: 'Hindi Consent Buyer',
      challengeId: hindiConsent.challengeId,
      otpCode: hindiConsent.code,
    });
    expect(hindiLead.status).toBe(201);
    expect(hindiLead.body.consent.noticeLanguage).toBe('hi');
    expect(hindiLead.body.consent.purposeTextSnapshot).toBe(hindiConsent.purposeTextSnapshot);
  });

  it('expires SLA-breached submissions and lapsed protection windows idempotently via the expiry service', async () => {
    const partnerToken = await login(SEEDED.partnerA.email);
    const builderNcrToken = await login(SEEDED.builderNcrUser.email);

    // SLA expiry: SUBMITTED lead past sla_due_at.
    const { res: slaLead } = await registerLead({
      token: partnerToken,
      projectId: SEED_IDS.projects.gurugramResidential,
      buyerPhone: '+919820000107',
      buyerFullName: 'SLA Expiry Buyer',
    });
    expect(slaLead.status).toBe(201);
    await pool.query(
      `UPDATE leads SET sla_due_at = NOW() - INTERVAL '1 hour' WHERE id = $1`,
      [slaLead.body.id],
    );

    // Protection expiry: ACCEPTED lead with protection_expires_at in the past.
    const { res: protectionLead } = await registerLead({
      token: partnerToken,
      projectId: SEED_IDS.projects.gurugramResidential,
      buyerPhone: '+919820000108',
      buyerFullName: 'Protection Expiry Buyer',
    });
    expect(protectionLead.status).toBe(201);
    const accepted = await request(server)
      .post(`/api/v1/builder/leads/${protectionLead.body.id}/accept`)
      .set('Authorization', `Bearer ${builderNcrToken}`);
    expect(accepted.status).toBe(200);
    expect(accepted.body.status).toBe('ACCEPTED');
    await pool.query(
      `UPDATE leads
       SET protection_expires_at = NOW() - INTERVAL '1 hour'
       WHERE id = $1`,
      [protectionLead.body.id],
    );

    const expiryService = harness.app.get(LeadExpiryService);
    const firstRun = await expiryService.runOnce();
    expect(firstRun).toEqual({ slaExpired: 1, protectionExpired: 1 });

    const slaAfter = await request(server)
      .get(`/api/v1/partner/leads/${slaLead.body.id}`)
      .set('Authorization', `Bearer ${partnerToken}`);
    expect(slaAfter.status).toBe(200);
    expect(slaAfter.body.status).toBe('EXPIRED');
    expect(slaAfter.body.closedAt).toBeTruthy();
    expect(slaAfter.body.history.at(-1)).toMatchObject({
      fromStatus: 'SUBMITTED',
      toStatus: 'EXPIRED',
      reason: 'SLA_EXPIRED',
      actorRole: null,
    });

    const protectionAfter = await request(server)
      .get(`/api/v1/partner/leads/${protectionLead.body.id}`)
      .set('Authorization', `Bearer ${partnerToken}`);
    expect(protectionAfter.status).toBe(200);
    expect(protectionAfter.body.status).toBe('EXPIRED');
    expect(protectionAfter.body.closedAt).toBeTruthy();
    expect(protectionAfter.body.history.at(-1)).toMatchObject({
      fromStatus: 'ACCEPTED',
      toStatus: 'EXPIRED',
      reason: 'PROTECTION_EXPIRED',
    });

    const auditRows = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM audit_logs
       WHERE entity_id = $1 AND action = 'LEAD_EXPIRED'`,
      [slaLead.body.id],
    );
    expect(auditRows.rows[0].count).toBe(1);

    const secondRun = await expiryService.runOnce();
    expect(secondRun).toEqual({ slaExpired: 0, protectionExpired: 0 });

    // Expired slot is released for re-submission.
    const { res: resubmitted } = await registerLead({
      token: partnerToken,
      projectId: SEED_IDS.projects.gurugramResidential,
      buyerPhone: '+919820000107',
      buyerFullName: 'SLA Expiry Buyer',
    });
    expect(resubmitted.status).toBe(201);
    expect(resubmitted.body.id).not.toBe(slaLead.body.id);
  });

  it('supports partner disputes, admin resolution with lead outcome, tickets, admin override and tenant checks', async () => {
    const partnerToken = await login(SEEDED.partnerA.email);
    const partnerBToken = await login(SEEDED.partnerB.email);
    const adminToken = await loginAdmin();

    const { res: created } = await registerLead({
      token: partnerToken,
      projectId: SEED_IDS.projects.noidaCommercial,
      buyerPhone: '+919820000106',
      buyerFullName: 'Dispute Buyer',
    });
    expect(created.status).toBe(201);
    const leadId = created.body.id as string;

    // Partner B owns a competing lead on the same project.
    const { res: competingLead } = await registerLead({
      token: partnerBToken,
      projectId: SEED_IDS.projects.noidaCommercial,
      buyerPhone: '+919820000198',
      buyerFullName: 'Partner B Confidential Buyer',
    });
    expect(competingLead.status).toBe(201);
    const competingLeadId = competingLead.body.id as string;
    const competingLeadCode = competingLead.body.leadCode as string;

    // Partner B cannot dispute Partner A's lead.
    const crossDispute = await request(server)
      .post('/api/v1/partner/disputes')
      .set('Authorization', `Bearer ${partnerBToken}`)
      .send({
        leadId,
        category: 'DUPLICATE_OWNERSHIP',
        description: 'Attempting to open a dispute on another partner lead.',
      });
    expectErrorEnvelope(crossDispute, 403, 'CROSS_TENANT_FORBIDDEN');

    // Foreign evidence storage keys from another partner are rejected.
    const foreignEvidence = await request(server)
      .post('/api/v1/partner/disputes')
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({
        leadId,
        category: 'OTHER',
        description: 'Attempting to attach another partner storage key.',
        evidenceStorageKeys: [
          `users/${SEEDED.partnerB.id}/00000000-0000-4000-8000-000000000000.pdf`,
        ],
      });
    expectErrorEnvelope(foreignEvidence, 403, 'CROSS_TENANT_FORBIDDEN');
    expect(JSON.stringify(foreignEvidence.body)).not.toContain('00000000-0000-4000-8000-000000000000');

    const dispute = await request(server)
      .post('/api/v1/partner/disputes')
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({
        leadId,
        competingLeadId,
        category: 'REJECTION_APPEAL',
        description: 'Please review this lead ownership decision.',
      });
    expect(dispute.status).toBe(201);
    expect(dispute.body.disputeCode).toMatch(/^PNX-D-/);
    expect(dispute.body.status).toBe('OPEN');
    expect(dispute.body.leadStatus).toBe('DISPUTED');
    // Only the caller-supplied competing lead id is echoed — never the competing
    // partner's buyer PII, lead code or account details.
    expect(dispute.body.competingLeadId).toBe(competingLeadId);
    const disputeText = JSON.stringify(dispute.body);
    expect(disputeText).not.toContain('Partner B Confidential Buyer');
    expect(disputeText).not.toContain('+919820000198');
    expect(disputeText).not.toContain(competingLeadCode);
    expect(disputeText).not.toContain(SEEDED.partnerB.fullName);
    expect(disputeText).not.toContain(SEEDED.partnerB.email);
    const disputeId = dispute.body.id as string;

    // Lead transitioned to DISPUTED and history records the move.
    const disputedLead = await request(server)
      .get(`/api/v1/partner/leads/${leadId}`)
      .set('Authorization', `Bearer ${partnerToken}`);
    expect(disputedLead.status).toBe(200);
    expect(disputedLead.body.status).toBe('DISPUTED');
    expect(disputedLead.body.history.at(-1)).toMatchObject({
      fromStatus: 'SUBMITTED',
      toStatus: 'DISPUTED',
    });

    // Opening a second active dispute on the same lead is blocked.
    const duplicateDispute = await request(server)
      .post('/api/v1/partner/disputes')
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({
        leadId,
        category: 'OTHER',
        description: 'Second open dispute should not be allowed.',
      });
    expectErrorEnvelope(duplicateDispute, 409, 'INVALID_STATE_TRANSITION');

    const partnerDisputes = await request(server)
      .get('/api/v1/partner/disputes?status=OPEN')
      .set('Authorization', `Bearer ${partnerToken}`);
    expect(partnerDisputes.status).toBe(200);
    expect(
      partnerDisputes.body.data.some((item: { id: string }) => item.id === disputeId),
    ).toBe(true);
    const partnerDisputesText = JSON.stringify(partnerDisputes.body);
    expect(partnerDisputesText).not.toContain('Partner B Confidential Buyer');
    expect(partnerDisputesText).not.toContain('+919820000198');
    expect(partnerDisputesText).not.toContain(competingLeadCode);
    expect(partnerDisputesText).not.toContain(SEEDED.partnerB.fullName);
    expect(partnerDisputesText).not.toContain(SEEDED.partnerB.email);

    // Partner B cannot see Partner A's disputes.
    const partnerBDisputes = await request(server)
      .get('/api/v1/partner/disputes?limit=100')
      .set('Authorization', `Bearer ${partnerBToken}`);
    expect(partnerBDisputes.status).toBe(200);
    expect(
      partnerBDisputes.body.data.some((item: { id: string }) => item.id === disputeId),
    ).toBe(false);

    const adminDisputes = await request(server)
      .get('/api/v1/admin/disputes?status=OPEN')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDisputes.status).toBe(200);
    expect(
      adminDisputes.body.data.some((item: { id: string }) => item.id === disputeId),
    ).toBe(true);
    expect(
      adminDisputes.body.data.some(
        (item: { id: string }) => item.id === SEED_IDS.dispute,
      ),
    ).toBe(true);

    // Resolving a DISPUTED lead back to SUBMITTED is not a valid transition.
    const invalidSubmittedOutcome = await request(server)
      .post(`/api/v1/admin/disputes/${disputeId}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: 'RESOLVED_UPHELD',
        resolutionNote: 'Attempting to restore SUBMITTED',
        leadStatus: 'SUBMITTED',
      });
    expectErrorEnvelope(invalidSubmittedOutcome, 400, 'VALIDATION_ERROR');

    // Resolving a DISPUTED lead requires the resulting lead status.
    const missingLeadStatus = await request(server)
      .post(`/api/v1/admin/disputes/${disputeId}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'RESOLVED_UPHELD', resolutionNote: 'Missing lead outcome' });
    expectErrorEnvelope(missingLeadStatus, 400, 'VALIDATION_ERROR');

    const resolved = await request(server)
      .post(`/api/v1/admin/disputes/${disputeId}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: 'RESOLVED_OVERTURNED',
        resolutionNote: 'Lead rejected after duplicate ownership review.',
        leadStatus: 'REJECTED',
      });
    expect(resolved.status).toBe(200);
    expect(resolved.body.status).toBe('RESOLVED_OVERTURNED');
    expect(resolved.body.resolutionNote).toBe(
      'Lead rejected after duplicate ownership review.',
    );
    expect(resolved.body.resolvedAt).toBeTruthy();
    expect(resolved.body.assignedAdminId).toBe(SEEDED.superAdmin.id);
    expect(resolved.body.leadStatus).toBe('REJECTED');

    const leadAfterResolution = await request(server)
      .get(`/api/v1/admin/leads/${leadId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(leadAfterResolution.status).toBe(200);
    expect(leadAfterResolution.body.status).toBe('REJECTED');
    expect(leadAfterResolution.body.builderRejectionReason).toBe(
      'Lead rejected after duplicate ownership review.',
    );
    expect(leadAfterResolution.body.disputes.some((d: { id: string }) => d.id === disputeId)).toBe(
      true,
    );

    const resolveAgain = await request(server)
      .post(`/api/v1/admin/disputes/${disputeId}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'CLOSED', resolutionNote: 'Duplicate resolution attempt' });
    expectErrorEnvelope(resolveAgain, 409, 'INVALID_STATE_TRANSITION');

    // Partner support ticket creation and listing.
    const ticket = await request(server)
      .post('/api/v1/partner/tickets')
      .set('Authorization', `Bearer ${partnerToken}`)
      .send({
        subject: 'Need help with lead protection',
        category: 'LEADS',
        description: 'Please explain how the 60-day protection window works.',
      });
    expect(ticket.status).toBe(201);
    expect(ticket.body.ticketCode).toMatch(/^PNX-T-/);
    expect(ticket.body.status).toBe('OPEN');

    const tickets = await request(server)
      .get('/api/v1/partner/tickets')
      .set('Authorization', `Bearer ${partnerToken}`);
    expect(tickets.status).toBe(200);
    expect(tickets.body.data.some((item: { id: string }) => item.id === ticket.body.id)).toBe(
      true,
    );

    // Partner B sees none of Partner A's tickets.
    const otherTickets = await request(server)
      .get('/api/v1/partner/tickets')
      .set('Authorization', `Bearer ${partnerBToken}`);
    expect(otherTickets.status).toBe(200);
    expect(
      otherTickets.body.data.some((item: { id: string }) => item.id === ticket.body.id),
    ).toBe(false);

    // Admin override on a fresh SUBMITTED lead with mandatory reason + audit trail.
    const { res: overrideLead } = await registerLead({
      token: partnerToken,
      projectId: SEED_IDS.projects.gurugramResidential,
      buyerPhone: '+919820000113',
      buyerFullName: 'Admin Override Buyer',
    });
    expect(overrideLead.status).toBe(201);

    const missingReason = await request(server)
      .post(`/api/v1/admin/leads/${overrideLead.body.id}/override-status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'ACCEPTED' });
    expectErrorEnvelope(missingReason, 400, 'VALIDATION_ERROR');

    const overridden = await request(server)
      .post(`/api/v1/admin/leads/${overrideLead.body.id}/override-status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'ACCEPTED', reason: 'Operations verified buyer interest by phone' });
    expect(overridden.status).toBe(200);
    expect(overridden.body.status).toBe('ACCEPTED');
    expect(overridden.body.protectionExpiresAt).toBeTruthy();
    expect(overridden.body.history.at(-1)).toMatchObject({
      fromStatus: 'SUBMITTED',
      toStatus: 'ACCEPTED',
      actorUserId: SEEDED.superAdmin.id,
      reason: 'Operations verified buyer interest by phone',
    });

    const overrideAudit = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM audit_logs
       WHERE entity_id = $1 AND action = 'LEAD_ADMIN_OVERRIDE'`,
      [overrideLead.body.id],
    );
    expect(overrideAudit.rows[0].count).toBe(1);
  });
});
