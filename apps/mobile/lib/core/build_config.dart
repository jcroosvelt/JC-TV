/// Identité de l'église, fixée à la compilation par scripts/build-church-app.sh (--dart-define).
/// Les valeurs par défaut servent uniquement au développement.
class BuildConfig {
  static const churchSlug = String.fromEnvironment('CHURCH_SLUG', defaultValue: 'demo');
  /// Vide = même adresse que la page (application web servie par le serveur de l'église).
  static const apiBaseUrl = String.fromEnvironment('API_BASE_URL', defaultValue: 'http://10.0.2.2:3000');
}
