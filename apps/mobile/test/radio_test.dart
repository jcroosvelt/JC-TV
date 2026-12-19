import 'dart:async';
import 'package:fake_async/fake_async.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:jc_church_app/core/app_state.dart';
import 'package:jc_church_app/core/radio_player.dart';
import 'package:jc_church_app/main.dart';
import 'helpers.dart';

class FakeRadio implements RadioBackend {
  final calls = <String>[];
  bool autoPlay = true;
  final _c = StreamController<RadioPhase>.broadcast();
  @override
  Stream<RadioPhase> get phases => _c.stream;
  @override
  Future<void> start(Uri url, {required String id, required String title, required String album}) async {
    calls.add('start $url $id $album');
    if (autoPlay) _c.add(RadioPhase.playing);
  }
  @override
  Future<void> pause() async { calls.add('pause'); _c.add(RadioPhase.paused); }
  @override
  Future<void> resume() async { calls.add('resume'); _c.add(RadioPhase.playing); }
  @override
  Future<void> stop() async { calls.add('stop'); _c.add(RadioPhase.idle); }
  void emit(RadioPhase p) => _c.add(p);
  @override
  String? get diagnostic => null;
}

const radio = {'id': 'm4', 'kind': 'radio', 'mediaType': 'audio', 'title': 'Radio de l\'église', 'playbackUrl': 'https://x.test/r'};

void main() {
  group('RadioController', () {
    test('lance, met en pause, reprend, puis arrête', () async {
      final b = FakeRadio();
      final r = RadioController(backend: b, album: 'Saint Jude TV');
      await r.toggle(radio);
      await pumpEventQueue();
      expect(r.phase, RadioPhase.playing);
      expect(b.calls.single, 'start https://x.test/r m4 Saint Jude TV');
      await r.toggle(radio);
      await pumpEventQueue();
      expect(r.phase, RadioPhase.paused);
      await r.toggle(radio);
      await pumpEventQueue();
      expect(b.calls, ['start https://x.test/r m4 Saint Jude TV', 'pause', 'resume']);
      await r.stop();
      expect(r.current, isNull);
      expect(r.phase, RadioPhase.idle);
    });
    test('adresse non https refusée : jamais envoyée au lecteur', () async {
      final b = FakeRadio();
      final r = RadioController(backend: b);
      await r.toggle({...radio, 'playbackUrl': 'http://x.test/r'});
      expect(r.phase, RadioPhase.error);
      expect(b.calls, isEmpty);
    });
    test('reprise automatique : le flux tombe, on relance avec un délai croissant, puis on abandonne proprement', () {
      fakeAsync((fa) {
        final b = FakeRadio()..autoPlay = false;
        final r = RadioController(backend: b);
        r.toggle(radio); fa.flushMicrotasks();
        expect(b.calls.length, 1);
        b.emit(RadioPhase.error); fa.flushMicrotasks();
        expect(r.reconnecting, isTrue); expect(r.phase, RadioPhase.loading);
        fa.elapse(const Duration(milliseconds: 1100)); fa.flushMicrotasks();
        expect(b.calls.length, 2);                       // relancé après 1 s
        b.emit(RadioPhase.error); fa.flushMicrotasks();
        fa.elapse(const Duration(seconds: 1)); fa.flushMicrotasks();
        expect(b.calls.length, 2);                       // 2e délai = 2 s : pas encore
        fa.elapse(const Duration(seconds: 1)); fa.flushMicrotasks();
        expect(b.calls.length, 3);
        for (var i = 0; i < 10; i++) { b.emit(RadioPhase.error); fa.flushMicrotasks(); fa.elapse(const Duration(seconds: 40)); fa.flushMicrotasks(); }
        expect(r.phase, RadioPhase.error);               // abandon après maxRetries
        expect(b.calls.length, 1 + RadioController.maxRetries);
        r.dispose();
      });
    });
    test('chargement qui n\'aboutit jamais : relancé après le délai de blocage ; la pause volontaire n\'est jamais relancée', () {
      fakeAsync((fa) {
        final b = FakeRadio()..autoPlay = false;
        final r = RadioController(backend: b);
        r.toggle(radio); fa.flushMicrotasks();
        b.emit(RadioPhase.loading); fa.flushMicrotasks();
        fa.elapse(RadioController.stallLimit + const Duration(seconds: 2)); fa.flushMicrotasks();
        expect(r.reconnecting, isTrue);
        fa.elapse(const Duration(seconds: 2)); fa.flushMicrotasks();
        expect(b.calls.length, 2);
        b.emit(RadioPhase.playing); fa.flushMicrotasks();
        expect(r.reconnecting, isFalse);
        r.toggle(radio); fa.flushMicrotasks();            // pause voulue
        b.emit(RadioPhase.error); fa.flushMicrotasks();
        fa.elapse(const Duration(minutes: 2)); fa.flushMicrotasks();
        expect(b.calls.where((c) => c.startsWith('start')).length, 2);
        r.dispose();
      });
    });
    test('pendant une reconnexion, un appui annule la reprise automatique', () async {
      final b = FakeRadio()..autoPlay = false;
      final r = RadioController(backend: b);
      await r.toggle(radio);
      b.emit(RadioPhase.error);
      await pumpEventQueue();
      expect(r.reconnecting, isTrue);
      await r.toggle(radio);                      // l'utilisateur renonce
      expect(r.reconnecting, isFalse);
      expect(b.calls, ['start https://x.test/r m4 ', 'pause']);
      r.dispose();
    });
  });

  testWidgets('accueil : le bouton radio lance directement le flux, la barre de lecture reste visible et permet d\'arrêter', (t) async {
    t.view.physicalSize = const Size(800, 2400);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final b = FakeRadio();
    final base = makeState(server: fakeServer(config: cfgJson(modules: ['home', 'live', 'radio'])));
    final s = AppState(api: base.api, store: base.store, radio: RadioController(backend: b, album: 'Saint Jude TV'));
    await t.pumpWidget(ChurchApp(state: s));
    await t.pumpAndSettle();
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    expect(find.text('Radio de l\'église'), findsOneWidget);
    await t.tap(find.byTooltip('Écouter la radio'));
    await t.pumpAndSettle();
    expect(b.calls.single, startsWith('start https://x.test/r'));
    expect(find.textContaining('En lecture'), findsWidgets);
    // la barre persiste quand on change d'onglet
    await t.tap(find.text('Direct').last);
    await t.pumpAndSettle();
    expect(find.byTooltip('Arrêter la radio'), findsOneWidget);
    await t.tap(find.byTooltip('Arrêter la radio'));
    await t.pumpAndSettle();
    expect(b.calls.last, 'stop');
    expect(find.byTooltip('Arrêter la radio'), findsNothing);
  });

  testWidgets('le bouton radio de l\'accueil est visible même sans module radio', (t) async {
    t.view.physicalSize = const Size(800, 2400);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final s = makeState(server: fakeServer(config: cfgJson(modules: ['home', 'live'])));
    await t.pumpWidget(ChurchApp(state: s));
    await t.pumpAndSettle();
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    expect(find.byTooltip('Écouter la radio'), findsOneWidget);
  });

  testWidgets('déconnexion : la radio s\'arrête', (t) async {
    final b = FakeRadio();
    final base = makeState();
    final s = AppState(api: base.api, store: base.store, radio: RadioController(backend: b));
    await s.start();
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await s.radio.toggle(radio);
    await s.signOut();
    expect(b.calls.last, 'stop');
  });
}
