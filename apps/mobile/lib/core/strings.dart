/// Textes de l'interface : aucun texte visible n'est écrit en dur dans les écrans.
/// Langues : fr (défaut), ht (créole haïtien), en. Une clé manquante retombe sur le français.
class Strings {
  final String lang;
  const Strings(this.lang);

  static const _t = <String, Map<String, String>>{
    'fr': {
      'bible': 'Bible', 'oldTestament': 'Ancien Testament', 'newTestament': 'Nouveau Testament', 'searchBible': 'Rechercher dans la Bible', 'noResults': 'Aucun résultat.', 'bibleUnavailable': 'La Bible n\'est pas disponible dans cette version de l\'application.', 'licenseLabel': 'Licence', 'previousChapter': 'Chapitre précédent', 'nextChapter': 'Chapitre suivant',
      'readingOfDay': 'Lecture du jour', 'prayerOfDay': 'Prière du jour', 'meditation': 'Méditation', 'commentary': 'Commentaire', 'by': 'par', 'translationLabel': 'Traduction', 'sourceLabel': 'Source', 'noReading': 'Pas de lecture pour ce jour.', 'noPrayer': 'Pas de prière pour ce jour.', 'previousDay': 'Jour précédent', 'nextDay': 'Jour suivant', 'today': 'Aujourd\'hui',
      'home': 'Accueil', 'live': 'Direct', 'prayer': 'Prière', 'activities': 'Activités', 'profile': 'Profil',
      'announcements': 'Annonces', 'noAnnouncements': 'Aucune annonce pour le moment.',
      'urgent': 'Urgent', 'signIn': 'Se connecter', 'email': 'Adresse e-mail', 'password': 'Mot de passe',
      'signOut': 'Se déconnecter', 'loading': 'Chargement…', 'retry': 'Réessayer',
      'networkError': 'Connexion impossible. Vérifiez votre réseau.', 'invalidCreds': 'Identifiants invalides.',
      'comingSoon': 'Cette rubrique arrive bientôt.', 'offlineData': 'Hors ligne — données du',
      'events': 'Événements', 'groups': 'Groupes et ministères', 'noEvents': 'Aucun événement à venir.', 'noGroups': 'Aucun groupe pour le moment.', 'register': 'S\'inscrire', 'unregister': 'Se désinscrire', 'registered': 'Inscrit', 'full': 'Complet', 'cancelled': 'Annulé', 'spotsLeft': 'places restantes', 'registrations': 'inscrits', 'ministry': 'Ministère', 'registrationFailed': 'Inscription impossible.',
      'liveNow': 'En direct', 'upcoming': 'À venir', 'radio': 'Radio', 'teachings': 'Enseignements', 'noMedia': 'Aucun contenu pour le moment.', 'rightsLabel': 'Droits', 'speakerLabel': 'Orateur', 'play': 'Lire', 'playbackError': 'Lecture impossible. Vérifiez votre réseau.', 'ended': 'Terminé',
      'signedInAs': 'Connecté :', 'required': 'Champ obligatoire',
    },
    'en': {
      'bible': 'Bible', 'oldTestament': 'Old Testament', 'newTestament': 'New Testament', 'searchBible': 'Search the Bible', 'noResults': 'No results.', 'bibleUnavailable': 'The Bible is not available in this version of the app.', 'licenseLabel': 'License', 'previousChapter': 'Previous chapter', 'nextChapter': 'Next chapter',
      'readingOfDay': 'Reading of the day', 'prayerOfDay': 'Prayer of the day', 'meditation': 'Meditation', 'commentary': 'Commentary', 'by': 'by', 'translationLabel': 'Translation', 'sourceLabel': 'Source', 'noReading': 'No reading for this day.', 'noPrayer': 'No prayer for this day.', 'previousDay': 'Previous day', 'nextDay': 'Next day', 'today': 'Today',
      'home': 'Home', 'live': 'Live', 'prayer': 'Prayer', 'activities': 'Activities', 'profile': 'Profile',
      'announcements': 'Announcements', 'noAnnouncements': 'No announcements yet.',
      'urgent': 'Urgent', 'signIn': 'Sign in', 'email': 'Email', 'password': 'Password',
      'signOut': 'Sign out', 'loading': 'Loading…', 'retry': 'Retry',
      'networkError': 'Cannot connect. Check your network.', 'invalidCreds': 'Invalid credentials.',
      'comingSoon': 'This section is coming soon.', 'offlineData': 'Offline — data from',
      'events': 'Events', 'groups': 'Groups and ministries', 'noEvents': 'No upcoming events.', 'noGroups': 'No groups yet.', 'register': 'Register', 'unregister': 'Cancel registration', 'registered': 'Registered', 'full': 'Full', 'cancelled': 'Cancelled', 'spotsLeft': 'spots left', 'registrations': 'registered', 'ministry': 'Ministry', 'registrationFailed': 'Registration failed.',
      'liveNow': 'Live now', 'upcoming': 'Upcoming', 'radio': 'Radio', 'teachings': 'Teachings', 'noMedia': 'Nothing here yet.', 'rightsLabel': 'Rights', 'speakerLabel': 'Speaker', 'play': 'Play', 'playbackError': 'Cannot play. Check your network.', 'ended': 'Ended',
      'signedInAs': 'Signed in:', 'required': 'Required field',
    },
    'ht': {
      'bible': 'Bib la', 'oldTestament': 'Ansyen Testaman', 'newTestament': 'Nouvo Testaman', 'searchBible': 'Chèche nan Bib la', 'noResults': 'Pa gen rezilta.', 'bibleUnavailable': 'Bib la pa disponib nan vèsyon aplikasyon sa a.', 'licenseLabel': 'Lisans', 'previousChapter': 'Chapit anvan', 'nextChapter': 'Chapit apre',
      'readingOfDay': 'Lekti jou a', 'prayerOfDay': 'Lapriyè jou a', 'meditation': 'Meditasyon', 'commentary': 'Kòmantè', 'by': 'pa', 'translationLabel': 'Tradiksyon', 'sourceLabel': 'Sous', 'noReading': 'Pa gen lekti pou jou sa a.', 'noPrayer': 'Pa gen lapriyè pou jou sa a.', 'previousDay': 'Jou anvan', 'nextDay': 'Jou apre', 'today': 'Jodi a',
      'home': 'Akèy', 'live': 'An dirèk', 'prayer': 'Lapriyè', 'activities': 'Aktivite', 'profile': 'Pwofil',
      'announcements': 'Anons', 'noAnnouncements': 'Pa gen anons pou kounye a.',
      'urgent': 'Ijan', 'signIn': 'Konekte', 'email': 'Adrès imèl', 'password': 'Modpas',
      'signOut': 'Dekonekte', 'loading': 'Ap chaje…', 'retry': 'Eseye ankò',
      'networkError': 'Pa ka konekte. Verifye rezo ou.', 'invalidCreds': 'Idantifyan pa bon.',
      'comingSoon': 'Rubrik sa a ap vini byento.', 'offlineData': 'San entènèt — done yo date',
      'events': 'Evènman', 'groups': 'Gwoup ak ministè', 'noEvents': 'Pa gen evènman k ap vini.', 'noGroups': 'Pa gen gwoup pou kounye a.', 'register': 'Enskri', 'unregister': 'Anile enskripsyon', 'registered': 'Enskri', 'full': 'Konplè', 'cancelled': 'Anile', 'spotsLeft': 'plas ki rete', 'registrations': 'enskri', 'ministry': 'Ministè', 'registrationFailed': 'Enskripsyon pa posib.',
      'liveNow': 'An dirèk', 'upcoming': 'Pwochen', 'radio': 'Radyo', 'teachings': 'Ansèyman', 'noMedia': 'Pa gen anyen pou kounye a.', 'rightsLabel': 'Dwa', 'speakerLabel': 'Oratè', 'play': 'Jwe', 'playbackError': 'Pa ka jwe. Verifye rezo ou.', 'ended': 'Fini',
      'signedInAs': 'Konekte :', 'required': 'Chan obligatwa',
    },
  };

  String call(String key) => _t[lang]?[key] ?? _t['fr']![key] ?? key;
  static List<String> get supported => _t.keys.toList();
}
