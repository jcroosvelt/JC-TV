import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Stockage du jeton et du cache de configuration. Interface pour pouvoir tester sans plateforme.
abstract class SessionStore {
  Future<String?> readToken();
  Future<void> saveToken(String token);
  Future<void> clearToken();
  Future<String?> readConfigCache();
  Future<void> saveConfigCache(String json);
  /// Cache de contenus (lectures, annonces, événements, médias). Vidé à la déconnexion.
  Future<String?> readCache(String key);
  Future<void> writeCache(String key, String json);
  Future<void> clearCache();
}

class SecureSessionStore implements SessionStore {
  static const _s = FlutterSecureStorage();
  @override
  Future<String?> readToken() => _s.read(key: 'token');
  @override
  Future<void> saveToken(String t) => _s.write(key: 'token', value: t);
  @override
  Future<void> clearToken() => _s.delete(key: 'token');
  @override
  Future<String?> readConfigCache() => _s.read(key: 'config');
  @override
  Future<void> saveConfigCache(String j) => _s.write(key: 'config', value: j);
  @override
  Future<String?> readCache(String key) => _s.read(key: 'cache:$key');
  @override
  Future<void> writeCache(String key, String json) => _s.write(key: 'cache:$key', value: json);
  @override
  Future<void> clearCache() async {
    final all = await _s.readAll();
    for (final k in all.keys.where((k) => k.startsWith('cache:'))) {
      await _s.delete(key: k);
    }
  }
}

class MemorySessionStore implements SessionStore {
  String? token;
  String? config;
  final Map<String, String> cache = {};
  @override
  Future<String?> readToken() async => token;
  @override
  Future<void> saveToken(String t) async => token = t;
  @override
  Future<void> clearToken() async => token = null;
  @override
  Future<String?> readConfigCache() async => config;
  @override
  Future<void> saveConfigCache(String j) async => config = j;
  @override
  Future<String?> readCache(String key) async => cache[key];
  @override
  Future<void> writeCache(String key, String json) async => cache[key] = json;
  @override
  Future<void> clearCache() async => cache.clear();
}
