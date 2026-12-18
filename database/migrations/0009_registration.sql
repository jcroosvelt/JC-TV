-- Lot 11b : inscription libre des fidèles (ouverte par défaut, désactivable par l'administrateur).
ALTER TABLE church_settings ADD COLUMN registration_open boolean NOT NULL DEFAULT true;
ALTER TABLE consent_records DROP CONSTRAINT consent_records_purpose_check;
ALTER TABLE consent_records ADD CONSTRAINT consent_records_purpose_check CHECK (purpose IN ('public_prayer_sharing','terms_acceptance'));
