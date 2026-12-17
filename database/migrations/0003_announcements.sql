-- Lot 5 : annonces (premier contenu réel).
CREATE TABLE announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 10000),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  urgent boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);
CREATE INDEX announcements_list_idx ON announcements(church_id, status, published_at DESC);
ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE announcements FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON announcements USING (church_id = app_current_church()) WITH CHECK (church_id = app_current_church());
GRANT SELECT, INSERT, UPDATE ON announcements TO app_user;
