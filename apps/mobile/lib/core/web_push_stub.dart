/// Hors navigateur (application Android, tests) : pas de Web Push.
class WebPush {
  /// 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on'
  static Future<String> state() async => 'unsupported';
  static Future<String?> subscribe(String publicKey) async => null;
  static Future<void> unsubscribe() async {}
  static String? stored(String key) => null;
  static void store(String key, String? value) {}
}
