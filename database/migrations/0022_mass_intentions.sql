-- Intentions de messe : distinctes des dons. Types de messe et circonstances sont gérés par l'église (ajout, masquage, suppression).
-- Les libellés choisis sont copiés dans la demande (instantané) : modifier ou supprimer une option ne change pas l'historique.
CREATE TABLE mass_intention_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('type','circumstance')),
  label text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 100),
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 100000),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (church_id, kind, label)
);
CREATE TABLE mass_intentions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  type_label text NOT NULL CHECK (char_length(btrim(type_label)) BETWEEN 1 AND 100),
  circumstance_label text NOT NULL DEFAULT '' CHECK (char_length(circumstance_label) <= 100),
  for_whom text NOT NULL CHECK (char_length(btrim(for_whom)) BETWEEN 1 AND 300),      -- pour qui / pour quelle personne
  details text NOT NULL DEFAULT '' CHECK (char_length(details) <= 2000),
  preferred_date date,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','scheduled','celebrated','cancelled')),
  scheduled_date date,
  response text NOT NULL DEFAULT '' CHECK (char_length(response) <= 1000),             -- message visible par le fidèle (ex. « célébrée le … »)
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mass_intentions_church_idx ON mass_intentions(church_id, status, created_at DESC);
CREATE INDEX mass_intentions_user_idx ON mass_intentions(church_id, user_id, created_at DESC);
ALTER TABLE church_settings ADD COLUMN mass_defaults_seeded boolean NOT NULL DEFAULT false;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['mass_intention_options','mass_intentions'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (church_id = app_current_church()) WITH CHECK (church_id = app_current_church())', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON mass_intention_options TO app_user;
GRANT SELECT, INSERT, UPDATE ON mass_intentions TO app_user;
