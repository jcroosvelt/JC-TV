# Bible embarquée

La Bible est incluse dans l'application (lecture hors ligne, recherche sans accent). **Le texte lui-même n'est pas dans ce dépôt** : il doit être fourni avec une licence ou un statut vérifiable.

## État
- Lecteur, recherche et validateur : **faits et testés** (textes de test fictifs uniquement).
- Texte biblique réel : **non fourni**. Sans `apps/mobile/assets/bible/bible.json`, l'icône Bible affiche « non disponible ».

## Format (`bible.json`)
```json
{
  "id": "crampon-1923",
  "name": "Nom de la traduction",
  "language": "fr",
  "license": "Domaine public (ou licence précise)",
  "source": "Édition, année, éditeur ou URL d'origine",
  "books": [
    { "id": "GEN", "name": "Genèse", "chapters": [ ["verset 1", "verset 2", "…"], ["…"] ] }
  ]
}
```
- 73 livres du canon catholique, identifiants USFM, dans l'ordre (GEN … MAL, MAT … REV). Sirach = `SIR`, Sagesse = `WIS`, Tobie = `TOB`, Judith = `JDT`, Baruch = `BAR`, Maccabées = `1MA`/`2MA`.
- `chapters[c][v]` : un verset par entrée ; `""` = verset absent de cette édition (ignoré à l'affichage).
- `license` et `source` sont **obligatoires** et affichés dans l'application.

## Mise en place
```bash
pnpm bible:validate bible/bible.json          # contrôle structure, licence, canon
cp bible/bible.json apps/mobile/assets/bible/bible.json
```
Taille attendue : quelques Mo de JSON, environ 1 à 2 Mo ajoutés à l'APK (à re-mesurer : objectif 30 Mo).

## Choix du texte (décision du commanditaire, non résolue)
Ne pas supposer qu'un texte est libre parce qu'il est en ligne. Les traductions liturgiques et de référence récentes (AELF, Bible de Jérusalem, TOB…) sont protégées. Des éditions anciennes peuvent être dans le domaine public selon l'édition et le pays : **à vérifier pour l'édition précise avant de l'embarquer**, et à consigner dans `license` / `source`. Pour une licence payante, obtenir l'autorisation écrite de l'éditeur.
