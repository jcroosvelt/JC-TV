-- Radio : répétition (boucle) et fin automatique des directs YouTube.
-- loop_mode : off = rien ne se répète ; one = le morceau à l'antenne se répète ; all = toute la liste se répète.
-- Les morceaux envoyés par l'administrateur (loop_src NULL) sont gardés tant que la boucle est active ; leurs copies (loop_src = numéro du morceau d'origine)
-- sont créées par le serveur au fil de l'eau et effacées comme les autres après passage.
ALTER TABLE live_audio_sessions ADD COLUMN loop_mode text NOT NULL DEFAULT 'off' CHECK (loop_mode IN ('off','one','all'));
ALTER TABLE live_audio_segments ADD COLUMN loop_src integer;

-- Direct YouTube : le serveur vérifie de temps en temps que le direct est toujours en cours ; il ne le termine qu'après plusieurs constats de fin d'affilée.
ALTER TABLE media_items ADD COLUMN live_checked_at timestamptz, ADD COLUMN live_end_checks smallint NOT NULL DEFAULT 0;
