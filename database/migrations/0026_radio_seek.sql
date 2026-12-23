-- Radio : position dans le morceau et déplacement dans un morceau (avancer / reculer).
-- pos_ms : position (en ms) du début du segment dans le morceau d'origine ; NULL = « depuis le début du morceau, sans saut » (déduite de start_ms).
-- splice : segment recopié pour un retour en arrière ; il n'est pas compté dans les plafonds de taille (60 Mo, 10 morceaux).
ALTER TABLE live_audio_segments ADD COLUMN pos_ms integer, ADD COLUMN splice boolean NOT NULL DEFAULT false;
