# Bible embarquée

La Bible est incluse dans l'application (lecture hors ligne, recherche sans accent). **Le texte lui-même n'est pas dans ce dépôt** : il doit être fourni avec une licence ou un statut vérifiable.

## État
- Lecteur, recherche et validateur : **faits et testés** (textes de test fictifs uniquement).
- Texte biblique réel : **non fourni**. Sans aucun fichier dans `apps/mobile/assets/bible/`, l'icône Bible affiche « non disponible ».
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

## Choix du texte (décision du commanditaire, non résolue)
Ne pas supposer qu'un texte est libre parce qu'il est en ligne. Les traductions liturgiques et de référence récentes (AELF, Bible de Jérusalem, TOB…) sont protégées. Des éditions anciennes peuvent être dans le domaine public selon l'édition et le pays : **à vérifier pour l'édition précise avant de l'embarquer**, et à consigner dans `license` / `source`. Pour une licence payante, obtenir l'autorisation écrite de l'éditeur.


## Bible protestante
Candidats à examiner (**aucun n'est vérifié ni fourni**, à confirmer édition par édition) : Louis Segond 1910, Darby, Martin, Ostervald. Les révisions récentes (Segond 21, NBS, Semeur…) sont protégées. Même exigence : licence et source consignées dans le fichier.
