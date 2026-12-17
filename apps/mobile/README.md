# apps/mobile — Application Flutter d'une église

Une base de code, une application par église (voir `churches/README.md` et ADR-008).

```bash
cd apps/mobile
flutter pub get
flutter analyze
flutter test
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:3000 --dart-define=CHURCH_SLUG=demo   # émulateur Android -> API locale
```

## Structure
- `lib/core/` : configuration de l'église (`/api/config`), client API, session (jeton en stockage sécurisé), textes fr/ht/en.
- `lib/features/` : écrans (connexion, accueil/annonces, navigation, profil).
- Rubriques non construites (Direct, Prière, Activités) : message « bientôt ».

## État (Lot 6)
Fonctionne : thème dynamique, langues, navigation filtrée par modules, connexion, annonces, cache de configuration hors ligne.
Absent : icône par église, notifications push, Direct, Prière, Calendrier, cache des annonces hors ligne, iOS testé.
