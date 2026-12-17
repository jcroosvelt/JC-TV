/// Textes de l'interface : aucun texte visible n'est écrit en dur dans les écrans.
/// Langues : fr (défaut), ht (créole haïtien), en. Une clé manquante retombe sur le français.
class Strings {
  final String lang;
  const Strings(this.lang);

  static const _t = <String, Map<String, String>>{
    'fr': {
      'home': 'Accueil', 'live': 'Direct', 'prayer': 'Prière', 'activities': 'Activités', 'profile': 'Profil',
      'announcements': 'Annonces', 'noAnnouncements': 'Aucune annonce pour le moment.',
      'urgent': 'Urgent', 'signIn': 'Se connecter', 'email': 'Adresse e-mail', 'password': 'Mot de passe',
      'signOut': 'Se déconnecter', 'loading': 'Chargement…', 'retry': 'Réessayer',
      'networkError': 'Connexion impossible. Vérifiez votre réseau.', 'invalidCreds': 'Identifiants invalides.',
      'comingSoon': 'Cette rubrique arrive bientôt.', 'offlineData': 'Hors ligne — données du',
      'signedInAs': 'Connecté :', 'required': 'Champ obligatoire',
    },
    'en': {
      'home': 'Home', 'live': 'Live', 'prayer': 'Prayer', 'activities': 'Activities', 'profile': 'Profile',
      'announcements': 'Announcements', 'noAnnouncements': 'No announcements yet.',
      'urgent': 'Urgent', 'signIn': 'Sign in', 'email': 'Email', 'password': 'Password',
      'signOut': 'Sign out', 'loading': 'Loading…', 'retry': 'Retry',
      'networkError': 'Cannot connect. Check your network.', 'invalidCreds': 'Invalid credentials.',
      'comingSoon': 'This section is coming soon.', 'offlineData': 'Offline — data from',
      'signedInAs': 'Signed in:', 'required': 'Required field',
    },
    'ht': {
      'home': 'Akèy', 'live': 'An dirèk', 'prayer': 'Lapriyè', 'activities': 'Aktivite', 'profile': 'Pwofil',
      'announcements': 'Anons', 'noAnnouncements': 'Pa gen anons pou kounye a.',
      'urgent': 'Ijan', 'signIn': 'Konekte', 'email': 'Adrès imèl', 'password': 'Modpas',
      'signOut': 'Dekonekte', 'loading': 'Ap chaje…', 'retry': 'Eseye ankò',
      'networkError': 'Pa ka konekte. Verifye rezo ou.', 'invalidCreds': 'Idantifyan pa bon.',
      'comingSoon': 'Rubrik sa a ap vini byento.', 'offlineData': 'San entènèt — done yo date',
      'signedInAs': 'Konekte :', 'required': 'Chan obligatwa',
    },
  };

  String call(String key) => _t[lang]?[key] ?? _t['fr']![key] ?? key;
  static List<String> get supported => _t.keys.toList();
}
