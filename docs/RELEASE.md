# Lot 15 — Préproduction et publication

## Déjà en place
- **Intégration continue** : GitHub Actions (tests serveur, Flutter, vérification du dépôt) — dernières exécutions au vert.
- **Production** : https://jc-tv.vercel.app (Vercel + Neon), migrations 0001 à 0016 appliquées, `/api/health` au vert.
- **Pages légales publiques** (nécessaires aux boutiques et à l'inscription) : `/confidentialite`, `/conditions`, `/suppression-compte`, générées avec le nom et le contact de l'église (Réglages). Liées depuis l'inscription et le Profil de l'app.
- **Suppression de compte** : depuis l'app (Profil), traitée par la gestion des membres ; efface demandes de prière, commentaires, soutiens, messages, appareils, inscriptions ; anonymise l'identité.
- **APK de test** signée en debug : `scripts/build-church-app.sh saint-jude-meyotte`.

## Textes légaux : à valider par l'église
Les trois pages sont un **modèle rédigé d'après ce que l'application enregistre réellement**. Elles ne remplacent pas l'avis d'un juriste : à relire, adapter et faire valider par l'église avant la publication sur une boutique. Compléter le contact (e-mail, téléphone) dans Réglages pour qu'il apparaisse sur les pages.

## À faire par le propriétaire (je ne peux pas le faire à sa place)
1. **Clé de signature de l'APK** (à garder hors dépôt, avec une copie de sauvegarde — la perdre empêche toute mise à jour) :
   ```
   keytool -genkeypair -v -keystore saint-jude-meyotte.jks -alias saintjude -keyalg RSA -keysize 2048 -validity 10000
   ```
   Puis suivre `churches/README.md` pour fournir le fichier et les mots de passe au script de build (variables d'environnement, jamais dans le dépôt).
2. **Google Play Console** (frais uniques, compte à créer par vous) : fiche, captures, icône 512×512, classification du contenu, URL de la politique de confidentialité (`https://jc-tv.vercel.app/confidentialite`) et de suppression de compte (`https://jc-tv.vercel.app/suppression-compte`).
3. **Formulaire « Sécurité des données »** (Play) — réponses d'après le code : données collectées = e-mail, nom, identifiant d'appareil (notifications), contenus de l'utilisateur (demandes de prière, commentaires, messages) ; chiffrées en transit (HTTPS) ; suppression possible ; aucune publicité ; aucune donnée vendue ni partagée avec des tiers à des fins commerciales.
4. **Notifications (Firebase)** : compte Firebase et clé de service à créer ; non vérifiées sans cela.
5. **Taille** : 34,5 Mo (objectif ~30 Mo).

## Non fait / à surveiller
- Essai sur un vrai téléphone : radio en arrière-plan, hors ligne, notifications.
- Limitation de débit par IP, test de charge.
- E-mails (mot de passe oublié, invitations) : fournisseur à choisir.
- iOS : nécessite un Mac et un compte Apple Developer (ADR-006).
