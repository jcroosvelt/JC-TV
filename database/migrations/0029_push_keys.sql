-- Clés des notifications web (VAPID), créées par le serveur au premier besoin. La clé privée est chiffrée avec un secret qui n'est pas dans la base.
CREATE TABLE push_keys (
  church_id uuid PRIMARY KEY REFERENCES churches(id) ON DELETE CASCADE,
  public_key text NOT NULL CHECK (char_length(public_key) BETWEEN 60 AND 120),
  private_key_enc text NOT NULL CHECK (char_length(private_key_enc) BETWEEN 40 AND 300),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE push_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON push_keys USING (church_id = app_current_church()) WITH CHECK (church_id = app_current_church());
GRANT SELECT, INSERT, UPDATE ON push_keys TO app_user;
