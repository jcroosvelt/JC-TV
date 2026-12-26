import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart' show TargetPlatform, defaultTargetPlatform, kIsWeb;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'api_client.dart';
import 'web_push.dart';

/// Notifications de cet appareil. Par défaut : navigateur (application web) ; remplaçable dans les tests.
class WebPushPort {
  const WebPushPort();
  String get platform => 'web';
  Future<String> state() => WebPush.state();
  Future<String?> subscribe(String key) => WebPush.subscribe(key);
  Future<void> unsubscribe() => WebPush.unsubscribe();
  String? stored(String key) => WebPush.stored(key);
  void store(String key, String? value) => WebPush.store(key, value);
  /// Réponse de /api/push/key → ce qu'il faut pour s'abonner, ou null si le serveur ne sait pas envoyer vers cet appareil.
  String? serverKey(Map<String, dynamic> k) => k['enabled'] == true ? k['publicKey'] as String? : null;
}

/// Application Android : Firebase Cloud Messaging. Actif seulement si l'APK a été fabriquée avec la configuration Firebase de l'église.
class AndroidPushPort extends WebPushPort {
  const AndroidPushPort();

  static const _storage = FlutterSecureStorage();
  static bool available = false;
  static bool _refused = false;
  static String? _deviceId;

  /// À appeler une fois au démarrage. Sans configuration Firebase, les notifications restent simplement indisponibles.
  static Future<void> init() async {
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return;
    try {
      await Firebase.initializeApp();
      _deviceId = await _storage.read(key: 'push_device');
      available = true;
    } catch (_) {/* APK sans Firebase */}
  }

  /// Le jeton Firebase peut changer : on le redonne au serveur à chaque ouverture, si la personne avait accepté.
  static Future<void> resync(ApiClient api, String locale) async {
    if (!available || _deviceId == null) return;
    try {
      // ignore: deprecated_member_use
      final token = await FirebaseMessaging.instance.getToken();
      if (token == null) return;
      final d = await api.call('POST', '/api/me/devices', {'platform': 'android', 'token': token, 'locale': locale}) as Map<String, dynamic>;
      const AndroidPushPort().store('push_device', d['id'] as String?);
    } catch (_) {/* réseau : on réessaiera */}
  }

  static bool _granted(NotificationSettings s) => s.authorizationStatus == AuthorizationStatus.authorized;

  @override
  String get platform => 'android';
  @override
  Future<String> state() async {
    if (!available) return 'unsupported';
    if (_refused) return 'denied';
    final ok = _granted(await FirebaseMessaging.instance.getNotificationSettings());
    return ok && _deviceId != null ? 'on' : 'off';
  }

  @override
  Future<String?> subscribe(String key) async {
    if (!_granted(await FirebaseMessaging.instance.requestPermission())) {
      _refused = true;
      return null;
    }
    _refused = false;
    await FirebaseMessaging.instance.setAutoInitEnabled(true);
    // ignore: deprecated_member_use
    return FirebaseMessaging.instance.getToken();
  }

  @override
  Future<void> unsubscribe() async {
    try {
      await FirebaseMessaging.instance.setAutoInitEnabled(false);
      // ignore: deprecated_member_use
      await FirebaseMessaging.instance.deleteToken();
    } catch (_) {/* le serveur a déjà retiré l'appareil */}
  }

  @override
  String? stored(String key) => _deviceId;
  @override
  void store(String key, String? value) {
    _deviceId = value;
    (value == null ? _storage.delete(key: key) : _storage.write(key: key, value: value)).catchError((_) {});
  }

  @override
  String? serverKey(Map<String, dynamic> k) => k['android'] == true ? '' : null;
}

WebPushPort devicePushPort() => kIsWeb ? const WebPushPort() : const AndroidPushPort();
