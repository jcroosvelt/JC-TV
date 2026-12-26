import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import '../ui/user_avatar.dart' show avatarFromDataUrl, avatarDataUrl;
import 'api_client.dart';
import 'church_config.dart';
import 'radio_player.dart';
import 'session_store.dart';
import 'push_port.dart';
import '../features/bible/bible.dart';

enum AuthStatus { unknown, signedOut, signedIn }

/// État global : configuration de l'église, session, annonces.
class AppState extends ChangeNotifier {
  final ApiClient api;
  final SessionStore store;
  /// Chargeur de la Bible embarquée (remplaçable dans les tests).
  final BibleLoader bibleLoader;
  String? selectedBibleId; // traduction choisie par l'utilisateur (pour la session)
  /// Horloge remplaçable dans les tests.
  final DateTime Function() clock;
  /// Radio : lecture audio en arrière-plan partagée par tout l'écran.
  final RadioController radio;
  AppState({required this.api, required this.store, BibleLoader? bibleLoader, DateTime Function()? clock, RadioController? radio})
      : bibleLoader = bibleLoader ?? loadBundledBibles,
        clock = clock ?? DateTime.now,
        radio = radio ?? RadioController(backend: NoopRadioBackend());

  /// Date de la dernière synchronisation réussie de chaque rubrique (clé : daily, announcements, events, media).
  /// Sert d'indicateur de fraîcheur quand les données viennent du cache.
  final Map<String, DateTime> syncedAt = {};
  /// Au-delà, un contenu en cache n'est plus restauré (lectures et annonces trop anciennes).
  static const cacheMaxAge = Duration(days: 30);
  /// Au-delà, l'affichage prévient que les données peuvent être périmées.
  static const staleAfter = Duration(hours: 72);
  bool isStale(String key) {
    final t = syncedAt[key];
    return t != null && clock().difference(t) > staleAfter;
  }

  Future<void> _remember(String key, Object data) async {
    final now = clock();
    syncedAt[key] = now;
    try {
      await store.writeCache(key, jsonEncode({'v': 1, 'savedAt': now.toUtc().toIso8601String(), 'data': data}));
    } catch (_) {/* le cache est facultatif : une erreur d'écriture ne doit jamais casser l'écran */}
  }

  /// Relit le cache d'une rubrique ; null s'il est absent, illisible ou trop ancien.
  Future<dynamic> _recall(String key) async {
    try {
      final raw = await store.readCache(key);
      if (raw == null) return null;
      final m = jsonDecode(raw) as Map<String, dynamic>;
      final at = DateTime.parse(m['savedAt'] as String).toLocal();
      if (m['v'] != 1 || clock().difference(at) > cacheMaxAge) return null;
      syncedAt[key] = at;
      return m['data'];
    } catch (_) {
      return null;
    }
  }

  static List<Map<String, dynamic>> _maps(dynamic v) => (v as List).map((e) => (e as Map).cast<String, dynamic>()).toList();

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

  /// Photo de profil de l'utilisateur connecté (null = initiale affichée).
  Uint8List? avatarBytes;

  Future<void> loadAvatar() async {
    try {
      final p = await api.call('GET', '/api/me/profile');
      avatarBytes = avatarFromDataUrl((p as Map)['avatar']);
      notifyListeners();
    } catch (_) {/* l'initiale reste affichée */}
  }

  /// Envoie (ou supprime avec null) la photo de profil. Lève ApiException en cas de refus.
  Future<void> setAvatar(Uint8List? bytes) async {
    await api.call('PUT', '/api/me/avatar', {'image': bytes == null ? null : avatarDataUrl(bytes)});
    avatarBytes = bytes;
    notifyListeners();
  }

  Future<void> start() async {
    await _loadConfig();
    final t = await store.readToken();
    if (t != null) {
      api.token = t;
      try {
        me = await api.me();
        auth = AuthStatus.signedIn;
        unawaited(loadAvatar());
        unawaited(AndroidPushPort.resync(api, lang));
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
    unawaited(loadAvatar());
    unawaited(AndroidPushPort.resync(api, lang));
  }

  /// Inscription libre d'un fidèle (le serveur ouvre directement une session).
  Future<void> register(String email, String displayName, String password) async {
    final t = await api.register(email.trim(), displayName.trim(), password);
    api.token = t;
    await store.saveToken(t);
    me = await api.me();
    auth = AuthStatus.signedIn;
    notifyListeners();
    unawaited(loadAvatar());
  }

  Future<void> signOut() async {
    // Cet appareil ne doit plus recevoir les notifications du compte qui part (appareil partagé).
    final push = devicePushPort();
    final device = push.stored('push_device');
    if (device != null) {
      try { await api.call('DELETE', '/api/me/devices/$device'); } catch (_) {}
      await push.unsubscribe();
      push.store('push_device', null);
    }
    try {
      await api.logout();
    } catch (_) {/* la session locale est supprimée dans tous les cas */}
    await store.clearToken();
    api.token = null;
    me = null;
    avatarBytes = null;
    announcements = [];
    events = [];
    groups = [];
    media = [];
    daily = null;
    await radio.stop();
    syncedAt.clear();
    try {
      await store.clearCache(); // le contenu en cache dépend du compte : il ne reste pas sur l'appareil
    } catch (_) {}
    auth = AuthStatus.signedOut;
    notifyListeners();
  }

  /// Charge la lecture et la prière d'un jour (AAAA-MM-JJ) ; sans date : aujourd'hui selon le fuseau de l'église.
  Future<void> loadDaily([String? date]) async {
    try {
      daily = await api.daily(date);
      dailyOffline = false;
      await _rememberDaily(daily!);
    } on ApiException catch (e) {
      if (e.status == 401) {
        await signOut();
        return;
      }
      dailyOffline = true;
      final c = await _recallDaily(date);
      if (c != null) daily = c;
    }
    notifyListeners();
  }

  // Lectures et prières : on garde les 7 dernières dates consultées.
  Future<void> _rememberDaily(Map<String, dynamic> d) async {
    final all = Map<String, dynamic>.from(((await _recall('daily')) as Map?) ?? {});
    all[d['date'] as String] = d;
    final keep = (all.keys.toList()..sort()).reversed.take(7).toList();
    await _remember('daily', {for (final k in keep) k: all[k]});
  }

  Future<Map<String, dynamic>?> _recallDaily(String? date) async {
    final all = ((await _recall('daily')) as Map?)?.cast<String, dynamic>();
    if (all == null || all.isEmpty) return null;
    final now = clock();
    final want = date ?? '${now.year.toString().padLeft(4, '0')}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
    final hit = all[want];
    return hit == null ? null : (hit as Map).cast<String, dynamic>();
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
      await _remember('announcements', announcements);
    } on ApiException catch (e) {
      if (e.status == 401) {
        await signOut();
        return;
      }
      announcementsOffline = true;
      if (announcements.isEmpty) {
        final c = await _recall('announcements');
        if (c != null) announcements = _maps(c);
      }
    }
    notifyListeners();
  }

  /// Événements et groupes (selon les modules activés de l'église).
  Future<void> loadActivities() async {
    try {
      if (config.modules.contains('events')) events = await api.events();
      if (config.modules.contains('groups')) groups = await api.groups();
      activitiesOffline = false;
      // Sans « registered » : l'inscription de la personne n'est pas gardée hors ligne.
      await _remember('events', [for (final e in events) {...e}..remove('registered')]);
    } on ApiException catch (e) {
      if (e.status == 401) {
        await signOut();
        return;
      }
      activitiesOffline = true;
      if (events.isEmpty) {
        final c = await _recall('events');
        if (c != null) events = _maps(c);
      }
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
      await _remember('media', media);
    } on ApiException catch (e) {
      if (e.status == 401) {
        await signOut();
        return;
      }
      mediaOffline = true;
      if (media.isEmpty) {
        final c = await _recall('media');
        // Hors ligne, on ne peut pas savoir si un direct est en cours : on ne garde que le contenu sans état temps réel.
        if (c != null) media = [for (final m in _maps(c)) if (m['kind'] != 'live' || m['liveStatus'] == 'ended') m];
      }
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
