# database

Migrations SQL versionnées (`migrations/`), exécutées une seule fois chacune, avec somme de contrôle (une migration appliquée ne peut plus être modifiée).

```bash
export DATABASE_URL=postgres://...      # branche Neon de dev ou PostgreSQL local
pnpm --filter @jc-tv/database migrate
pnpm --filter @jc-tv/database seed      # église fictive « demo »
pnpm --filter @jc-tv/database test      # tests d'isolation (TEST_ADMIN_URL, défaut localhost:5433)
```

## Isolation entre églises
- Chaque table métier porte `church_id` ; le RLS est activé **et forcé**.
- L'API utilise le rôle `app_user` (sans BYPASSRLS) et pose le contexte par transaction :
  `SET LOCAL ROLE app_user; SELECT set_config('app.church_id', '<uuid>', true);`
- Sans contexte : aucune ligne visible. Le journal d'audit est en ajout seulement.
- Neon avec pooler : toujours dans une transaction (`set_config(..., true)`), jamais au niveau session.
