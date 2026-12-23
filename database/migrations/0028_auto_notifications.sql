-- Notifications automatiques : envoi à une seule personne (commande, demande pastorale), anti-doublon, interrupteurs par église.
ALTER TABLE notification_campaigns
  ADD COLUMN user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  ADD COLUMN dedupe_key text CHECK (dedupe_key IS NULL OR char_length(dedupe_key) <= 120),
  ADD COLUMN automatic boolean NOT NULL DEFAULT false;
ALTER TABLE notification_campaigns DROP CONSTRAINT notification_campaigns_category_check, DROP CONSTRAINT notification_campaigns_audience_check;
ALTER TABLE notification_campaigns
  ADD CONSTRAINT notification_campaigns_category_check CHECK (category IN ('announcements','live','events','daily','personal')),
  ADD CONSTRAINT notification_campaigns_audience_check CHECK (audience IN ('all','event','language','user')),
  ADD CONSTRAINT notification_campaigns_user_check CHECK ((audience = 'user') = (user_id IS NOT NULL));
CREATE UNIQUE INDEX notification_campaigns_dedupe_idx ON notification_campaigns(church_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
ALTER TABLE church_settings ADD COLUMN auto_notifications jsonb NOT NULL DEFAULT '{}'::jsonb;
