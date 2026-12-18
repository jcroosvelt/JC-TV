-- Neon / PostgreSQL 16+ : le rôle qui crée app_user n'obtient qu'ADMIN OPTION, sans droit SET ROLE.
-- L'application se connecte avec le propriétaire de la base puis fait SET LOCAL ROLE app_user (isolation par ligne) : sans ce droit, toute requête échoue.
DO $$ BEGIN
  IF current_setting('server_version_num')::int >= 160000 THEN
    EXECUTE format('GRANT app_user TO %I WITH SET TRUE', current_user);
  ELSE
    EXECUTE format('GRANT app_user TO %I', current_user);
  END IF;
END $$;
