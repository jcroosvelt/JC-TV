-- Radio : pause / reprise. En pause, l'horloge de la radio est figée à paused_at : plus rien ne passe à l'antenne ; à la reprise, ce qui n'est pas
-- encore passé est décalé de la durée de la pause. eff_now(session) = l'heure « vue » par la radio (figée si en pause, sinon maintenant).
ALTER TABLE live_audio_sessions ADD COLUMN paused_at timestamptz;
CREATE FUNCTION eff_now(sid uuid) RETURNS timestamptz LANGUAGE sql STABLE AS
  $$ SELECT COALESCE((SELECT paused_at FROM live_audio_sessions WHERE id = sid), now()) $$;
