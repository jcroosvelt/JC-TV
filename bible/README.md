# bible/

Fichiers Bible au format JC-TV (voir `docs/BIBLE.md`), un par traduction : `bible/<id>.json`.
Chaque fichier doit passer `pnpm bible:validate bible/<id>.json` (licence et source obligatoires, canon catholique 73 livres ou protestant 66 livres).
Le champ `"bibles": ["id1", "id2"]` de `churches/<slug>/church.json` choisit celles embarquées dans l'app de l'église (absent = toutes).
**Aucun texte biblique n'est fourni dans le dépôt** : à ajouter uniquement avec une licence vérifiée.
