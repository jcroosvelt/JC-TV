import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'api_client.dart';
import 'church_config.dart';
import 'session_store.dart';
import '../features/bible/bible.dart';

enum AuthStatus { unknown, signedOut, signedIn }

/// État global : configuration de l'église, session, annonces.
class AppState extends ChangeNotifier {
  final ApiClient api;
  final SessionStore store;
  /// Chargeur de la Bible embarquée (remplaçable dans les tests).
  final BibleLoader bibleLoader;
  String? selectedBibleId; // traduction choisie par l'utilisateur (pour la session)
  AppState({required this.api, required this.store, BibleLoader? bibleLoader}) : bibleLoader = bibleLoader ?? loadBundledBibles;

  ChurchConfig config = ChurchConfig.fallback;
  bool configFromCache = false;
  AuthStatus auth = AuthStatus.unknown;
  Map<String, dynamic>? me;
  List<Map<String, dynamic>> announcements = [];
  bool announcementsOffline = false;
  List<Map<String, dynamic>> events = [];
  List<Map<String, dynamic>> groups = [];
  bool activitiesOffline = false;
  List<Map<String, dynamic>> media = [];
  bool mediaOffline = false;
  String? activitiesError;
  String lang = 'fr';
  Map<String, dynamic>? daily; // {date, reading, prayer} pour le jour affiché
  bool dailyOffline = false;

  Future<void> start() async {
    await _loadConfig();
    final t = await store.readToken();
    if (t != null) {
      api.token = t;
      try {
        me = await api.me();
        auth = AuthStatus.signedIn;
      } on ApiException catch (e) {
        if (e.status == 401) {
          await store.clearToken();
          api.token = null;
          auth = AuthStatus.signedOut;
        } else {
          auth = AuthStatus.signedIn; // réseau indisponible : on garde la session locale
        }
      }
    } else {
      auth = AuthStatus.signedOut;
    }
    notifyListeners();
  }

  Future<void> _loadConfig() async {
    try {
      final j = await api.getConfig();
      config = ChurchConfig.fromJson(j);
      configFromCache = false;
      await store.saveConfigCache(jsonEncode(j));
    } on ApiException {
      final cached = await store.readConfigCache();
      if (cached != null) {
        config = ChurchConfig.fromJson(jsonDecode(cached) as Map<String, dynamic>);
        configFromCache = true;
      }
    }
    if (!config.languages.contains(lang)) lang = config.languages.first;
    notifyListeners();
  }

  void setLang(String l) {
    if (config.languages.contains(l)) {
      lang = l;
      notifyListeners();
    }
  }

  Future<void> signIn(String email, String password) async {
    final t = await api.login(email.trim(), password);
    api.token = t;
    await store.saveToken(t);
    me = await api.me();
    auth = AuthStatus.signedIn;
    notifyListeners();
  }

  /// Inscription libre d'un fidèle (le serveur ouvre directement une session).
  Future<void> register(String email, String displayName, String password) async {
    final t = await api.register(email.trim(), displayName.trim(), password);
    api.token = t;
    await store.saveToken(t);
    me = await api.me();
    auth = AuthStatus.signedIn;
    notifyListeners();
  }

  Future<void> signOut() async {
    try {
      await api.logout();
    } catch (_) {/* la session locale est supprimée dans tous les cas */}
    await store.clearToken();
    api.token = null;
    me = null;
    announcements = [];
    events = [];
    groups = [];
    media = [];
    daily = null;
    auth = AuthStatus.signedOut;
    notifyListeners();
  }

  /// Charge la lecture et la prière d'un jour (AAAA-MM-JJ) ; sans date : aujourd'hui selon le fuseau de l'église.
  Future<void> loadDaily([String? date]) async {
    try {
      daily = await api.daily(date);
      dailyOffline = false;
    } on ApiException catch (e) {
      if (e.status == 401) {
        await signOut();
        return;
      }
      dailyOffline = true;
    }
    notifyListeners();
  }

  /// Jour voisin du jour affiché (delta = -1 ou +1), calculé sur la date ISO sans fuseau.
  static String shiftDate(String iso, int delta) {
    final d = DateTime.utc(int.parse(iso.substring(0, 4)), int.parse(iso.substring(5, 7)), int.parse(iso.substring(8, 10)))
        .add(Duration(days: delta));
    return '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
  }

  Future<void> loadAnnouncements() async {
    try {
      announcements = await api.announcements();
      announcementsOffline = false;
    } on ApiException catch (e) {
      if (e.status == 401) {
        await signOut();
        return;
      }
      announcementsOffline = true;
    }
    notifyListeners();
  }

  /// Événements et groupes (selon les modules activés de l'église).
  Future<void> loadActivities() async {
    try {
      if (config.modules.contains('events')) events = await api.events();
      if (config.modules.contains('groups')) groups = await api.groups();
      activitiesOffline = false;
    } on ApiException catch (e) {
      if (e.status == 401) {
        await signOut();
        return;
      }
      activitiesOffline = true;
    }
    notifyListeners();
  }

  /// Inscrit ou désinscrit le membre ; renvoie false si le serveur refuse (complet, fermé...), avec le message dans [activitiesError].
  Future<bool> toggleRegistration(Map<String, dynamic> event) async {
    activitiesError = null;
    try {
      final id = event['id'] as String;
      final updated = event['registered'] == true ? await api.unregisterEvent(id) : await api.registerEvent(id);
      events = [for (final e in events) e['id'] == id ? updated : e];
      notifyListeners();
      return true;
    } on ApiException catch (e) {
      if (e.status == 401) {
        await signOut();
        return false;
      }
      activitiesError = e.isNetwork ? null : e.message;
      activitiesOffline = e.isNetwork;
      notifyListeners();
      return false;
    }
  }

  Future<void> loadMedia() async {
    try {
      media = await api.media();
      mediaOffline = false;
    } on ApiException catch (e) {
      if (e.status == 401) {
        await signOut();
        return;
      }
      mediaOffline = true;
    }
    notifyListeners();
  }

  /// Recharge l'utilisateur connecté (après modification du profil).
  Future<void> refreshMe() async {
    try {
      me = await api.me();
      notifyListeners();
    } on ApiException {/* inchangé */}
  }
}
