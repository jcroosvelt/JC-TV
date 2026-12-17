import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'api_client.dart';
import 'church_config.dart';
import 'session_store.dart';

enum AuthStatus { unknown, signedOut, signedIn }

/// État global : configuration de l'église, session, annonces.
class AppState extends ChangeNotifier {
  final ApiClient api;
  final SessionStore store;
  AppState({required this.api, required this.store});

  ChurchConfig config = ChurchConfig.fallback;
  bool configFromCache = false;
  AuthStatus auth = AuthStatus.unknown;
  Map<String, dynamic>? me;
  List<Map<String, dynamic>> announcements = [];
  bool announcementsOffline = false;
  String lang = 'fr';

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

  Future<void> signOut() async {
    try {
      await api.logout();
    } catch (_) {/* la session locale est supprimée dans tous les cas */}
    await store.clearToken();
    api.token = null;
    me = null;
    announcements = [];
    auth = AuthStatus.signedOut;
    notifyListeners();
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
}
