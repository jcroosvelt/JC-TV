-- Diffusion du son en direct depuis le tableau de bord, sans fournisseur externe : le navigateur envoie de courts segments MP3,
-- le serveur les republie en HLS « audio seul ». Les segments sont éphémères (purgés), rien n'est enregistré durablement.
CREATE TABLE live_audio_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  media_id uuid NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
  stream_key text NOT NULL UNIQUE CHECK (stream_key ~ '^[A-Za-z0-9_-]{20,64}$'),
  status text NOT NULL DEFAULT 'live' CHECK (status IN ('live','ended')),
  started_by uuid REFERENCES users(id) ON DELETE SET NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  last_segment_at timestamptz
);
CREATE UNIQUE INDEX live_audio_one_live_per_church ON live_audio_sessions(church_id) WHERE status = 'live';

CREATE TABLE live_audio_segments (
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES live_audio_sessions(id) ON DELETE CASCADE,
  seq bigint NOT NULL CHECK (seq >= 0),
  start_ms bigint NOT NULL CHECK (start_ms >= 0),
  duration_ms integer NOT NULL CHECK (duration_ms BETWEEN 1000 AND 15000),
  data bytea NOT NULL CHECK (octet_length(data) BETWEEN 100 AND 250000),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, seq)
);
CREATE INDEX live_audio_segments_church_idx ON live_audio_segments(church_id);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['live_audio_sessions','live_audio_segments'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (church_id = app_current_church()) WITH CHECK (church_id = app_current_church())', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON live_audio_sessions, live_audio_segments TO app_user;
