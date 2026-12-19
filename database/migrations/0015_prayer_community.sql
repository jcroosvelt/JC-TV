-- Mur de prière communautaire : visible par tous les membres connectés, commentaires, « Je vais prier pour vous », pseudo par église.
ALTER TABLE memberships ADD COLUMN pseudo text CHECK (pseudo IS NULL OR (char_length(pseudo) BETWEEN 2 AND 30 AND pseudo ~ '^[[:alnum:]][[:alnum:] ._-]*$'));
CREATE UNIQUE INDEX memberships_pseudo_uniq ON memberships(church_id, lower(pseudo)) WHERE pseudo IS NOT NULL;

CREATE TABLE prayer_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  request_id uuid NOT NULL REFERENCES prayer_requests(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX prayer_comments_idx ON prayer_comments(church_id, request_id, created_at);

CREATE TABLE prayer_support (
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  request_id uuid NOT NULL REFERENCES prayer_requests(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (request_id, user_id)
);
CREATE INDEX prayer_support_church_idx ON prayer_support(church_id);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['prayer_comments','prayer_support'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (church_id = app_current_church()) WITH CHECK (church_id = app_current_church())', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, DELETE ON prayer_comments, prayer_support TO app_user;
