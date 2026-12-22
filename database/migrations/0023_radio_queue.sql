-- Radio « comme une vraie radio » : les morceaux envoyés forment une file d'attente lue à la suite, en temps réel.
-- air_at = instant où le segment passe à l'antenne ; le serveur n'annonce aux auditeurs que les segments déjà passés (liste HLS « live »).
ALTER TABLE live_audio_segments ADD COLUMN air_at timestamptz, ADD COLUMN track_title text NOT NULL DEFAULT '' CHECK (char_length(track_title) <= 200);
-- Marque de changement de morceau déjà sortis de la fenêtre (EXT-X-DISCONTINUITY-SEQUENCE).
ALTER TABLE live_audio_sessions ADD COLUMN disc_dropped integer NOT NULL DEFAULT 0;
