-- Bibliothèque de prières de l'église (Notre Père, Je vous salue Marie…), gérée par l'administration.
-- Aucun texte n'est fourni par défaut : l'église saisit ou importe ses textes (traduction liturgique à sa charge).
CREATE TABLE prayer_library (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 150),
  category text NOT NULL DEFAULT 'Prières essentielles' CHECK (char_length(btrim(category)) BETWEEN 1 AND 60),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 20000),
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 100000),
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX prayer_library_idx ON prayer_library(church_id, status, category, sort_order, title);
ALTER TABLE prayer_library ENABLE ROW LEVEL SECURITY;
ALTER TABLE prayer_library FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON prayer_library USING (church_id = app_current_church()) WITH CHECK (church_id = app_current_church());
GRANT SELECT, INSERT, UPDATE, DELETE ON prayer_library TO app_user;
