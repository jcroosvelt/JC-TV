import 'dart:js_interop';

@JS('jcApp.pushState')
external JSPromise<JSString> _pushState();
@JS('jcApp.pushSubscribe')
external JSPromise<JSAny?> _pushSubscribe(JSString publicKey);
@JS('jcApp.pushUnsubscribe')
external JSPromise<JSAny?> _pushUnsubscribe();
@JS('jcApp.storeGet')
external JSAny? _storeGet(JSString key);
@JS('jcApp.storeSet')
external void _storeSet(JSString key, JSString? value);

/// Pont vers web/pwa.js (voir ce fichier). Toute erreur du navigateur devient « non pris en charge » : l'application ne plante jamais pour une notification.
class WebPush {
  static Future<String> state() async {
    try {
      return (await _pushState().toDart).toDart;
    } catch (_) {
      return 'unsupported';
    }
  }

  /// À appeler directement depuis le geste de l'utilisateur. Renvoie l'abonnement (JSON) ou null s'il est refusé.
  static Future<String?> subscribe(String publicKey) async {
    try {
      final r = await _pushSubscribe(publicKey.toJS).toDart;
      return r == null ? null : (r as JSString).toDart;
    } catch (_) {
      return null;
    }
  }

  static Future<void> unsubscribe() async {
    try {
      await _pushUnsubscribe().toDart;
    } catch (_) {}
  }

  static String? stored(String key) {
    try {
      final v = _storeGet(key.toJS);
      return v == null ? null : (v as JSString).toDart;
    } catch (_) {
      return null;
    }
  }

  static void store(String key, String? value) {
    try {
      _storeSet(key.toJS, value?.toJS);
    } catch (_) {}
  }
}
