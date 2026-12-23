-- Radio : identité stable des morceaux et conservation des passages sautés.
-- track_id : le contenu (le fichier envoyé) ; item_id : un passage dans la file (l'original ou une répétition) ; ni l'un ni l'autre ne change avec les numéros.
-- silence : segment muet inséré pendant une pause. upload_idx / track_len : envoi d'un morceau (renvoi sans doublon, morceau complet).
ALTER TABLE live_audio_segments
  ADD COLUMN track_id uuid, ADD COLUMN item_id uuid, ADD COLUMN upload_idx integer, ADD COLUMN track_len integer,
  ADD COLUMN silence boolean NOT NULL DEFAULT false, ADD COLUMN skipped boolean NOT NULL DEFAULT false;
-- Segments déjà en base : un identifiant par morceau.
WITH heads AS (SELECT session_id, seq, gen_random_uuid() AS id FROM live_audio_segments WHERE discontinuity)
UPDATE live_audio_segments g SET track_id = h.id, item_id = h.id
  FROM heads h WHERE h.session_id = g.session_id AND h.seq = (SELECT max(x.seq) FROM heads x WHERE x.session_id = g.session_id AND x.seq <= g.seq);

-- Passages retirés de la file (sautés) gardés tant que le morceau existe : pour revenir en arrière et pour les répétitions.
CREATE TABLE live_audio_parked (
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES live_audio_sessions(id) ON DELETE CASCADE,
  track_id uuid NOT NULL,
  pos_ms integer NOT NULL,
  duration_ms integer NOT NULL,
  upload_idx integer,
  data bytea NOT NULL CHECK (octet_length(data) BETWEEN 100 AND 250000),
  PRIMARY KEY (session_id, track_id, pos_ms)
);
ALTER TABLE live_audio_parked ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_audio_parked FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON live_audio_parked USING (church_id = app_current_church()) WITH CHECK (church_id = app_current_church());
GRANT SELECT, INSERT, UPDATE, DELETE ON live_audio_parked TO app_user;
CREATE INDEX live_audio_parked_church_idx ON live_audio_parked(church_id);
