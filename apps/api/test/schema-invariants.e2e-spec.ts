import { is } from 'drizzle-orm';
import { PgTable, getTableConfig } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import { SEED_IDS, SEEDED } from '../src/db/seed-fixtures';

const EXPECTED_TRIGGERS = [
  'trg_protect_commission_mandate',
  'trg_no_delete_commission_mandate',
  'trg_protect_buyer_consent',
  'trg_no_delete_buyer_consent',
  'trg_immutable_lead_commercial_terms',
  'trg_immutable_lead_status_history',
  'trg_protect_booking_tier_lock',
  'trg_immutable_commission_ledger',
  'trg_immutable_audit_logs',
  'trg_no_delete_data_rights_requests',
];

const PROBE_DATA_RIGHTS_REQUEST_ID = '90000000-0000-4000-8000-000000000001';

const MUTATION_CASES: Array<{ trigger: string; label: string; sql: string; values: unknown[] }> = [
  {
    trigger: 'trg_protect_commission_mandate',
    label: 'UPDATE commission_mandates.builder_commission_bps',
    sql: 'UPDATE commission_mandates SET builder_commission_bps = 999 WHERE id = $1',
    values: [SEED_IDS.mandates.p1Platform],
  },
  {
    trigger: 'trg_no_delete_commission_mandate',
    label: 'DELETE commission_mandates',
    sql: 'DELETE FROM commission_mandates WHERE id = $1',
    values: [SEED_IDS.mandates.p1Platform],
  },
  {
    trigger: 'trg_protect_buyer_consent',
    label: 'UPDATE buyer_consents.consent_version',
    sql: "UPDATE buyer_consents SET consent_version = 'tampered' WHERE id = $1",
    values: [SEED_IDS.buyerConsents.submitted],
  },
  {
    trigger: 'trg_no_delete_buyer_consent',
    label: 'DELETE buyer_consents',
    sql: 'DELETE FROM buyer_consents WHERE id = $1',
    values: [SEED_IDS.buyerConsents.submitted],
  },
  {
    trigger: 'trg_immutable_lead_commercial_terms',
    label: 'UPDATE lead_commercial_terms',
    sql: 'UPDATE lead_commercial_terms SET builder_commission_bps = 999 WHERE id = $1',
    values: [SEED_IDS.leadCommercialTerms.submitted],
  },
  {
    trigger: 'trg_immutable_lead_status_history',
    label: 'DELETE lead_status_history',
    sql: "DELETE FROM lead_status_history WHERE lead_id = $1 AND to_status = 'SUBMITTED'",
    values: [SEED_IDS.leads.submitted],
  },
  {
    trigger: 'trg_protect_booking_tier_lock',
    label: 'UPDATE bookings.locked_partner_tier',
    sql: "UPDATE bookings SET locked_partner_tier = 'PLATINUM' WHERE id = $1",
    values: [SEED_IDS.bookings.showcase],
  },
  {
    trigger: 'trg_immutable_commission_ledger',
    label: 'UPDATE commission_ledger_entries',
    sql: 'UPDATE commission_ledger_entries SET amount_paise = 1 WHERE id = $1',
    values: [SEED_IDS.ledger.estimated],
  },
  {
    trigger: 'trg_immutable_audit_logs',
    label: 'DELETE audit_logs',
    sql: "DELETE FROM audit_logs WHERE action = 'SEED_COMPLETED'",
    values: [],
  },
  {
    trigger: 'trg_no_delete_data_rights_requests',
    label: 'DELETE data_rights_requests',
    sql: 'DELETE FROM data_rights_requests WHERE id = $1',
    values: [PROBE_DATA_RIGHTS_REQUEST_ID],
  },
];

describe('Database schema and seed invariants (e2e)', () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await pool.query(
      `INSERT INTO data_rights_requests
         (id, requester_user_id, requester_role, request_type, notes)
       VALUES ($1, $2, 'PROPERTY_CONSULTANT', 'ERASURE', 'Probe row for immutable delete invariant.')
       ON CONFLICT (id) DO NOTHING`,
      [PROBE_DATA_RIGHTS_REQUEST_ID, SEEDED.partnerA.id],
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  it('creates all 34 base tables, the summary view, the partial unique index and all 10 protection triggers', async () => {
    const tableCount = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
    );
    expect(tableCount.rows[0].count).toBe(34);

    const views = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.views WHERE table_schema = 'public'`,
    );
    expect(views.rows.map((row) => row.table_name)).toContain('v_partner_commission_summary');

    const index = await pool.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes
       WHERE schemaname = 'public' AND indexname = 'uq_active_lead_per_project_buyer'`,
    );
    expect(index.rowCount).toBe(1);
    expect(index.rows[0].indexdef).toContain('CREATE UNIQUE INDEX');
    expect(index.rows[0].indexdef).toContain('WHERE');
    expect(index.rows[0].indexdef).toContain("'SUBMITTED'");
    expect(index.rows[0].indexdef).toContain("'DISPUTED'");

    const proofUtrIndex = await pool.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes
       WHERE schemaname = 'public' AND indexname = 'uq_booking_payment_proof_utr_active'`,
    );
    expect(proofUtrIndex.rowCount).toBe(1);
    const proofUtrIndexDef = proofUtrIndex.rows[0].indexdef.toLowerCase();
    expect(proofUtrIndexDef).toContain('create unique index');
    expect(proofUtrIndexDef).toContain('upper(btrim((utr_reference)::text))');
    expect(proofUtrIndexDef).toContain('where');
    expect(proofUtrIndexDef).toContain("'rejected'");

    const triggers = await pool.query<{ tgname: string }>(
      `SELECT t.tgname
       FROM pg_trigger t
       JOIN pg_class c ON c.oid = t.tgrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND NOT t.tgisinternal`,
    );
    const names = triggers.rows.map((row) => row.tgname);
    for (const expected of EXPECTED_TRIGGERS) {
      expect(names).toContain(expected);
    }
  });

  it('mirrors every table, column and enum from db/schema.sql in the Drizzle schema', async () => {
    const columnRows = await pool.query<{ table_name: string; column_name: string }>(
      `SELECT c.table_name, c.column_name
       FROM information_schema.columns c
       JOIN information_schema.tables t
         ON t.table_schema = c.table_schema AND t.table_name = c.table_name
       WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'`,
    );
    const dbColumns = new Map<string, Set<string>>();
    for (const row of columnRows.rows) {
      const existing = dbColumns.get(row.table_name) ?? new Set<string>();
      existing.add(row.column_name);
      dbColumns.set(row.table_name, existing);
    }

    const drizzleTables = Object.values(schema)
      .filter((value) => is(value, PgTable))
      .map((value) => value as PgTable);
    expect(drizzleTables).toHaveLength(34);
    expect(dbColumns.size).toBe(34);
    for (const table of drizzleTables) {
      const config = getTableConfig(table);
      const dbTableColumns = dbColumns.get(config.name);
      expect(dbTableColumns, `missing table ${config.name}`).toBeDefined();
      const drizzleColumnNames = new Set(config.columns.map((column) => column.name));
      expect(drizzleColumnNames, `column mismatch in ${config.name}`).toEqual(dbTableColumns);
    }

    const enumRows = await pool.query<{ typname: string; labels: string[] }>(
      `SELECT t.typname, array_agg(e.enumlabel ORDER BY e.enumsortorder)::text[] AS labels
       FROM pg_type t
       JOIN pg_enum e ON e.enumtypid = t.oid
       JOIN pg_namespace n ON n.oid = t.typnamespace
       WHERE n.nspname = 'public'
       GROUP BY t.typname`,
    );
    const dbEnums = new Map(enumRows.rows.map((row) => [row.typname, row.labels]));
    const drizzleEnums: Array<{ enumName: string; enumValues: readonly string[] }> = [];
    for (const value of Object.values(schema)) {
      if (
        (typeof value === 'object' || typeof value === 'function') &&
        value !== null &&
        'enumName' in value &&
        'enumValues' in value
      ) {
        drizzleEnums.push(value as { enumName: string; enumValues: readonly string[] });
      }
    }
    expect(drizzleEnums).toHaveLength(30);
    expect(dbEnums.size).toBe(30);
    for (const enumDef of drizzleEnums) {
      expect(dbEnums.get(enumDef.enumName), `missing enum ${enumDef.enumName}`).toEqual([
        ...enumDef.enumValues,
      ]);
    }
  });

  it('rejects duplicate active leads per project/buyer via the partial unique index', async () => {
    // Competing rejected lead shares project + buyer phone hash with an active disputed lead.
    await expect(
      pool.query(`UPDATE leads SET status = 'SUBMITTED' WHERE id = $1`, [
        SEED_IDS.leads.competingRejected,
      ]),
    ).rejects.toMatchObject({
      code: '23505',
      constraint: 'uq_active_lead_per_project_buyer',
    });
  });

  it.each(MUTATION_CASES)(
    'rejects forbidden mutation ($label) through $trigger',
    async ({ sql, values }) => {
      await expect(pool.query(sql, values)).rejects.toMatchObject({ code: '55000' });
    },
  );

  it('seeds the showcase projects, mandates, partners, leads, bookings and ledger idempotently', async () => {
    const projectStats = await pool.query<{ total: number; live: number; live_categories: number }>(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE approval_status = 'LIVE')::int AS live,
              count(DISTINCT category_id) FILTER (WHERE approval_status = 'LIVE')::int AS live_categories
       FROM projects`,
    );
    expect(projectStats.rows[0]).toEqual({ total: 5, live: 4, live_categories: 4 });

    const mandates = await pool.query<{
      route: string;
      builder_commission_bps: number;
      base_platform_retention_bps: number;
      count: number;
    }>(
      `SELECT route, builder_commission_bps, base_platform_retention_bps, count(*)::int AS count
       FROM commission_mandates
       WHERE is_active = true
       GROUP BY route, builder_commission_bps, base_platform_retention_bps
       ORDER BY route`,
    );
    expect(mandates.rows).toEqual([
      { route: 'DIRECT', builder_commission_bps: 250, base_platform_retention_bps: 0, count: 4 },
      { route: 'PLATFORM', builder_commission_bps: 350, base_platform_retention_bps: 1000, count: 4 },
    ]);

    const leadStatuses = await pool.query<{ status: string }>(
      `SELECT DISTINCT status::text AS status FROM leads`,
    );
    const statusSet = leadStatuses.rows.map((row) => row.status);
    for (const expected of ['SUBMITTED', 'ACCEPTED', 'REJECTED', 'BOOKED', 'DISPUTED']) {
      expect(statusSet).toContain(expected);
    }

    const openDisputes = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM lead_disputes
       WHERE status = 'OPEN' AND category = 'DUPLICATE_OWNERSHIP' AND competing_lead_id IS NOT NULL`,
    );
    expect(openDisputes.rows[0].count).toBe(1);

    const partnerBBookings = await pool.query<{
      locked_partner_tier: string;
      locked_rolling_bookings_count: number;
    }>(
      `SELECT locked_partner_tier, locked_rolling_bookings_count
       FROM bookings
       WHERE partner_user_id = $1
         AND status = 'VERIFIED'
         AND verified_at >= NOW() - INTERVAL '90 days'
       ORDER BY locked_rolling_bookings_count`,
      [SEEDED.partnerB.id],
    );
    expect(partnerBBookings.rows).toEqual([
      { locked_partner_tier: 'STANDARD', locked_rolling_bookings_count: 0 },
      { locked_partner_tier: 'STANDARD', locked_rolling_bookings_count: 1 },
      { locked_partner_tier: 'STANDARD', locked_rolling_bookings_count: 2 },
    ]);

    const partnerBTier = await pool.query<{ current_tier_cache: string }>(
      `SELECT current_tier_cache FROM partner_profiles WHERE user_id = $1`,
      [SEEDED.partnerB.id],
    );
    expect(partnerBTier.rows[0].current_tier_cache).toBe('GOLD');

    const ledgerRows = await pool.query<{
      entry_type: string;
      bucket: string;
      amount_paise: string;
    }>(
      `SELECT entry_type::text, bucket::text, amount_paise::text
       FROM commission_ledger_entries
       WHERE booking_id = $1
       ORDER BY entry_seq`,
      [SEED_IDS.bookings.showcase],
    );
    expect(
      ledgerRows.rows.map((row) => ({
        entryType: row.entry_type,
        bucket: row.bucket,
        amountPaise: row.amount_paise,
      })),
    ).toEqual([
      { entryType: 'ESTIMATED', bucket: 'PARTNER_RECEIVABLE', amountPaise: '31500000' },
      { entryType: 'REVERSAL', bucket: 'PARTNER_RECEIVABLE', amountPaise: '-31500000' },
      { entryType: 'APPROVED', bucket: 'PARTNER_RECEIVABLE', amountPaise: '31500000' },
      { entryType: 'APPROVED', bucket: 'PLATFORM_FEE', amountPaise: '3500000' },
      { entryType: 'TDS_DEDUCTION', bucket: 'TAX_DEDUCTION', amountPaise: '-1575000' },
      { entryType: 'PAID_TO_PARTNER', bucket: 'SETTLEMENT_OUTFLOW', amountPaise: '-29925000' },
    ]);

    const summary = await pool.query<{
      estimated_raw_paise: string;
      approved_paise: string;
      adjustments_reversals_paise: string;
      tax_deductions_paise: string;
      paid_out_paise: string;
      net_open_balance_paise: string;
    }>(
      `SELECT estimated_raw_paise::text, approved_paise::text, adjustments_reversals_paise::text,
              tax_deductions_paise::text, paid_out_paise::text, net_open_balance_paise::text
       FROM v_partner_commission_summary
       WHERE partner_user_id = $1`,
      [SEEDED.partnerB.id],
    );
    expect(summary.rows[0]).toEqual({
      estimated_raw_paise: '31500000',
      approved_paise: '31500000',
      adjustments_reversals_paise: '-31500000',
      tax_deductions_paise: '-1575000',
      paid_out_paise: '29925000',
      net_open_balance_paise: '0',
    });
  });
});
