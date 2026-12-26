import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:jc_church_app/core/app_state.dart';
import 'package:jc_church_app/features/member/web_notifications.dart';
import 'helpers.dart';

class FakePort extends WebPushPort {
  String st;
  final bool grant;
  final store_ = <String, String?>{};
  int subscribed = 0, unsubscribed = 0;
  FakePort(this.st, {this.grant = true});
  @override
  Future<String> state() async => st;
  @override
  Future<String?> subscribe(String key) async {
    subscribed++;
    if (!grant) { st = 'denied'; return null; }
    st = 'on';
    return '{"endpoint":"https://fcm.googleapis.com/fcm/send/x","keys":{"p256dh":"p","auth":"a"}}';
  }
  @override
  Future<void> unsubscribe() async { unsubscribed++; st = 'off'; }
  @override
  String? stored(String key) => store_[key];
  @override
  void store(String key, String? value) => store_[key] = value;
}

class FakeAndroidPort extends FakePort {
  FakeAndroidPort(super.st);
  @override
  String get platform => 'android';
  @override
  String? serverKey(Map<String, dynamic> k) => k['android'] == true ? '' : null;
}

Future<AppState> mount(WidgetTester t, FakePort port, {bool enabled = true, List<String>? calls}) async {
  final s = makeState(server: fakeServer(extra: (http.Request r) async {
    calls?.add('${r.method} ${r.url.path}');
    if (r.url.path == '/api/push/key') return http.Response(jsonEncode(enabled ? {'enabled': true, 'publicKey': 'BKEY'} : {'enabled': false}), 200, headers: {'content-type': 'application/json'});
    if (r.url.path == '/api/me/devices' && r.method == 'POST') return http.Response(jsonEncode({'id': 'dev-1', 'platform': 'web'}), 201, headers: {'content-type': 'application/json'});
    if (r.url.path.startsWith('/api/me/devices/') && r.method == 'DELETE') return http.Response(jsonEncode({'ok': true}), 200, headers: {'content-type': 'application/json'});
    return null;
  }));
  await t.pumpWidget(ChangeNotifierProvider<AppState>.value(value: s, child: MaterialApp(home: Scaffold(body: WebNotificationsTile(key: UniqueKey(), port: port)))));
  await t.pumpAndSettle();
  return s;
}

void main() {
  testWidgets('activer : demande l\'autorisation, enregistre l\'abonnement, puis désactiver le retire', (t) async {
    final port = FakePort('off'), calls = <String>[];
    await mount(t, port, calls: calls);
    expect(find.text('Recevoir les notifications'), findsOneWidget);
    await t.tap(find.byType(Switch));
    await t.pumpAndSettle();
    expect(port.subscribed, 1);
    expect(calls, contains('POST /api/me/devices'));
    expect(t.widget<Switch>(find.byType(Switch)).value, isTrue);
    expect(port.store_['push_device'], 'dev-1');
    await t.tap(find.byType(Switch));
    await t.pumpAndSettle();
    expect(port.unsubscribed, 1);
    expect(calls, contains('DELETE /api/me/devices/dev-1'));
    expect(t.widget<Switch>(find.byType(Switch)).value, isFalse);
  });

  testWidgets('autorisation refusée : rien n\'est enregistré, message clair', (t) async {
    final port = FakePort('off', grant: false), calls = <String>[];
    await mount(t, port, calls: calls);
    await t.tap(find.byType(Switch));
    await t.pumpAndSettle();
    expect(calls.where((c) => c == 'POST /api/me/devices'), isEmpty);
    expect(find.textContaining('Notifications refusées'), findsOneWidget);
    expect(t.widget<Switch>(find.byType(Switch)).onChanged, isNull);
  });

  testWidgets('iPhone non installé, navigateur sans push, église sans clés : interrupteur bloqué avec explication', (t) async {
    await mount(t, FakePort('needs-install'));
    expect(find.textContaining('écran d\'accueil'), findsOneWidget);
    expect(t.widget<Switch>(find.byType(Switch)).onChanged, isNull);
    await mount(t, FakePort('unsupported'));
    expect(find.textContaining('ne permet pas les notifications'), findsOneWidget);
    await mount(t, FakePort('off'), enabled: false);
    expect(find.textContaining('pas encore activé'), findsOneWidget);
    expect(t.widget<Switch>(find.byType(Switch)).onChanged, isNull);
  });

  testWidgets('déjà abonné : l\'appareil est rattaché au membre connecté à l\'ouverture', (t) async {
    final calls = <String>[];
    await mount(t, FakePort('on'), calls: calls);
    expect(calls, contains('POST /api/me/devices'));
    expect(t.widget<Switch>(find.byType(Switch)).value, isTrue);
  });

  testWidgets('Android : abonnement enregistré comme appareil Android, seulement si le serveur a Firebase', (t) async {
    final port = FakeAndroidPort('off'), calls = <String>[];
    final bodies = <String>[];
    final s = makeState(server: fakeServer(extra: (http.Request r) async {
      calls.add('${r.method} ${r.url.path}');
      if (r.url.path == '/api/push/key') return http.Response(jsonEncode({'enabled': true, 'publicKey': 'BKEY', 'android': true}), 200, headers: {'content-type': 'application/json'});
      if (r.url.path == '/api/me/devices') { bodies.add(r.body); return http.Response(jsonEncode({'id': 'dev-a'}), 201, headers: {'content-type': 'application/json'}); }
      return null;
    }));
    await t.pumpWidget(ChangeNotifierProvider<AppState>.value(value: s, child: MaterialApp(home: Scaffold(body: WebNotificationsTile(key: UniqueKey(), port: port)))));
    await t.pumpAndSettle();
    await t.tap(find.byType(Switch));
    await t.pumpAndSettle();
    expect(jsonDecode(bodies.single)['platform'], 'android');
  });

  testWidgets('Android, serveur sans Firebase : interrupteur bloqué', (t) async {
    await mount(t, FakeAndroidPort('off'));
    expect(find.textContaining('pas encore activé'), findsOneWidget);
    expect(t.widget<Switch>(find.byType(Switch)).onChanged, isNull);
  });
}
