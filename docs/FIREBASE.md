# Notifications sur les téléphones Android (Firebase)

L'application web n'a besoin de rien. L'APK Android passe par Firebase Cloud Messaging (gratuit). **Un seul projet Firebase** peut servir toutes les églises.

## Une fois pour toutes les églises
1. https://console.firebase.google.com → *Créer un projet* (par exemple « JC Multimedia »). Google Analytics : inutile, laisser désactivé.
2. Roue dentée → *Paramètres du projet* → *Comptes de service* → *Générer une nouvelle clé privée*. Ce fichier est **SECRET** : ni dans le dépôt, ni dans un message.

## Pour chaque église
1. Dans le projet : *Ajouter une application* → Android, nom de package = `applicationId` de `churches/<slug>/church.json` (Saint Jude : `online.jcmultimedia.saintjude`). L'empreinte SHA-1 et les étapes « SDK » sont inutiles.
2. Télécharger `google-services.json` et le placer dans `churches/<slug>/` (non versionné, pas secret : en garder une copie).
3. Vercel → projet de l'église → *Settings → Environment Variables* : `FCM_SERVICE_ACCOUNT_JSON` = tout le contenu du fichier de clé privée (Production), puis redéployer.
4. Fabriquer l'APK (`scripts/build-church-app.sh <slug>`), qui doit afficher « Notifications Android : Firebase ».

Vérification : `https://<adresse de l'église>/api/push/key` doit contenir `"android":true`. Dans l'APK : Profil → « Recevoir les notifications ».

## Fonctionnement et limites
- Rien n'est envoyé à Google tant que la personne n'a pas activé les notifications (auto-initialisation désactivée).
- Application ouverte au premier plan : Android n'affiche pas la notification ; le message est dans la boîte de réception.
- **Non vérifié** : aucun envoi réel tant que le projet Firebase n'existe pas ; aucun essai sur téléphone.
