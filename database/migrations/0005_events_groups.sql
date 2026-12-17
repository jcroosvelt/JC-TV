-- Lot 8 : événements (avec inscriptions) et groupes / ministères.
CREATE TABLE events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 10000),
  location text NOT NULL DEFAULT '' CHECK (char_length(location) <= 300),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  capacity integer CHECK (capacity IS NULL OR capacity BETWEEN 1 AND 100000),   -- NULL = illimité
  registration_open boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','cancelled')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR ends_at >= starts_at),
  UNIQUE (id, church_id)
);
CREATE INDEX events_list_idx ON events(church_id, status, starts_at);

CREATE TABLE event_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  event_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, user_id),
  FOREIGN KEY (event_id, church_id) REFERENCES events(id, church_id) ON DELETE CASCADE   -- l'événement doit être de la même église
);

CREATE TABLE church_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 150),
  kind text NOT NULL DEFAULT 'group' CHECK (kind IN ('group','ministry')),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 5000),
  schedule text NOT NULL DEFAULT '' CHECK (char_length(schedule) <= 300),          -- ex. « Jeudi 18 h 30 »
  location text NOT NULL DEFAULT '' CHECK (char_length(location) <= 300),
  contact text NOT NULL DEFAULT '' CHECK (char_length(contact) <= 300),            -- contact public choisi par l'église
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX church_groups_list_idx ON church_groups(church_id, status, name);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['events','event_registrations','church_groups'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (church_id = app_current_church()) WITH CHECK (church_id = app_current_church())', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON events, church_groups TO app_user;
GRANT SELECT, INSERT, DELETE ON event_registrations TO app_user;
