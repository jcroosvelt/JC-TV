-- Entrées de direct vidéo chez un fournisseur (Cloudflare Stream) pour OBS, régie vidéo ou caméra.
-- AUCUN secret ici : la clé d'émission (RTMPS/SRT) n'est jamais stockée, elle est relue chez le fournisseur à la demande de l'administrateur.
CREATE TABLE live_inputs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  media_id uuid NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider ~ '^[a-z0-9-]{2,30}$'),
  provider_uid text NOT NULL CHECK (provider_uid ~ '^[A-Za-z0-9_-]{4,80}$'),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (church_id, provider, provider_uid)
);
CREATE INDEX live_inputs_church_idx ON live_inputs(church_id, created_at DESC);
ALTER TABLE live_inputs ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_inputs FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON live_inputs USING (church_id = app_current_church()) WITH CHECK (church_id = app_current_church());
GRANT SELECT, INSERT, DELETE ON live_inputs TO app_user;
