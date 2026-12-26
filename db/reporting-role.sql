-- Idempotent read-only reporting role for Metabase / BI analytics.
-- Usage:
--   1. Apply as a superuser or DB owner: psql "$DATABASE_URL" -f db/reporting-role.sql
--   2. Set a strong password and allow login when ready:
--      ALTER ROLE propnexa_reporting WITH LOGIN PASSWORD 'replace-with-strong-password';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'propnexa_reporting') THEN
    CREATE ROLE propnexa_reporting NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO propnexa_reporting;

-- Reference & taxonomy
GRANT SELECT ON TABLE
  languages,
  states,
  regions,
  cities,
  property_categories
TO propnexa_reporting;

-- Marketplace entities (excludes users auth secrets, refresh_sessions, otp_challenges, buyer_consents)
GRANT SELECT (id, role, full_name, status, created_at) ON TABLE users TO propnexa_reporting;
GRANT SELECT ON TABLE
  partner_profiles,
  agencies,
  builders,
  projects,
  project_units,
  partner_tiers_config,
  commission_mandates,
  leads,
  lead_commercial_terms,
  lead_status_history,
  lead_disputes,
  bookings,
  commission_ledger_entries,
  v_partner_commission_summary
TO propnexa_reporting;
