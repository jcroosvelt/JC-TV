// Notifications de l'application web (Web Push) : implémentation navigateur (JS) ou version vide (Android, tests).
export 'web_push_stub.dart' if (dart.library.js_interop) 'web_push_web.dart';
