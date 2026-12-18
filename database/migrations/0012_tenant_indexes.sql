-- Lot 14 : index dont la première colonne est church_id sur les tables par église qui n'en avaient pas
-- (l'isolation par ligne ajoute « church_id = église courante » à chaque requête ; sans index adapté, la lecture grossit avec TOUTES les églises).
CREATE INDEX IF NOT EXISTS consent_records_church_user_idx ON consent_records(church_id, user_id);
CREATE INDEX IF NOT EXISTS data_export_requests_church_user_idx ON data_export_requests(church_id, user_id);
CREATE INDEX IF NOT EXISTS event_registrations_church_event_idx ON event_registrations(church_id, event_id);
CREATE INDEX IF NOT EXISTS invitations_church_idx ON invitations(church_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notification_deliveries_church_campaign_idx ON notification_deliveries(church_id, campaign_id);
CREATE INDEX IF NOT EXISTS role_permissions_church_role_idx ON role_permissions(church_id, role_id);
CREATE INDEX IF NOT EXISTS sessions_church_user_idx ON sessions(church_id, user_id);
