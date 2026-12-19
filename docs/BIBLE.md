# Bible embarquée

La Bible est incluse dans l'application (lecture hors ligne, recherche sans accent). Texte fourni : **Bible Crampon 1923** (catholique, 73 livres, français) dans `bible/crampon-1923.json`. Tout autre texte doit être fourni avec une licence ou un statut vérifiable.

## État
- Lecteur, recherche et validateur : **faits et testés** (textes de test fictifs uniquement).
- Texte biblique réel : **Crampon 1923** fourni (35 596 versets, 73 livres, 1 334 chapitres, validé par `pnpm bible:validate`). Sans aucun fichier dans `apps/mobile/assets/bible/`, l'icône Bible affiche « non disponible ».
- **Origine** : transcription de Wikisource (« Bible Crampon 1923 », édition Desclée, Paris 1923, numérisation BnF Gallica ark:/12148/bpt6k318720w), obtenue par `node scripts/fetch-bible-crampon.mjs` (versets seulement : ni notes, ni introductions, ni intertitres). Traduction d'Augustin Crampon († 1894) ; la transcription Wikisource est sous CC BY-SA 4.0 (mention d'origine affichée dans l'app via `source`).
- **Réserves honnêtes** : (1) le statut de droits de l'*édition révisée de 1923* (Desclée) est à confirmer par l'église si elle diffuse largement ; (2) numérotation des Psaumes : celle de l'hébreu (Crampon), différente de la Vulgate/liturgie (ex. Ps 22 chez Crampon = Ps 23 liturgique) ; (3) transcription faite par des bénévoles : relire les passages cités en public ; (4) le vocabulaire est celui de 1923 (« Yahweh », « schéol »). Vérifié automatiquement : canon complet, aucun verset absent, aucune balise ni intertitre résiduels ; recoupement avec des totaux connus (Genèse 1 533, Matthieu 1 071, Jean 879, Apocalypse 405 versets). Quelques écarts mineurs de découpage de versets existent (ex. Marc 677 contre 678 versets).
- **Plusieurs traductions et deux canons** : catholique (73 livres) et protestant (66 livres). Si une église embarque plusieurs Bibles, un sélecteur « Traduction » apparaît dans le lecteur.

## Format (un fichier JSON par traduction)
```json
{
  "id": "crampon-1923",
  "name": "Nom de la traduction",
  "language": "fr",
  "canon": "catholic",
  "license": "Domaine public (ou licence précise)",
  "source": "Édition, année, éditeur ou URL d'origine",
  "books": [
    { "id": "GEN", "name": "Genèse", "chapters": [ ["verset 1", "verset 2", "…"], ["…"] ] }
  ]
}
```
- `canon` (obligatoire) : `catholic` = 73 livres ; `protestant` = 66 livres (le canon catholique sans TOB, JDT, 1MA, 2MA, WIS, SIR, BAR). Identifiants USFM, dans l'ordre (GEN … MAL, MAT … REV). Sirach = `SIR`, Sagesse = `WIS`, Tobie = `TOB`, Judith = `JDT`, Baruch = `BAR`, Maccabées = `1MA`/`2MA`.
- `chapters[c][v]` : un verset par entrée ; `""` = verset absent de cette édition (ignoré à l'affichage).
- `license` et `source` sont **obligatoires** et affichés dans l'application.

## Mise en place
```bash
# placer les fichiers dans bible/ (voir bible/README.md), puis :
pnpm bible:validate bible/<fichier>.json      # contrôle structure, licence, canon
scripts/build-church-app.sh <slug>            # valide et embarque les Bibles
```
`churches/<slug>/church.json` accepte un champ optionnel `"bibles": ["id-fichier", …]` pour choisir les Bibles d'une église ; absent, toutes les `bible/*.json` sont embarquées. Les fichiers copiés dans `apps/mobile/assets/bible/` sont ignorés par git.
Taille attendue : quelques Mo de JSON, environ 1 à 2 Mo ajoutés à l'APK (à re-mesurer : objectif 30 Mo).

## Choix du texte (décision du commanditaire : Crampon 1923 retenu)
AELF (liturgique) **n'a pas été embarquée** : ses conditions exigent une autorisation écrite préalable, même hors usage commercial.
Ne pas supposer qu'un texte est libre parce qu'il est en ligne. Les traductions liturgiques et de référence récentes (AELF, Bible de Jérusalem, TOB…) sont protégées. Des éditions anciennes peuvent être dans le domaine public selon l'édition et le pays : **à vérifier pour l'édition précise avant de l'embarquer**, et à consigner dans `license` / `source`. Pour une licence payante, obtenir l'autorisation écrite de l'éditeur.


## Bible protestante
Candidats à examiner (**aucun n'est vérifié ni fourni**, à confirmer édition par édition) : Louis Segond 1910, Darby, Martin, Ostervald. Les révisions récentes (Segond 21, NBS, Semeur…) sont protégées. Même exigence : licence et source consignées dans le fichier.
