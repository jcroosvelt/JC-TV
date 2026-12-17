-- Lot 2 : tables de base, isolation multi-église (RLS), audit.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Rôle applicatif : n'est PAS propriétaire des tables, donc soumis au RLS.
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN NOBYPASSRLS;
  END IF;
END $$;

-- Contexte d'église de la transaction courante (défini par le serveur, jamais par le client).
CREATE FUNCTION app_current_church() RETURNS uuid
  LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.church_id', true), '')::uuid $$;

CREATE TABLE churches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]{2,40}$'),
  name text NOT NULL,
  short_name text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','archived')),
  timezone text NOT NULL DEFAULT 'America/Port-au-Prince',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);

CREATE TABLE church_settings (
  church_id uuid PRIMARY KEY REFERENCES churches(id) ON DELETE CASCADE,
  theme jsonb NOT NULL DEFAULT '{}'::jsonb,          -- couleurs, logo, mode clair/sombre
  languages text[] NOT NULL DEFAULT ARRAY['fr'],     -- fr, ht, en, es...
  enabled_modules text[] NOT NULL DEFAULT ARRAY['home'],
  contact jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Utilisateurs : identité globale ; l'appartenance à une église passe par memberships.
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  display_name text NOT NULL,
  password_hash text,                                 -- rempli au Lot 3 (hash éprouvé)
  locale text NOT NULL DEFAULT 'fr',
  is_platform_admin boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);

CREATE TABLE permissions (
  code text PRIMARY KEY,                              -- ex. 'announcements.write'
  description text NOT NULL
);

CREATE TABLE roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  code text NOT NULL,                                 -- church_admin, treasurer, member...
  label text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (church_id, code),
  UNIQUE (id, church_id)
);

CREATE TABLE role_permissions (
  church_id uuid NOT NULL,
  role_id uuid NOT NULL,
  permission_code text NOT NULL REFERENCES permissions(code) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_code),
  FOREIGN KEY (role_id, church_id) REFERENCES roles(id, church_id) ON DELETE CASCADE
);

CREATE TABLE memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('invited','active','suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id),
  UNIQUE (church_id, user_id),
  FOREIGN KEY (role_id, church_id) REFERENCES roles(id, church_id)  -- le rôle doit être de la même église
);
CREATE INDEX memberships_user_idx ON memberships(user_id);

CREATE TABLE audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  church_id uuid REFERENCES churches(id) ON DELETE SET NULL,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity text,
  entity_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,        -- jamais de secret ni de contenu privé
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_church_idx ON audit_logs(church_id, created_at DESC);

-- ===== Isolation (RLS) =====
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['church_settings','roles','role_permissions','memberships','audit_logs'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (church_id = app_current_church()) WITH CHECK (church_id = app_current_church())', t);
  END LOOP;
END $$;

ALTER TABLE churches ENABLE ROW LEVEL SECURITY;
ALTER TABLE churches FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON churches USING (id = app_current_church()) WITH CHECK (id = app_current_church());

-- users et permissions sont globaux ; pas de DELETE pour l'application sur l'audit (journal immuable).
GRANT SELECT, INSERT, UPDATE, DELETE ON churches, church_settings, users, roles, role_permissions, memberships TO app_user;
GRANT SELECT ON permissions TO app_user;
GRANT SELECT, INSERT ON audit_logs TO app_user;
