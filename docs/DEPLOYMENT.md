# Déploiement

Non configuré à ce stade. Plan : branches Neon par environnement, Vercel Preview/Production, production après validation explicite (MASTER_PROMPT §10).
Actions humaines requises plus tard : comptes Neon, Vercel, Firebase, Apple Developer, Google Play.

## Distribution (ADR-005)
- Web/API : une instance Vercel + une base Neon par église, adresse propre.
- Android : APK signé, hébergé sur le site de l'église ; l'app vérifie une version minimale côté serveur.
