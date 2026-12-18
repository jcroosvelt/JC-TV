-- Lot 11 : notifications (push + boîte in-app), chat des directs, modération.
-- Aucun secret ici : les identifiants du fournisseur de push (FCM, APNs) vivent dans les variables d'environnement du serveur.
-- Le texte visible d'une notification est public par nature : les contraintes l'empêchent d'être long, et le code refuse tout contenu de demandes confidentielles.

-- Appareils : un jeton par appareil et par église. Le jeton est révoqué (invalidated_at) dès que le fournisseur le déclare invalide.
CREATE TABLE notification_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform text NOT NULL CHECK (platform IN ('android','ios','web')),
  token text NOT NULL CHECK (char_length(token) BETWEEN 20 AND 4096),
  locale text NOT NULL DEFAULT 'fr' CHECK (locale ~ '^[a-z]{2,3}$'),
  app_version text CHECK (app_version IS NULL OR char_length(app_version) <= 40),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  invalidated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (church_id, token)
);
CREATE INDEX notification_devices_user_idx ON notification_devices(church_id, user_id) WHERE invalidated_at IS NULL;

-- Préférences par catégorie : l'absence de ligne = activé (sauf désabonnement explicite).
CREATE TABLE notification_preferences (
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('announcements','live','events','daily')),
  enabled boolean NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (church_id, user_id, category)
);

-- Campagnes : message court, public, par catégorie, avec public cible (tous / inscrits à un événement / langue).
CREATE TABLE notification_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('announcements','live','events','daily')),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 80),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 240),
  audience text NOT NULL DEFAULT 'all' CHECK (audience IN ('all','event','language')),
  event_id uuid,
  language text CHECK (language IS NULL OR language ~ '^[a-z]{2,3}$'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','scheduled','sending','sent','cancelled')),
  scheduled_at timestamptz,
  sent_at timestamptz,
  recipients int NOT NULL DEFAULT 0, delivered int NOT NULL DEFAULT 0, failed int NOT NULL DEFAULT 0, invalid_tokens int NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (event_id, church_id) REFERENCES events(id, church_id) ON DELETE CASCADE,
  CHECK ((audience = 'event') = (event_id IS NOT NULL)),
  CHECK ((audience = 'language') = (language IS NOT NULL))
);
CREATE INDEX notification_campaigns_idx ON notification_campaigns(church_id, status, scheduled_at);
ALTER TABLE notification_campaigns ADD CONSTRAINT notification_campaigns_uk UNIQUE (id, church_id);

-- Journal d'envoi (par appareil). Sert aux échecs, aux jetons invalides et à l'audit ; jamais de contenu confidentiel.
CREATE TABLE notification_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  campaign_id uuid NOT NULL,
  device_id uuid NOT NULL REFERENCES notification_devices(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','invalid_token')),
  error text CHECK (error IS NULL OR char_length(error) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (campaign_id, church_id) REFERENCES notification_campaigns(id, church_id) ON DELETE CASCADE,
  UNIQUE (campaign_id, device_id)
);

-- Chat des directs.
ALTER TABLE media_items ADD CONSTRAINT media_items_id_church_uk UNIQUE (id, church_id);
CREATE TABLE live_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  media_id uuid NOT NULL,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  author_name text NOT NULL CHECK (char_length(author_name) BETWEEN 1 AND 100),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 500),
  status text NOT NULL DEFAULT 'visible' CHECK (status IN ('visible','hidden')),
  hidden_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (media_id, church_id) REFERENCES media_items(id, church_id) ON DELETE CASCADE
);
CREATE INDEX live_chat_list_idx ON live_chat_messages(church_id, media_id, created_at);
ALTER TABLE live_chat_messages ADD CONSTRAINT live_chat_messages_uk UNIQUE (id, church_id);

-- Blocage entre membres (masque les messages d'un autre membre pour soi).
CREATE TABLE chat_user_blocks (
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  blocker_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (church_id, blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);

-- Sanctions de modération (mute = lecture seule, ban = plus d'accès au chat). Temporaires ou permanentes ; révocables.
CREATE TABLE chat_sanctions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('mute','ban')),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 300),
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_sanctions_user_idx ON chat_sanctions(church_id, user_id) WHERE revoked_at IS NULL;

CREATE TABLE moderation_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  message_id uuid NOT NULL,
  reporter_id uuid REFERENCES users(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (reason IN ('abuse','spam','inappropriate','other')),
  details text NOT NULL DEFAULT '' CHECK (char_length(details) <= 500),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','actioned','dismissed')),
  handled_by uuid REFERENCES users(id) ON DELETE SET NULL,
  handled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (message_id, church_id) REFERENCES live_chat_messages(id, church_id) ON DELETE CASCADE,
  UNIQUE (message_id, reporter_id)
);
CREATE INDEX moderation_reports_idx ON moderation_reports(church_id, status, created_at);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['notification_devices','notification_preferences','notification_campaigns','notification_deliveries',
                           'live_chat_messages','chat_user_blocks','chat_sanctions','moderation_reports'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (church_id = app_current_church()) WITH CHECK (church_id = app_current_church())', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON notification_devices, notification_preferences, chat_user_blocks, live_chat_messages TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON notification_campaigns TO app_user;
GRANT SELECT, INSERT, UPDATE ON notification_deliveries, moderation_reports TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON chat_sanctions TO app_user;   -- DELETE : effacement de compte
GRANT DELETE ON notification_deliveries TO app_user;   -- purge de rétention
