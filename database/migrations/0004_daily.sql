-- Lot 7 : lecture du jour, méditation, commentaire, prière du jour.
-- La traduction et la source sont OBLIGATOIRES : aucun texte biblique sans provenance (ADR-002).
CREATE TABLE daily_readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  reading_date date NOT NULL,
  reference text NOT NULL CHECK (char_length(reference) BETWEEN 1 AND 200),
  translation text NOT NULL CHECK (char_length(translation) BETWEEN 1 AND 100),
  source text NOT NULL CHECK (char_length(source) BETWEEN 1 AND 300),     -- licence / provenance du texte
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 20000),
  meditation text NOT NULL DEFAULT '' CHECK (char_length(meditation) <= 10000),
  commentary text NOT NULL DEFAULT '' CHECK (char_length(commentary) <= 10000),
  commentary_author text NOT NULL DEFAULT '' CHECK (char_length(commentary_author) <= 200),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (church_id, reading_date)
);

CREATE TABLE daily_prayers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  prayer_date date NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 10000),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (church_id, prayer_date)
);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['daily_readings','daily_prayers'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (church_id = app_current_church()) WITH CHECK (church_id = app_current_church())', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON daily_readings, daily_prayers TO app_user;
