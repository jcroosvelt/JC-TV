-- Mot de passe oublié sans fournisseur d'e-mails : le fidèle signale sa demande dans l'app, l'administrateur génère un lien à usage unique
-- (valable 24 h) et le lui transmet. Le jeton n'est jamais stocké en clair (empreinte SHA-256).
CREATE TABLE password_reset_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','issued','dismissed','done')),
  token_hash text UNIQUE,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  handled_by uuid REFERENCES users(id) ON DELETE SET NULL,
  handled_at timestamptz
);
CREATE INDEX password_reset_requests_idx ON password_reset_requests(church_id, status, created_at DESC);
CREATE INDEX password_reset_requests_user_idx ON password_reset_requests(user_id);

ALTER TABLE password_reset_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_reset_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON password_reset_requests USING (church_id = app_current_church()) WITH CHECK (church_id = app_current_church());
GRANT SELECT, INSERT, UPDATE ON password_reset_requests TO app_user;
