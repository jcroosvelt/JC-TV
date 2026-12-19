# bible/

Fichiers Bible au format JC-TV (voir `docs/BIBLE.md`), un par traduction : `bible/<id>.json`.
Chaque fichier doit passer `pnpm bible:validate bible/<id>.json` (licence et source obligatoires, canon catholique 73 livres ou protestant 66 livres).
Le champ `"bibles": ["id1", "id2"]` de `churches/<slug>/church.json` choisit celles embarquées dans l'app de l'église (absent = toutes).
Fournie : `crampon-1923.json` — *La Sainte Bible*, traduction Crampon (édition Desclée 1923), catholique, 73 livres, français, domaine public (transcription Wikisource, CC BY-SA 4.0). Régénérable avec `node scripts/fetch-bible-crampon.mjs` (réseau : fr.wikisource.org uniquement ; respecte la limite de débit de Wikimédia).
Tout autre texte biblique n'est à ajouter qu'avec une licence vérifiée (jamais écrit de mémoire).
