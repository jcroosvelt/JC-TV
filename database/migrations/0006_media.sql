-- Lot 9 : médias (directs, radio, enseignements/replays). Les droits d'usage sont OBLIGATOIRES (comme pour les textes bibliques).
-- Aucun secret ici : jamais de clé de diffusion (RTMP/WHIP) en base ; seules des adresses de LECTURE https.
CREATE TABLE media_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('live','radio','teaching')),            -- teaching = enseignement ou replay
  media_type text NOT NULL DEFAULT 'video' CHECK (media_type IN ('video','audio')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 5000),
  speaker text NOT NULL DEFAULT '' CHECK (char_length(speaker) <= 200),
  playback_url text NOT NULL CHECK (playback_url ~ '^https://[^\s]+$' AND char_length(playback_url) <= 2000),
  thumbnail_url text CHECK (thumbnail_url IS NULL OR (thumbnail_url ~ '^https://[^\s]+$' AND char_length(thumbnail_url) <= 2000)),
  rights text NOT NULL CHECK (char_length(btrim(rights)) BETWEEN 1 AND 500),  -- droits : propriété, licence, autorisation de diffusion
  live_status text CHECK (live_status IN ('scheduled','live','ended')),
  scheduled_at timestamptz,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  published_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'live') = (live_status IS NOT NULL))                        -- l'état de direct n'existe que pour un direct
);
CREATE INDEX media_items_list_idx ON media_items(church_id, kind, status, published_at DESC);
ALTER TABLE media_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_items FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON media_items USING (church_id = app_current_church()) WITH CHECK (church_id = app_current_church());
GRANT SELECT, INSERT, UPDATE ON media_items TO app_user;
