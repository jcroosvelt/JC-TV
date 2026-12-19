-- Lectures du jour structurées : sections (première lecture, psaume, deuxième lecture, évangile) et contexte liturgique.
-- Nullables : une lecture saisie à la main reste un simple texte (body), comme avant.
ALTER TABLE daily_readings ADD COLUMN sections jsonb CHECK (sections IS NULL OR jsonb_typeof(sections) = 'array');
ALTER TABLE daily_readings ADD COLUMN context jsonb CHECK (context IS NULL OR jsonb_typeof(context) = 'object');
