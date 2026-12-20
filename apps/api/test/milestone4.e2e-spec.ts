import { Pool } from 'pg';
import { generate } from 'otplib';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_IDS, SEED_PASSWORD, SEEDED } from '../src/db/seed-fixtures';
import { resetDatabase } from '../src/db/reset-db';
import { seedDatabase } from '../src/db/seed';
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

describe('Milestone 4 - bookings, tier lock, append-only ledger and dashboards (e2e)', () => {
  let harness: TestHarness;
  let server: ReturnType<TestHarness['app']['getHttpServer']>;
  let pool: Pool;

  let adminToken: string;
  let partnerAToken: string;
  let partnerBToken: string;
  let builderNcrToken: string;
  let builderGujToken: string;

  let standardBookingId: string;
  let goldBookingId: string;
  let directBookingId: string;
  let cancelledBookingId: string;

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

  const registerAcceptedLead = async (params: {
    partnerToken: string;
    projectId: string;
    buyerPhone: string;
    buyerFullName: string;
    commissionRoute?: 'DIRECT' | 'PLATFORM';
    acceptWithToken?: string;
  }): Promise<string> => {
    const consent = await request(server)
      .post('/api/v1/partner/leads/consent-otp')
      .set('Authorization', `Bearer ${params.partnerToken}`)
      .send({
        projectId: params.projectId,
        buyerPhone: params.buyerPhone,
        consentLanguage: 'en',
      });
    expect(consent.status).toBe(200);
    const code = harness.otp.latestCode(params.buyerPhone, 'BUYER_CONSENT');
    const lead = await request(server)
      .post('/api/v1/partner/leads')
      .set('Authorization', `Bearer ${params.partnerToken}`)
      .send({
        projectId: params.projectId,
        commissionRoute: params.commissionRoute ?? 'PLATFORM',
        buyerFullName: params.buyerFullName,
        buyerPhone: params.buyerPhone,
        consentChallengeId: consent.body.challengeId,
        consentOtpCode: code,
      });
    expect(lead.status).toBe(201);
    const accept = await request(server)
      .post(`/api/v1/builder/leads/${lead.body.id}/accept`)
      .set('Authorization', `Bearer ${params.acceptWithToken ?? builderNcrToken}`);
    expect(accept.status).toBe(200);
    expect(accept.body.status).toBe('ACCEPTED');
    return lead.body.id as string;
  };

  const createBooking = async (params: {
    token?: string;
    leadId: string;
    saleValuePaise?: string;
    unitIdentifier?: string;
    bookingDate?: string;
  }) =>
    request(server)
      .post('/api/v1/builder/bookings')
      .set('Authorization', `Bearer ${params.token ?? builderNcrToken}`)
      .send({
        leadId: params.leadId,
        unitIdentifier: params.unitIdentifier ?? 'M4-UNIT-101',
        saleValuePaise: params.saleValuePaise ?? '1000000000',
        bookingAmountPaise: '100000000',
        bookingDate: params.bookingDate ?? '2026-12-01',
        evidenceStorageKey: 'seed/bookings/m4-evidence.pdf',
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

  const appendManualEntry = async (body: Record<string, unknown>) =>
    request(server)
      .post('/api/v1/admin/ledger/entries')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);

  beforeAll(async () => {
    configureTestEnv();
    harness = await createTestApp();
    server = harness.app.getHttpServer();
    pool = new Pool({ connectionString: process.env.DATABASE_URL });

    adminToken = await loginAdmin();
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

  it('creates a SUBMITTED booking, moves the lead to BOOKED, appends the provisional ESTIMATED entry and enforces tenant isolation', async () => {
    const leadId = await registerAcceptedLead({
      partnerToken: partnerAToken,
      projectId: SEED_IDS.projects.gurugramResidential,
      buyerPhone: '+919820000201',
      buyerFullName: 'M4 Standard Buyer',
    });

    // Cross-tenant builder cannot record a booking on another builder's lead.
    const crossTenant = await createBooking({ token: builderGujToken, leadId });
    expectErrorEnvelope(crossTenant, 403, 'CROSS_TENANT_FORBIDDEN');

    // Partners cannot call builder booking endpoints.
    const wrongRole = await request(server)
      .post('/api/v1/builder/bookings')
      .set('Authorization', `Bearer ${partnerAToken}`)
      .send({ leadId, unitIdentifier: 'X', saleValuePaise: '1', bookingDate: '2026-12-01' });
    expectErrorEnvelope(wrongRole, 403, 'FORBIDDEN_ROLE');

    // A lead still in SUBMITTED cannot be booked.
    const invalidState = await createBooking({
      leadId: SEED_IDS.leads.submitted,
    });
    expectErrorEnvelope(invalidState, 409, 'INVALID_STATE_TRANSITION');

    const created = await createBooking({
      leadId,
      unitIdentifier: 'TOWER-A-1201',
    });
    expect(created.status).toBe(201);
    expect(created.body.id).toMatch(UUID_RE);
    expect(created.body.bookingCode).toMatch(/^PNX-B-/);
    expect(created.body.status).toBe('SUBMITTED');
    expect(created.body.saleValuePaise).toBe('1000000000');
    expect(created.body.bookingAmountPaise).toBe('100000000');
    expect(created.body.builderId).toBe(SEED_IDS.builders.ncr);
    expect(created.body.partnerUserId).toBe(SEEDED.partnerA.id);
    expect(created.body.lockedPartnerTier).toBeNull();
    expect(created.body.tierLockedAt).toBeNull();

    expect(created.body.ledgerEntries).toHaveLength(1);
    expect(created.body.ledgerEntries[0]).toMatchObject({
      entryType: 'ESTIMATED',
      bucket: 'PARTNER_RECEIVABLE',
      amountPaise: '31500000',
      idempotencyKey: `booking:${created.body.id}:estimated`,
      reversesEntryId: null,
    });

    standardBookingId = created.body.id as string;

    const leadRow = await pool.query<{ status: string }>(
      'SELECT status FROM leads WHERE id = $1',
      [leadId],
    );
    expect(leadRow.rows[0].status).toBe('BOOKED');

    const historyRow = await pool.query<{ to_status: string }>(
      `SELECT to_status FROM lead_status_history
       WHERE lead_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`,
      [leadId],
    );
    expect(historyRow.rows[0].to_status).toBe('BOOKED');

    // Builder confirm-payable is audit-only and tenant scoped.
    const crossConfirm = await request(server)
      .post(`/api/v1/builder/bookings/${standardBookingId}/confirm-payable`)
      .set('Authorization', `Bearer ${builderGujToken}`)
      .send({ paymentUtrReference: 'UTR-X', invoiceReference: 'INV-X' });
    expectErrorEnvelope(crossConfirm, 403, 'CROSS_TENANT_FORBIDDEN');

    const confirm = await request(server)
      .post(`/api/v1/builder/bookings/${standardBookingId}/confirm-payable`)
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({
        paymentUtrReference: 'M4UTR0001',
        invoiceReference: 'M4INV0001',
        note: 'Payable confirmation uploaded for ops review.',
      });
    expect(confirm.status).toBe(200);
    expect(confirm.body).toMatchObject({
      ok: true,
      bookingId: standardBookingId,
      status: 'SUBMITTED',
    });
    const confirmAudit = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM audit_logs
       WHERE entity_id = $1 AND action = 'BUILDER_PAYABLE_CONFIRMED'`,
      [standardBookingId],
    );
    expect(confirmAudit.rows[0].count).toBe(1);

    const ledgerCount = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM commission_ledger_entries WHERE booking_id = $1',
      [standardBookingId],
    );
    expect(ledgerCount.rows[0].count).toBe(1);

    // Admin dashboard surfaces the pending booking verification.
    const dashboard = await request(server)
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.counts.bookingsAwaitingVerification).toBeGreaterThanOrEqual(1);
    expect(
      dashboard.body.pendingBookings.some(
        (item: { id: string }) => item.id === standardBookingId,
      ),
    ).toBe(true);
  });

  it('verifies a Standard booking with exact blueprint math, reversal + approval ledger rows, tier lock and immutability', async () => {
    const verified = await verifyBooking(standardBookingId);
    expect(verified.status).toBe(200);
    expect(verified.body.status).toBe('VERIFIED');
    expect(verified.body.lockedCommissionRoute).toBe('PLATFORM');
    expect(verified.body.lockedBuilderCommissionBps).toBe(350);
    expect(verified.body.lockedPartnerTier).toBe('STANDARD');
    expect(verified.body.lockedRollingBookingsCount).toBe(0);
    expect(verified.body.lockedPlatformRetentionBps).toBe(1000);
    expect(verified.body.lockedGrossCommissionPaise).toBe('35000000');
    expect(verified.body.lockedPlatformSharePaise).toBe('3500000');
    expect(verified.body.lockedPartnerGrossSharePaise).toBe('31500000');
    expect(verified.body.tierLockedAt).toBeTruthy();
    expect(verified.body.verifiedByUserId).toBe(SEEDED.superAdmin.id);

    const entries = verified.body.ledgerEntries as Array<{
      id: string;
      entryType: string;
      bucket: string;
      amountPaise: string;
      reversesEntryId: string | null;
      idempotencyKey: string;
    }>;
    const estimated = entries.find((entry) => entry.entryType === 'ESTIMATED')!;
    const reversal = entries.find((entry) => entry.entryType === 'REVERSAL')!;
    const approvedPartner = entries.find(
      (entry) => entry.entryType === 'APPROVED' && entry.bucket === 'PARTNER_RECEIVABLE',
    )!;
    const approvedPlatform = entries.find(
      (entry) => entry.entryType === 'APPROVED' && entry.bucket === 'PLATFORM_FEE',
    )!;

    expect(estimated.amountPaise).toBe('31500000');
    expect(reversal.amountPaise).toBe('-31500000');
    expect(reversal.reversesEntryId).toBe(estimated.id);
    expect(reversal.idempotencyKey).toBe(`booking:${standardBookingId}:verify:reverse:${estimated.id}`);
    expect(approvedPartner.amountPaise).toBe('31500000');
    expect(approvedPartner.idempotencyKey).toBe(
      `booking:${standardBookingId}:verify:approved-partner`,
    );
    expect(approvedPlatform.amountPaise).toBe('3500000');
    expect(approvedPlatform.idempotencyKey).toBe(
      `booking:${standardBookingId}:verify:approved-platform-fee`,
    );

    const partnerReceivableNet = entries
      .filter((entry) => entry.bucket === 'PARTNER_RECEIVABLE')
      .reduce((sum, entry) => sum + BigInt(entry.amountPaise), 0n);
    expect(partnerReceivableNet).toBe(31_500_000n);

    const cacheRow = await pool.query<{ current_tier_cache: string; tier_cache_updated_at: Date }>(
      'SELECT current_tier_cache, tier_cache_updated_at FROM partner_profiles WHERE user_id = $1',
      [SEEDED.partnerA.id],
    );
    expect(cacheRow.rows[0].current_tier_cache).toBe('STANDARD');
    expect(cacheRow.rows[0].tier_cache_updated_at).toBeTruthy();

    const auditRow = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM audit_logs
       WHERE entity_id = $1 AND action = 'BOOKING_VERIFIED'`,
      [standardBookingId],
    );
    expect(auditRow.rows[0].count).toBe(1);

    const verifyAgain = await verifyBooking(standardBookingId);
    expectErrorEnvelope(verifyAgain, 409, 'INVALID_STATE_TRANSITION');

    // Locked snapshot and ledger rows reject SQL mutation at the database level.
    await expectPgImmutableFailure(
      pool,
      'UPDATE bookings SET locked_platform_retention_bps = 500 WHERE id = $1',
      [standardBookingId],
    );
    await expectPgImmutableFailure(
      pool,
      'UPDATE commission_ledger_entries SET amount_paise = 1 WHERE booking_id = $1',
      [standardBookingId],
    );
    await expectPgImmutableFailure(
      pool,
      'DELETE FROM commission_ledger_entries WHERE booking_id = $1',
      [standardBookingId],
    );

    // Partner A ledger summary derives strictly from v_partner_commission_summary.
    const partnerLedger = await request(server)
      .get('/api/v1/partner/ledger')
      .set('Authorization', `Bearer ${partnerAToken}`);
    expect(partnerLedger.status).toBe(200);
    expect(partnerLedger.body.summary).toMatchObject({
      partnerUserId: SEEDED.partnerA.id,
      approvedPaise: '31500000',
      netOpenBalancePaise: '31500000',
    });
  });

  it('locks booking #4 at GOLD (750 bps) with 3 prior verified bookings and keeps that lock permanent after cancellations drop the count to 2', async () => {
    // Partner B dashboard before the new verification: 3 verified -> GOLD.
    const dashboardBefore = await request(server)
      .get('/api/v1/partner/dashboard')
      .set('Authorization', `Bearer ${partnerBToken}`);
    expect(dashboardBefore.status).toBe(200);
    expect(dashboardBefore.body.kpis.rollingVerifiedBookings).toBe(3);
    expect(dashboardBefore.body.tier).toMatchObject({
      currentTier: 'GOLD',
      currentRetentionBps: 750,
      nextTier: 'PLATINUM',
      nextTierThreshold: 10,
      bookingsToNextTier: 7,
      progressPercent: 30,
    });
    expect(dashboardBefore.body.ledgerSummary).toMatchObject({
      estimatedRawPaise: '31500000',
      approvedPaise: '31500000',
      adjustmentsReversalsPaise: '-31500000',
      taxDeductionsPaise: '-1575000',
      paidOutPaise: '29925000',
      netOpenBalancePaise: '0',
    });

    const leadId = await registerAcceptedLead({
      partnerToken: partnerBToken,
      projectId: SEED_IDS.projects.gurugramResidential,
      buyerPhone: '+919820000202',
      buyerFullName: 'M4 Gold Buyer',
    });
    const created = await createBooking({ leadId, unitIdentifier: 'TOWER-B-2202' });
    expect(created.status).toBe(201);
    goldBookingId = created.body.id as string;

    const verified = await verifyBooking(goldBookingId);
    expect(verified.status).toBe(200);
    expect(verified.body.status).toBe('VERIFIED');
    expect(verified.body.lockedPartnerTier).toBe('GOLD');
    expect(verified.body.lockedRollingBookingsCount).toBe(3);
    expect(verified.body.lockedPlatformRetentionBps).toBe(750);
    expect(verified.body.lockedGrossCommissionPaise).toBe('35000000');
    expect(verified.body.lockedPlatformSharePaise).toBe('2625000');
    expect(verified.body.lockedPartnerGrossSharePaise).toBe('32375000');

    const entries = verified.body.ledgerEntries as Array<{
      entryType: string;
      bucket: string;
      amountPaise: string;
    }>;
    const reversal = entries.find((entry) => entry.entryType === 'REVERSAL')!;
    expect(reversal.amountPaise).toBe('-31500000');
    const approvedPartner = entries.find(
      (entry) => entry.entryType === 'APPROVED' && entry.bucket === 'PARTNER_RECEIVABLE',
    )!;
    const approvedPlatform = entries.find(
      (entry) => entry.entryType === 'APPROVED' && entry.bucket === 'PLATFORM_FEE',
    )!;
    expect(approvedPartner.amountPaise).toBe('32375000');
    expect(approvedPlatform.amountPaise).toBe('2625000');

    const cacheRow = await pool.query<{ current_tier_cache: string }>(
      'SELECT current_tier_cache FROM partner_profiles WHERE user_id = $1',
      [SEEDED.partnerB.id],
    );
    expect(cacheRow.rows[0].current_tier_cache).toBe('GOLD');

    // Cancel two earlier seeded verified bookings: rolling count drops from 4 to 2.
    const cancelSecond = await cancelBooking(
      SEED_IDS.bookings.second,
      'M4 cancellation of earlier verified booking (second).',
    );
    expect(cancelSecond.status).toBe(200);
    expect(cancelSecond.body.status).toBe('CANCELLED');
    expect(cancelSecond.body.cancellationReason).toBe(
      'M4 cancellation of earlier verified booking (second).',
    );
    expect(cancelSecond.body.cancelledAt).toBeTruthy();
    expect(cancelSecond.body.lockedPlatformRetentionBps).toBe(1000);

    const cancelThird = await cancelBooking(
      SEED_IDS.bookings.third,
      'M4 cancellation of earlier verified booking (third).',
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

    // Booking #4 remains locked at GOLD 750 bps forever.
    const goldRow = await pool.query<{
      status: string;
      locked_partner_tier: string;
      locked_rolling_bookings_count: number;
      locked_platform_retention_bps: number;
      locked_platform_share_paise: string;
      locked_partner_gross_share_paise: string;
    }>(
      `SELECT status, locked_partner_tier, locked_rolling_bookings_count,
              locked_platform_retention_bps, locked_platform_share_paise,
              locked_partner_gross_share_paise
       FROM bookings WHERE id = $1`,
      [goldBookingId],
    );
    expect(goldRow.rows[0]).toMatchObject({
      status: 'VERIFIED',
      locked_partner_tier: 'GOLD',
      locked_rolling_bookings_count: 3,
      locked_platform_retention_bps: 750,
      locked_platform_share_paise: '2625000',
      locked_partner_gross_share_paise: '32375000',
    });
    await expectPgImmutableFailure(
      pool,
      "UPDATE bookings SET locked_partner_tier = 'PLATINUM' WHERE id = $1",
      [goldBookingId],
    );

    const dashboardAfter = await request(server)
      .get('/api/v1/partner/dashboard')
      .set('Authorization', `Bearer ${partnerBToken}`);
    expect(dashboardAfter.status).toBe(200);
    expect(dashboardAfter.body.kpis.rollingVerifiedBookings).toBe(2);
    expect(dashboardAfter.body.tier.currentTier).toBe('STANDARD');
    expect(dashboardAfter.body.tier.bookingsToNextTier).toBe(1);

    // Next booking (#5) now sees only 2 prior verified bookings -> STANDARD 1000 bps.
    const lead5 = await registerAcceptedLead({
      partnerToken: partnerBToken,
      projectId: SEED_IDS.projects.gurugramResidential,
      buyerPhone: '+919820000203',
      buyerFullName: 'M4 Post-Cancellation Buyer',
    });
    const created5 = await createBooking({ leadId: lead5, unitIdentifier: 'TOWER-C-3303' });
    expect(created5.status).toBe(201);
    cancelledBookingId = created5.body.id as string;
    const verified5 = await verifyBooking(cancelledBookingId);
    expect(verified5.status).toBe(200);
    expect(verified5.body.lockedPartnerTier).toBe('STANDARD');
    expect(verified5.body.lockedRollingBookingsCount).toBe(2);
    expect(verified5.body.lockedPlatformRetentionBps).toBe(1000);
    expect(verified5.body.lockedPartnerGrossSharePaise).toBe('31500000');

    // Cancelling booking #5 appends negative CANCELLATION rows and zeroes its net receivable.
    const cancelled = await cancelBooking(
      cancelledBookingId,
      'M4 buyer withdrew before registration.',
    );
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe('CANCELLED');
    expect(cancelled.body.ledgerEntries).toHaveLength(6);
    const cancellationEntries = (cancelled.body.ledgerEntries as Array<{
      entryType: string;
      bucket: string;
      amountPaise: string;
      reversesEntryId: string | null;
    }>).filter((entry) => entry.entryType === 'CANCELLATION');
    expect(cancellationEntries).toHaveLength(2);
    expect(cancellationEntries.map((entry) => entry.amountPaise).sort()).toEqual([
      '-31500000',
      '-3500000',
    ]);
    expect(cancellationEntries.every((entry) => entry.reversesEntryId !== null)).toBe(true);

    const bookingNet = await pool.query<{ net: string }>(
      `SELECT COALESCE(SUM(amount_paise), 0)::text AS net
       FROM commission_ledger_entries
       WHERE booking_id = $1
         AND bucket IN ('PARTNER_RECEIVABLE', 'TAX_DEDUCTION', 'SETTLEMENT_OUTFLOW')`,
      [cancelledBookingId],
    );
    expect(bookingNet.rows[0].net).toBe('0');

    const leadCancelled = await pool.query<{ status: string }>(
      'SELECT status FROM leads WHERE id = $1',
      [lead5],
    );
    expect(leadCancelled.rows[0].status).toBe('CANCELLED');

    const cancelAgain = await cancelBooking(cancelledBookingId, 'Duplicate cancellation attempt');
    expectErrorEnvelope(cancelAgain, 409, 'INVALID_STATE_TRANSITION');

    const auditCancel = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM audit_logs
       WHERE entity_id = $1 AND action = 'BOOKING_CANCELLED'`,
      [cancelledBookingId],
    );
    expect(auditCancel.rows[0].count).toBe(1);

    // Partner B net now reflects only the untouched GOLD booking.
    const partnerBLedger = await request(server)
      .get('/api/v1/partner/ledger')
      .set('Authorization', `Bearer ${partnerBToken}`);
    expect(partnerBLedger.status).toBe(200);
    expect(partnerBLedger.body.summary.netOpenBalancePaise).toBe('32375000');
  });

  it('locks a DIRECT mandate booking at 0 bps platform retention (Rs 2,50,000 partner / Rs 0 platform) while recording the computed tier', async () => {
    const created = await createBooking({
      leadId: SEED_IDS.leads.acceptedDirect,
      unitIdentifier: 'NOIDA-SHOP-09',
    });
    expect(created.status).toBe(201);
    directBookingId = created.body.id as string;
    expect(created.body.ledgerEntries).toHaveLength(1);
    expect(created.body.ledgerEntries[0]).toMatchObject({
      entryType: 'ESTIMATED',
      bucket: 'PARTNER_RECEIVABLE',
      amountPaise: '25000000',
    });

    const verified = await verifyBooking(directBookingId);
    expect(verified.status).toBe(200);
    expect(verified.body.status).toBe('VERIFIED');
    expect(verified.body.lockedCommissionRoute).toBe('DIRECT');
    expect(verified.body.lockedBuilderCommissionBps).toBe(250);
    expect(verified.body.lockedPartnerTier).toBe('STANDARD');
    expect(verified.body.lockedRollingBookingsCount).toBe(1);
    expect(verified.body.lockedPlatformRetentionBps).toBe(0);
    expect(verified.body.lockedGrossCommissionPaise).toBe('25000000');
    expect(verified.body.lockedPlatformSharePaise).toBe('0');
    expect(verified.body.lockedPartnerGrossSharePaise).toBe('25000000');

    const entries = verified.body.ledgerEntries as Array<{
      entryType: string;
      bucket: string;
      amountPaise: string;
    }>;
    expect(entries.some((entry) => entry.bucket === 'PLATFORM_FEE')).toBe(false);
    const approvedPartner = entries.find(
      (entry) => entry.entryType === 'APPROVED' && entry.bucket === 'PARTNER_RECEIVABLE',
    )!;
    expect(approvedPartner.amountPaise).toBe('25000000');
    const reversal = entries.find((entry) => entry.entryType === 'REVERSAL')!;
    expect(reversal.amountPaise).toBe('-25000000');

    const partnerLedger = await request(server)
      .get('/api/v1/partner/ledger')
      .set('Authorization', `Bearer ${partnerAToken}`);
    expect(partnerLedger.status).toBe(200);
    expect(partnerLedger.body.summary.netOpenBalancePaise).toBe('56500000');
  });

  it('appends manual ledger entries with bucket mapping, rejects duplicate idempotency keys with 409, validates payout references, and exports own CSV only', async () => {
    // Validation rules for manual entries.
    const missingRefs = await appendManualEntry({
      bookingId: standardBookingId,
      entryType: 'PAID_TO_PARTNER',
      amountPaise: '-29925000',
      reason: 'Payout missing mandatory UTR and invoice.',
      idempotencyKey: 'm4:manual:invalid-paid',
    });
    expectErrorEnvelope(missingRefs, 400, 'VALIDATION_ERROR');

    const wrongTdsSign = await appendManualEntry({
      bookingId: standardBookingId,
      entryType: 'TDS_DEDUCTION',
      amountPaise: '1575000',
      reason: 'TDS must be negative.',
      idempotencyKey: 'm4:manual:invalid-tds',
    });
    expectErrorEnvelope(wrongTdsSign, 400, 'VALIDATION_ERROR');

    const wrongReceivedSign = await appendManualEntry({
      bookingId: standardBookingId,
      entryType: 'RECEIVED_FROM_BUILDER',
      amountPaise: '-100',
      reason: 'Receipt must be positive.',
      idempotencyKey: 'm4:manual:invalid-received',
    });
    expectErrorEnvelope(wrongReceivedSign, 400, 'VALIDATION_ERROR');

    const received = await appendManualEntry({
      bookingId: standardBookingId,
      entryType: 'RECEIVED_FROM_BUILDER',
      amountPaise: '31500000',
      reason: 'Builder remitted full gross commission for booking.',
      idempotencyKey: 'm4:manual:received:1',
    });
    expect(received.status).toBe(201);
    expect(received.body).toMatchObject({
      entryType: 'RECEIVED_FROM_BUILDER',
      bucket: 'PARTNER_RECEIVABLE',
      amountPaise: '31500000',
      bookingId: standardBookingId,
      partnerUserId: SEEDED.partnerA.id,
      commissionRoute: 'PLATFORM',
    });

    // Duplicate idempotency key -> 409 IDEMPOTENCY_CONFLICT.
    const duplicate = await appendManualEntry({
      bookingId: standardBookingId,
      entryType: 'RECEIVED_FROM_BUILDER',
      amountPaise: '31500000',
      reason: 'Retry of the same receipt must be idempotent.',
      idempotencyKey: 'm4:manual:received:1',
    });
    expectErrorEnvelope(duplicate, 409, 'IDEMPOTENCY_CONFLICT');

    const tds = await appendManualEntry({
      bookingId: standardBookingId,
      entryType: 'TDS_DEDUCTION',
      amountPaise: '-1575000',
      reason: 'TDS withheld at 5% on partner gross share.',
      idempotencyKey: 'm4:manual:tds:1',
    });
    expect(tds.status).toBe(201);
    expect(tds.body).toMatchObject({
      entryType: 'TDS_DEDUCTION',
      bucket: 'TAX_DEDUCTION',
      amountPaise: '-1575000',
    });

    const gst = await appendManualEntry({
      bookingId: standardBookingId,
      entryType: 'GST_COMPONENT',
      amountPaise: '500000',
      reason: 'GST component recorded on platform invoice.',
      idempotencyKey: 'm4:manual:gst:1',
      invoiceReference: 'GST-INV-001',
    });
    expect(gst.status).toBe(201);
    expect(gst.body).toMatchObject({
      entryType: 'GST_COMPONENT',
      bucket: 'PLATFORM_FEE',
      amountPaise: '500000',
    });

    const paid = await appendManualEntry({
      bookingId: standardBookingId,
      entryType: 'PAID_TO_PARTNER',
      amountPaise: '-29925000',
      reason: 'Manual NEFT payout after TDS deduction.',
      idempotencyKey: 'm4:manual:paid:1',
      paymentUtrReference: 'M4UTR998877',
      invoiceReference: 'M4INV-2026-01',
      paymentEvidenceStorageKey: 'seed/payouts/m4-transfer-proof.pdf',
    });
    expect(paid.status).toBe(201);
    expect(paid.body).toMatchObject({
      entryType: 'PAID_TO_PARTNER',
      bucket: 'SETTLEMENT_OUTFLOW',
      amountPaise: '-29925000',
      paymentUtrReference: 'M4UTR998877',
      invoiceReference: 'M4INV-2026-01',
    });

    const adjustment = await appendManualEntry({
      bookingId: standardBookingId,
      entryType: 'ADJUSTMENT',
      amountPaise: '-1000',
      reason: 'Small rounding adjustment approved by finance.',
      idempotencyKey: 'm4:manual:adjustment:1',
    });
    expect(adjustment.status).toBe(201);
    expect(adjustment.body).toMatchObject({
      entryType: 'ADJUSTMENT',
      bucket: 'PARTNER_RECEIVABLE',
      amountPaise: '-1000',
    });

    const ledgerAudit = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM audit_logs
       WHERE entity_id = $1 AND action = 'LEDGER_ENTRY_APPENDED'`,
      [paid.body.id],
    );
    expect(ledgerAudit.rows[0].count).toBe(1);

    // Admin ledger searchable filters.
    const adminLedger = await request(server)
      .get(
        `/api/v1/admin/ledger?bookingId=${standardBookingId}&entryType=PAID_TO_PARTNER&partnerUserId=${SEEDED.partnerA.id}`,
      )
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminLedger.status).toBe(200);
    expect(adminLedger.body.meta.total).toBe(1);
    expect(adminLedger.body.data[0]).toMatchObject({
      id: paid.body.id,
      paymentUtrReference: 'M4UTR998877',
      invoiceReference: 'M4INV-2026-01',
    });

    // Partner ledger summary comes strictly from the SQL view.
    const viewRow = await pool.query<{ net_open_balance_paise: string }>(
      `SELECT net_open_balance_paise::text
       FROM v_partner_commission_summary WHERE partner_user_id = $1`,
      [SEEDED.partnerA.id],
    );
    const partnerLedger = await request(server)
      .get('/api/v1/partner/ledger?limit=100')
      .set('Authorization', `Bearer ${partnerAToken}`);
    expect(partnerLedger.status).toBe(200);
    expect(partnerLedger.body.summary.netOpenBalancePaise).toBe(
      viewRow.rows[0].net_open_balance_paise,
    );
    expect(
      partnerLedger.body.data.every(
        (entry: { partnerUserId: string }) => entry.partnerUserId === SEEDED.partnerA.id,
      ),
    ).toBe(true);

    // Partner B cannot see Partner A's ledger entries or booking.
    const partnerBLedger = await request(server)
      .get('/api/v1/partner/ledger?limit=100')
      .set('Authorization', `Bearer ${partnerBToken}`);
    expect(partnerBLedger.status).toBe(200);
    expect(
      partnerBLedger.body.data.some(
        (entry: { id: string }) => entry.id === paid.body.id,
      ),
    ).toBe(false);

    const partnerBBookings = await request(server)
      .get('/api/v1/partner/bookings?limit=100')
      .set('Authorization', `Bearer ${partnerBToken}`);
    expect(partnerBBookings.status).toBe(200);
    expect(
      partnerBBookings.body.data.some(
        (booking: { id: string }) => booking.id === standardBookingId,
      ),
    ).toBe(false);

    // Builder booking list is tenant scoped.
    const ncrBookings = await request(server)
      .get('/api/v1/builder/bookings?limit=100')
      .set('Authorization', `Bearer ${builderNcrToken}`);
    expect(ncrBookings.status).toBe(200);
    expect(
      ncrBookings.body.data.some(
        (booking: { id: string }) => booking.id === standardBookingId,
      ),
    ).toBe(true);

    const gujBookings = await request(server)
      .get('/api/v1/builder/bookings?limit=100')
      .set('Authorization', `Bearer ${builderGujToken}`);
    expect(gujBookings.status).toBe(200);
    expect(
      gujBookings.body.data.some(
        (booking: { id: string }) => booking.id === standardBookingId,
      ),
    ).toBe(false);

    // CSV export: own rows only, proper attachment headers, escaped values.
    const csvA = await request(server)
      .get('/api/v1/partner/ledger/export.csv')
      .set('Authorization', `Bearer ${partnerAToken}`);
    expect(csvA.status).toBe(200);
    expect(csvA.headers['content-type']).toContain('text/csv');
    expect(csvA.headers['content-disposition']).toContain('attachment;');
    expect(csvA.text).toContain('Booking Code,Entry Type,Bucket,Amount (INR)');
    expect(csvA.text).toContain(standardBookingId ? 'M4UTR998877' : '');
    expect(csvA.text).toContain('M4INV-2026-01');
    expect(csvA.text).not.toContain('SEED-B-0001');

    const csvB = await request(server)
      .get('/api/v1/partner/ledger/export.csv')
      .set('Authorization', `Bearer ${partnerBToken}`);
    expect(csvB.status).toBe(200);
    expect(csvB.text).toContain('SEED-B-0001');
    expect(csvB.text).not.toContain('M4UTR998877');

    // Audit viewer filters by entity/action.
    const auditViewer = await request(server)
      .get(`/api/v1/admin/audit-logs?entityId=${standardBookingId}&action=BOOKING_VERIFIED`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(auditViewer.status).toBe(200);
    expect(auditViewer.body.meta.total).toBeGreaterThanOrEqual(1);
    expect(auditViewer.body.data[0]).toMatchObject({
      action: 'BOOKING_VERIFIED',
      entityType: 'booking',
      entityId: standardBookingId,
      actorUserId: SEEDED.superAdmin.id,
    });

    const auditByDate = await request(server)
      .get('/api/v1/admin/audit-logs?dateFrom=2026-01-01&dateTo=2030-01-01&limit=5')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(auditByDate.status).toBe(200);
    expect(auditByDate.body.data.length).toBeGreaterThanOrEqual(1);
  });

  it('serves the admin dashboard and enforces admin MFA and role guards on milestone 4 endpoints', async () => {
    const dashboard = await request(server)
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.counts).toEqual(
      expect.objectContaining({
        pendingKyc: expect.any(Number),
        pendingBuilders: expect.any(Number),
        pendingProjects: expect.any(Number),
        slaBreachedLeads: expect.any(Number),
        openDisputes: expect.any(Number),
        bookingsAwaitingVerification: expect.any(Number),
        expiringDocs: expect.any(Number),
      }),
    );
    expect(dashboard.body.counts.pendingKyc).toBeGreaterThanOrEqual(1);
    expect(dashboard.body.counts.openDisputes).toBeGreaterThanOrEqual(1);

    // Admin endpoints require MFA and admin roles.
    const start = await request(server)
      .post('/api/v1/auth/login')
      .send({ identifier: SEEDED.superAdmin.email, password: SEED_PASSWORD });
    expect(start.status).toBe(200);
    expect(start.body.mfaRequired).toBe(true);

    const preMfa = await request(server)
      .get('/api/v1/admin/bookings')
      .set('Authorization', `Bearer ${start.body.tempMfaToken}`);
    expectErrorEnvelope(preMfa, 401, 'MFA_REQUIRED');

    const partnerOnAdmin = await request(server)
      .get('/api/v1/admin/ledger')
      .set('Authorization', `Bearer ${partnerAToken}`);
    expectErrorEnvelope(partnerOnAdmin, 403, 'FORBIDDEN_ROLE');

    const builderOnAdminLedger = await request(server)
      .post('/api/v1/admin/ledger/entries')
      .set('Authorization', `Bearer ${builderNcrToken}`)
      .send({
        bookingId: standardBookingId,
        entryType: 'ADJUSTMENT',
        amountPaise: '100',
        reason: 'Not allowed for builders.',
        idempotencyKey: 'm4:manual:forbidden',
      });
    expectErrorEnvelope(builderOnAdminLedger, 403, 'FORBIDDEN_ROLE');

    // Admin booking list filters.
    const verifiedList = await request(server)
      .get('/api/v1/admin/bookings?status=VERIFIED&partnerUserId=' + SEEDED.partnerA.id)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(verifiedList.status).toBe(200);
    expect(
      verifiedList.body.data.some(
        (booking: { id: string }) => booking.id === directBookingId,
      ),
    ).toBe(true);
    expect(
      verifiedList.body.data.every(
        (booking: { status: string }) => booking.status === 'VERIFIED',
      ),
    ).toBe(true);
  });
});
