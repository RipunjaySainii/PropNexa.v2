CREATE TABLE IF NOT EXISTS partner_saved_projects (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id      UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_partner_saved_project UNIQUE (partner_user_id, project_id)
);

CREATE INDEX IF NOT EXISTS idx_partner_saved_projects_user
  ON partner_saved_projects(partner_user_id, created_at DESC);
