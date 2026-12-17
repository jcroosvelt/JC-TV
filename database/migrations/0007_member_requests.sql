-- Lot 10 : espace membre, intentions de prière, assistance pastorale, consentements, export et suppression de données.
-- Confidentialité par défaut : une demande n'est visible que par son auteur et par les titulaires de requests.read.
INSERT INTO permissions VALUES ('requests.read', 'Lire et traiter les intentions de prière et demandes pastorales (confidentiel)') ON CONFLICT DO NOTHING;

CREATE TABLE prayer_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  category text NOT NULL DEFAULT 'general' CHECK (category IN ('general','healing','family','thanksgiving','other')),
  share_public boolean NOT NULL DEFAULT false,            -- consentement explicite de l'auteur à un affichage anonyme
  moderation text NOT NULL DEFAULT 'none' CHECK (moderation IN ('none','pending','approved','rejected')),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','prayed','archived')),
  delete_after timestamptz NOT NULL DEFAULT now() + interval '365 days',   -- conservation limitée
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (share_public OR moderation = 'none')              -- jamais de publication sans consentement
);
CREATE INDEX prayer_requests_idx ON prayer_requests(church_id, status, created_at DESC);
CREATE INDEX prayer_requests_user_idx ON prayer_requests(church_id, user_id);

CREATE TABLE pastoral_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('appointment','callback','ceremony','other')),
  subject text NOT NULL CHECK (char_length(btrim(subject)) BETWEEN 1 AND 150),     -- ex. « Baptême » : libellé libre, propre à l'église
  message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 3000),
  contact_preference text NOT NULL DEFAULT 'app' CHECK (contact_preference IN ('app','phone','email')),
  contact_value text NOT NULL DEFAULT '' CHECK (char_length(contact_value) <= 120),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','scheduled','done','cancelled')),
  response text NOT NULL DEFAULT '' CHECK (char_length(response) <= 3000),       -- réponse visible par l'auteur
  handled_by uuid REFERENCES users(id) ON DELETE SET NULL,
  delete_after timestamptz NOT NULL DEFAULT now() + interval '180 days',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pastoral_requests_idx ON pastoral_requests(church_id, status, created_at DESC);
CREATE INDEX pastoral_requests_user_idx ON pastoral_requests(church_id, user_id);

-- Traçabilité (jamais de modification ; effacés seulement avec le compte) : consentements et exports.
CREATE TABLE consent_records (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('public_prayer_sharing')),
  granted boolean NOT NULL,
  subject_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE data_export_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processed','rejected')),
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  processed_by uuid REFERENCES users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX deletion_requests_one_pending ON deletion_requests(church_id, user_id) WHERE status = 'pending';

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['prayer_requests','pastoral_requests','consent_records','data_export_requests','deletion_requests'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (church_id = app_current_church()) WITH CHECK (church_id = app_current_church())', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON prayer_requests, pastoral_requests TO app_user;
GRANT SELECT, INSERT, DELETE ON consent_records, data_export_requests TO app_user;   -- DELETE : uniquement pour l'effacement d'un compte
GRANT SELECT, INSERT, UPDATE ON deletion_requests TO app_user;

-- Anonymise l'identité globale d'un utilisateur seulement s'il n'appartient plus à aucune église
-- (SECURITY DEFINER : voit toutes les églises, n'expose rien, ne modifie que cet utilisateur orphelin).
CREATE FUNCTION anonymize_orphan_user(p_user uuid) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM memberships WHERE user_id = p_user) THEN RETURN false; END IF;
  UPDATE users SET email = 'supprime-' || id::text || '@invalid.local', display_name = 'Ancien membre',
         password_hash = NULL, archived_at = COALESCE(archived_at, now()), updated_at = now() WHERE id = p_user;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION anonymize_orphan_user(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION anonymize_orphan_user(uuid) TO app_user;
