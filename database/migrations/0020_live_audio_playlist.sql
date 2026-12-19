-- Mode « liste de lecture » : des fichiers audio (musique) envoyés d'avance par l'administrateur, publiés d'un bloc puis supprimés à la fin.
ALTER TABLE live_audio_sessions
  ADD COLUMN mode text NOT NULL DEFAULT 'live' CHECK (mode IN ('live','playlist')),
  ADD COLUMN ready_at timestamptz,
  ADD COLUMN expires_at timestamptz;
ALTER TABLE live_audio_segments ADD COLUMN discontinuity boolean NOT NULL DEFAULT false;
ALTER TABLE live_audio_segments DROP CONSTRAINT live_audio_segments_duration_ms_check;
ALTER TABLE live_audio_segments ADD CONSTRAINT live_audio_segments_duration_ms_check CHECK (duration_ms BETWEEN 100 AND 15000);
