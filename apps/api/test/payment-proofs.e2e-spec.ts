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
const TINY_PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n',
  'utf8',
);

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

describe('Booking payment proofs - private upload, strict idempotency, review and append-only settlement (e2e)', () => {
  let harness: TestHarness;
  let server: ReturnType<TestHarness['app']['getHttpServer']>;
  let pool: Pool;

  let adminToken: string;
  let partnerAToken: string;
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

  const baseProofFields = {
    amountPaise: '35000000',
    paymentDate: '2026-12-20',
    paymentMode: 'neft',
    utrReference: 'm5utr0001',
    invoiceReference: 'M5INV-0001',
    idempotencyKey: 'm5:proof:first',
  };

  const submitProof = async (params: {
    token?: string;
    bookingId?: string;
    fields?: Record<string, string>;
    file?: { buffer: Buffer; filename: string; contentType: string } | null;
  }) => {
    let req = request(server)
      .post(
        `/api/v1/builder/bookings/${params.bookingId ?? SEED_IDS.bookings.second}/payment-proofs`,
      )
      .set('Authorization', `Bearer ${params.token ?? builderNcrToken}`);
    const fields = { ...baseProofFields, ...(params.fields ?? {}) };
    for (const [key, value] of Object.entries(fields)) {
      req = req.field(key, value);
    }
    if (params.file !== null) {
      const file = params.file ?? {
        buffer: TINY_PNG,
        filename: 'payment-proof.png',
        contentType: 'image/png',
      };
      req = req.attach('file', file.buffer, {
        filename: file.filename,
        contentType: file.contentType,
      });
    }
    return req;
  };

  beforeAll(async () => {
    configureTestEnv();
    harness = await createTestApp();
    server = harness.app.getHttpServer();
    pool = new Pool({ connectionString: process.env.DATABASE_URL });

    adminToken = await loginAdmin();
    partnerAToken = await login(SEEDED.partnerA.email);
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

  it('rejects raw storage keys, missing or mismatched files, unauthorized roles, cross-tenant access and invalid booking states', async () => {
    // Multipart field pretending to carry a raw storage key is rejected by strict schema.
    const rawKey = await submitProof({
      fields: {
        idempotencyKey: 'm5:proof:raw-key',
        evidenceStorageKey: `users/${SEEDED.builderNcrUser.id}/00000000-0000-4000-8000-000000000001.png`,
      },
    });
    expectErrorEnvelope(rawKey, 400, 'VALIDATION_ERROR');

    // JSON-style or multipart request without an actual uploaded file is rejected.
    const noFile = await submitProof({
      fields: { idempotencyKey: 'm5:proof:no-file' },
      file: null,
    });
    expectErrorEnvelope(noFile, 400, 'VALIDATION_ERROR');

    // Magic bytes must match the declared MIME type.
    const fakePdf = await submitProof({
      fields: { idempotencyKey: 'm5:proof:fake-pdf' },
      file: {
        buffer: Buffer.from('this is not a pdf'),
        filename: 'fake.pdf',
        contentType: 'application/pdf',
      },
    });
    expectErrorEnvelope(fakePdf, 400, 'VALIDATION_ERROR');

    // A partner cannot call builder proof routes.
    const wrongRole = await submitProof({
      token: partnerAToken,
      fields: { idempotencyKey: 'm5:proof:partner' },
    });
    expectErrorEnvelope(wrongRole, 403, 'FORBIDDEN_ROLE');

    // Another builder cannot submit against this builder's booking.
    const crossTenant = await submitProof({
      token: builderGujToken,
      fields: { idempotencyKey: 'm5:proof:cross-tenant' },
    });
    expectErrorEnvelope(crossTenant, 403, 'CROSS_TENANT_FORBIDDEN');

    // Cancelled bookings are not eligible for proof submission.
    const cancel = await request(server)
      .post(`/api/v1/admin/bookings/${SEED_IDS.bookings.third}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'M5 payment proof invalid-state check.' });
    expect(cancel.status).toBe(200);
    expect(cancel.body.status).toBe('CANCELLED');

    const cancelled = await submitProof({
      token: builderGujToken,
      bookingId: SEED_IDS.bookings.third,
      fields: { idempotencyKey: 'm5:proof:cancelled' },
    });
    expectErrorEnvelope(cancelled, 409, 'INVALID_STATE_TRANSITION');

    const proofCount = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM booking_payment_proofs',
    );
    expect(proofCount.rows[0].count).toBe(0);
  });

  it('enforces submit -> reject -> resubmit -> approve with duplicate UTR 409, private downloads, audit metadata and append-only ledger linkage', async () => {
    const bookingId = SEED_IDS.bookings.second;
    const showcaseId = SEED_IDS.bookings.showcase;

    const showcaseLedgerBefore = await pool.query(
      `SELECT id, entry_seq::text AS entry_seq, entry_type, bucket, amount_paise::text AS amount_paise
       FROM commission_ledger_entries WHERE booking_id = $1 ORDER BY entry_seq`,
      [showcaseId],
    );
    const showcaseLedgerSnapshot = JSON.stringify(showcaseLedgerBefore.rows);

    const first = await submitProof({});
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({
      bookingId,
      status: 'PENDING',
      amountPaise: '35000000',
      paymentDate: '2026-12-20',
      paymentMode: 'NEFT',
      utrReference: 'M5UTR0001',
      invoiceReference: 'M5INV-0001',
      reviewedBy: null,
      reviewedAt: null,
      rejectionReason: null,
      settlementLedgerEntryId: null,
    });
    expect(first.body.id).toMatch(UUID_RE);
    expect(first.body.evidenceStorageKey).toMatch(
      new RegExp(
        `^users/${SEEDED.builderNcrUser.id}/[0-9a-f-]{36}\\.png$`,
      ),
    );
    const firstProofId = first.body.id as string;
    const firstRequestId = first.headers['x-request-id'] as string | undefined;

    // Duplicate idempotency key is rejected with 409 IDEMPOTENCY_CONFLICT.
    const duplicateIdempotency = await submitProof({
      fields: { utrReference: 'M5UTR9999' },
    });
    expectErrorEnvelope(duplicateIdempotency, 409, 'IDEMPOTENCY_CONFLICT');

    // Duplicate active UTR across any booking is rejected with 409 IDEMPOTENCY_CONFLICT.
    const duplicateUtr = await submitProof({
      bookingId: showcaseId,
      fields: {
        utrReference: 'm5utr0001',
        idempotencyKey: 'm5:proof:duplicate-utr',
      },
    });
    expectErrorEnvelope(duplicateUtr, 409, 'IDEMPOTENCY_CONFLICT');

    // A booking with an active pending proof cannot receive a second one.
    const pendingConflict = await submitProof({
      fields: {
        utrReference: 'M5UTR0002',
        idempotencyKey: 'm5:proof:pending-conflict',
      },
    });
    expectErrorEnvelope(pendingConflict, 409, 'INVALID_STATE_TRANSITION');

    const builderList = await request(server)
      .get(`/api/v1/builder/bookings/${bookingId}/payment-proofs`)
      .set('Authorization', `Bearer ${builderNcrToken}`);
    expect(builderList.status).toBe(200);
    expect(builderList.body.meta.total).toBe(1);
    expect(builderList.body.data[0].id).toBe(firstProofId);

    // Reject requires a reason and records reviewer metadata.
    const missingReason = await request(server)
      .post(`/api/v1/admin/bookings/${bookingId}/payment-proofs/${firstProofId}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expectErrorEnvelope(missingReason, 400, 'VALIDATION_ERROR');

    const rejectRes = await request(server)
      .post(`/api/v1/admin/bookings/${bookingId}/payment-proofs/${firstProofId}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'UTR was not legible on the uploaded proof.' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body).toMatchObject({
      id: firstProofId,
      status: 'REJECTED',
      reviewedBy: SEEDED.superAdmin.id,
      rejectionReason: 'UTR was not legible on the uploaded proof.',
      settlementLedgerEntryId: null,
    });
    expect(rejectRes.body.reviewedAt).toBeTruthy();
    const rejectRequestId = rejectRes.headers['x-request-id'] as string | undefined;

    const rejectAgain = await request(server)
      .post(`/api/v1/admin/bookings/${bookingId}/payment-proofs/${firstProofId}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Second rejection must not overwrite history.' });
    expectErrorEnvelope(rejectAgain, 409, 'INVALID_STATE_TRANSITION');

    const ledgerAfterReject = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM commission_ledger_entries WHERE booking_id = $1',
      [bookingId],
    );
    expect(ledgerAfterReject.rows[0].count).toBe(0);

    // Rejected UTR may be resubmitted under a new idempotency key with a fresh file.
    const second = await submitProof({
      fields: { idempotencyKey: 'm5:proof:second' },
      file: {
        buffer: TINY_PDF,
        filename: 'payment-proof.pdf',
        contentType: 'application/pdf',
      },
    });
    expect(second.status).toBe(201);
    expect(second.body).toMatchObject({
      bookingId,
      status: 'PENDING',
      utrReference: 'M5UTR0001',
      evidenceStorageKey: expect.stringMatching(
        new RegExp(
          `^users/${SEEDED.builderNcrUser.id}/[0-9a-f-]{36}\\.pdf$`,
        ),
      ),
    });
    const secondProofId = second.body.id as string;
    const secondRequestId = second.headers['x-request-id'] as string | undefined;

    // Private download: owning builder and MFA admin succeed; others are denied.
    const builderDownload = await request(server)
      .get(`/api/v1/builder/bookings/${bookingId}/payment-proofs/${secondProofId}/download`)
      .set('Authorization', `Bearer ${builderNcrToken}`);
    expect(builderDownload.status).toBe(200);
    expect(builderDownload.headers['content-type']).toContain('application/pdf');
    expect(builderDownload.headers['content-disposition']).toContain('attachment');
    expect(builderDownload.headers['cache-control']).toBe('private, no-store');
    expect(builderDownload.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.isBuffer(builderDownload.body)).toBe(true);
    expect((builderDownload.body as Buffer).equals(TINY_PDF)).toBe(true);

    const adminDownload = await request(server)
      .get(`/api/v1/admin/bookings/${bookingId}/payment-proofs/${secondProofId}/download`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDownload.status).toBe(200);
    expect(adminDownload.headers['cache-control']).toBe('private, no-store');

    const crossTenantDownload = await request(server)
      .get(`/api/v1/builder/bookings/${bookingId}/payment-proofs/${secondProofId}/download`)
      .set('Authorization', `Bearer ${builderGujToken}`);
    expectErrorEnvelope(crossTenantDownload, 403, 'CROSS_TENANT_FORBIDDEN');

    const partnerDownload = await request(server)
      .get(`/api/v1/builder/bookings/${bookingId}/payment-proofs/${secondProofId}/download`)
      .set('Authorization', `Bearer ${partnerAToken}`);
    expectErrorEnvelope(partnerDownload, 403, 'FORBIDDEN_ROLE');

    const idorDownload = await request(server)
      .get(
        `/api/v1/builder/bookings/${showcaseId}/payment-proofs/${secondProofId}/download`,
      )
      .set('Authorization', `Bearer ${builderNcrToken}`);
    expectErrorEnvelope(idorDownload, 404, 'NOT_FOUND');

    const unauthenticatedDownload = await request(server).get(
      `/api/v1/builder/bookings/${bookingId}/payment-proofs/${secondProofId}/download`,
    );
    expect(unauthenticatedDownload.status).toBe(401);

    // Partners cannot approve proofs.
    const partnerApprove = await request(server)
      .post(`/api/v1/admin/bookings/${bookingId}/payment-proofs/${secondProofId}/approve`)
      .set('Authorization', `Bearer ${partnerAToken}`);
    expectErrorEnvelope(partnerApprove, 403, 'FORBIDDEN_ROLE');

    const approveRes = await request(server)
      .post(`/api/v1/admin/bookings/${bookingId}/payment-proofs/${secondProofId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(approveRes.status).toBe(200);
    expect(approveRes.body).toMatchObject({
      id: secondProofId,
      status: 'APPROVED',
      reviewedBy: SEEDED.superAdmin.id,
      rejectionReason: null,
      linkedLedgerEntryId: expect.stringMatching(UUID_RE),
      settlementLedgerEntryId: expect.stringMatching(UUID_RE),
    });
    expect(approveRes.body.linkedLedgerEntryId).toBe(approveRes.body.settlementLedgerEntryId);
    expect(approveRes.body.ledgerEntry).toMatchObject({
      id: approveRes.body.linkedLedgerEntryId,
      bookingId,
      entryType: 'RECEIVED_FROM_BUILDER',
      bucket: 'PARTNER_RECEIVABLE',
      amountPaise: '35000000',
      paymentUtrReference: 'M5UTR0001',
      invoiceReference: 'M5INV-0001',
      paymentEvidenceStorageKey: second.body.evidenceStorageKey,
      idempotencyKey: `payment-proof:${secondProofId}:received-from-builder`,
      createdByUserId: SEEDED.superAdmin.id,
    });
    const approveRequestId = approveRes.headers['x-request-id'] as string | undefined;

    const settledProof = await pool.query<{
      status: string;
      settlement_ledger_entry_id: string | null;
      reviewed_by: string | null;
      rejection_reason: string | null;
    }>(
      `SELECT status::text AS status, settlement_ledger_entry_id, reviewed_by, rejection_reason
       FROM booking_payment_proofs WHERE id = $1`,
      [secondProofId],
    );
    expect(settledProof.rows[0]).toEqual({
      status: 'APPROVED',
      settlement_ledger_entry_id: approveRes.body.linkedLedgerEntryId,
      reviewed_by: SEEDED.superAdmin.id,
      rejection_reason: null,
    });

    // Approval appends exactly one RECEIVED_FROM_BUILDER row; no GST is auto-posted.
    const appendedLedger = await pool.query<{
      id: string;
      entry_type: string;
      bucket: string;
      amount_paise: string;
    }>(
      `SELECT id, entry_type::text AS entry_type, bucket::text AS bucket, amount_paise::text AS amount_paise
       FROM commission_ledger_entries WHERE booking_id = $1 ORDER BY entry_seq`,
      [bookingId],
    );
    expect(appendedLedger.rows).toHaveLength(1);
    expect(appendedLedger.rows[0]).toMatchObject({
      id: approveRes.body.linkedLedgerEntryId,
      entry_type: 'RECEIVED_FROM_BUILDER',
      bucket: 'PARTNER_RECEIVABLE',
      amount_paise: '35000000',
    });
    const gstRows = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM commission_ledger_entries
       WHERE booking_id = $1 AND entry_type = 'GST_COMPONENT'`,
      [bookingId],
    );
    expect(gstRows.rows[0].count).toBe(0);

    // Existing seed ledger rows are untouched (append-only).
    const showcaseLedgerAfter = await pool.query(
      `SELECT id, entry_seq::text AS entry_seq, entry_type, bucket, amount_paise::text AS amount_paise
       FROM commission_ledger_entries WHERE booking_id = $1 ORDER BY entry_seq`,
      [showcaseId],
    );
    expect(JSON.stringify(showcaseLedgerAfter.rows)).toBe(showcaseLedgerSnapshot);

    // Repeated approval / new proof after approval are rejected.
    const approveAgain = await request(server)
      .post(`/api/v1/admin/bookings/${bookingId}/payment-proofs/${secondProofId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`);
    expectErrorEnvelope(approveAgain, 409, 'INVALID_STATE_TRANSITION');

    const afterApprovedSubmit = await submitProof({
      fields: {
        utrReference: 'M5UTR0003',
        idempotencyKey: 'm5:proof:after-approved',
      },
    });
    expectErrorEnvelope(afterApprovedSubmit, 409, 'INVALID_STATE_TRANSITION');

    // The appended ledger row remains immutable at the database level.
    await expectPgImmutableFailure(
      pool,
      'UPDATE commission_ledger_entries SET amount_paise = 1 WHERE id = $1',
      [approveRes.body.linkedLedgerEntryId],
    );
    await expectPgImmutableFailure(
      pool,
      'DELETE FROM commission_ledger_entries WHERE id = $1',
      [approveRes.body.linkedLedgerEntryId],
    );

    // Audit trail records actor, previous/new status and request ID for every transition.
    const auditRows = await pool.query<{
      actor_user_id: string | null;
      action: string;
      before_json: Record<string, unknown> | null;
      after_json: Record<string, unknown> | null;
      request_id: string | null;
    }>(
      `SELECT actor_user_id, action, before_json, after_json, request_id
       FROM audit_logs
       WHERE entity_type = 'booking_payment_proof' AND entity_id IN ($1, $2)
       ORDER BY id`,
      [firstProofId, secondProofId],
    );
    expect(auditRows.rows).toHaveLength(4);
    expect(auditRows.rows.map((row) => row.action)).toEqual([
      'BOOKING_PAYMENT_PROOF_SUBMITTED',
      'BOOKING_PAYMENT_PROOF_REJECTED',
      'BOOKING_PAYMENT_PROOF_SUBMITTED',
      'BOOKING_PAYMENT_PROOF_APPROVED',
    ]);
    expect(auditRows.rows[0]).toMatchObject({
      actor_user_id: SEEDED.builderNcrUser.id,
      request_id: firstRequestId,
    });
    expect(auditRows.rows[0].after_json).toMatchObject({
      previousStatus: null,
      newStatus: 'PENDING',
    });
    expect(auditRows.rows[1]).toMatchObject({
      actor_user_id: SEEDED.superAdmin.id,
      request_id: rejectRequestId,
    });
    expect(auditRows.rows[1].before_json).toMatchObject({ status: 'PENDING' });
    expect(auditRows.rows[1].after_json).toMatchObject({
      previousStatus: 'PENDING',
      newStatus: 'REJECTED',
    });
    expect(auditRows.rows[2]).toMatchObject({
      actor_user_id: SEEDED.builderNcrUser.id,
      request_id: secondRequestId,
    });
    expect(auditRows.rows[3]).toMatchObject({
      actor_user_id: SEEDED.superAdmin.id,
      request_id: approveRequestId,
    });
    expect(auditRows.rows[3].before_json).toMatchObject({ status: 'PENDING' });
    expect(auditRows.rows[3].after_json).toMatchObject({
      previousStatus: 'PENDING',
      newStatus: 'APPROVED',
    });
  });
});
