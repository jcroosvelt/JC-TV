# Sauvegarde et restauration

## Principe
Une base Neon par église. Deux protections complémentaires :
1. **Neon (restauration à un instant donné et branches)** : première ligne de défense, à régler dans la console Neon (durée de rétention selon l'offre). Non testée ici : le réseau de ce poste n'atteint pas Neon.
2. **Sauvegarde logique** (`scripts/backup-db.sh`) : fichier `pg_dump` indépendant du fournisseur, à garder hors du dépôt et chiffré (il contient des données personnelles).

## Faire une sauvegarde
```
DATABASE_URL='postgres://…' scripts/backup-db.sh /chemin/sauvegardes
```
La chaîne de connexion se passe par variable d'environnement, jamais en argument ni dans un fichier. Le script écrit `church-AAAAMMJJThhmmssZ.dump` (droits 600) et son empreinte SHA-256.

## Tester une sauvegarde (à faire régulièrement, une sauvegarde non testée n'en est pas une)
```
ADMIN_URL='postgres://…/postgres' SOURCE_URL='postgres://…/base-source' scripts/restore-check.sh fichier.dump
```
Vérifie l'empreinte, restaure dans une base temporaire (supprimée ensuite, la source n'est jamais modifiée) et compare le nombre de lignes de chaque table avec la source. Essais faits : sauvegarde + restauration d'une base locale de 39 tables, comptes identiques ; fichier altéré refusé (empreinte). **Non essayé sur Neon.**

## Reprise après sinistre (procédure)
1. Créer une base vide (nouveau projet ou branche Neon), mettre `DATABASE_URL` à jour dans Vercel.
2. Restaurer : `pg_restore --no-owner --no-privileges --dbname="$DATABASE_URL" fichier.dump`.
3. Recréer le rôle `app_user` s'il manque, puis relancer `node database/migrate.mjs` : les migrations déjà enregistrées sont ignorées, leurs empreintes vérifiées.
4. Se connecter au tableau de bord, vérifier : membres, contenus, paiements en attente.
5. Rejouer les notifications de paiement manquantes depuis le tableau de bord du fournisseur (les notifications sont idempotentes).

## Rétention
Garder au moins : 7 sauvegardes quotidiennes, 4 hebdomadaires, 3 mensuelles. Supprimer les anciennes. Les demandes de suppression de compte s'appliquent à la base vivante ; une sauvegarde plus ancienne peut encore contenir la personne : la rétention courte limite ce délai, et en cas de restauration il faut **rejouer les suppressions demandées depuis** (journal d'audit).
