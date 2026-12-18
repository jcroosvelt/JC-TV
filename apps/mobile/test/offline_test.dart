import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:jc_church_app/core/app_state.dart';
import 'package:jc_church_app/core/session_store.dart';
import 'package:jc_church_app/main.dart';
import 'helpers.dart';

void main() {
  group('mode hors ligne : cache de contenus', () {
    test('succès : écrit un cache daté ; redémarrage hors ligne : contenu restauré avec sa date de synchronisation', () async {
      final store = MemorySessionStore();
      var now = DateTime(2026, 12, 20, 9, 30);
      final online = makeState(store: store);
      final s1 = AppState(api: online.api, store: store, clock: () => now);
      await s1.start();
      await s1.signIn('a@b.c', 'bon-mot-de-passe');
      await s1.loadAnnouncements();
      await s1.loadDaily();
      await s1.loadActivities();
      await s1.loadMedia();
      expect(s1.syncedAt.keys, containsAll(['announcements', 'daily', 'events', 'media']));
      // les inscriptions personnelles ne sont jamais écrites dans le cache
      expect(store.cache['events'], isNot(contains('registered"')));
      expect(store.cache['events'], contains('Veillée de prière'));

      now = DateTime(2026, 12, 20, 18, 0);
      final down = makeState(server: fakeServer(down: true), store: store);
      final s2 = AppState(api: down.api, store: store, clock: () => now);
      await s2.start();
      expect(s2.auth, AuthStatus.signedIn);
      await s2.loadAnnouncements();
      await s2.loadDaily();
      await s2.loadActivities();
      expect(s2.announcementsOffline, true);
      expect(s2.announcements.single['title'], 'Culte dimanche');
      expect(s2.daily!['reading']['reference'], 'Jean 3, 16-18');
      expect(s2.events.map((e) => e['title']), contains('Veillée de prière'));
      expect(s2.syncedAt['announcements'], DateTime(2026, 12, 20, 9, 30));
      expect(s2.isStale('announcements'), false);
    });

    test('données anciennes : signalées comme périmées après 72 h, jetées après 30 jours', () async {
      final store = MemorySessionStore();
      var now = DateTime(2026, 12, 1, 8);
      final on = makeState(store: store);
      final s1 = AppState(api: on.api, store: store, clock: () => now);
      await s1.start();
      await s1.signIn('a@b.c', 'bon-mot-de-passe');
      await s1.loadAnnouncements();

      now = DateTime(2026, 12, 6, 8);   // 5 jours plus tard
      final d1 = makeState(server: fakeServer(down: true), store: store);
      final s2 = AppState(api: d1.api, store: store, clock: () => now);
      await s2.start();
      await s2.loadAnnouncements();
      expect(s2.announcements, isNotEmpty);
      expect(s2.isStale('announcements'), true);

      now = DateTime(2027, 1, 15, 8);   // plus de 30 jours
      final d2 = makeState(server: fakeServer(down: true), store: store);
      final s3 = AppState(api: d2.api, store: store, clock: () => now);
      await s3.start();
      await s3.loadAnnouncements();
      expect(s3.announcements, isEmpty);
      expect(s3.syncedAt['announcements'], isNull);
    });

    test('un cache illisible est ignoré sans erreur', () async {
      final store = MemorySessionStore()..token = 'tok123';
      store.cache['announcements'] = '{pas du json';
      store.cache['events'] = jsonEncode({'v': 99, 'savedAt': DateTime.now().toIso8601String(), 'data': []});
      final s = makeState(server: fakeServer(down: true), store: store);
      await s.start();
      await s.loadAnnouncements();
      await s.loadActivities();
      expect(s.announcements, isEmpty);
      expect(s.events, isEmpty);
    });

    test('hors ligne : un direct en cache n\'est jamais présenté comme en cours', () async {
      final store = MemorySessionStore();
      store.cache['media'] = jsonEncode({'v': 1, 'savedAt': DateTime.now().toUtc().toIso8601String(), 'data': [
        {'id': 'l1', 'kind': 'live', 'liveStatus': 'live', 'title': 'Messe'},
        {'id': 'l2', 'kind': 'live', 'liveStatus': 'scheduled', 'title': 'Veillée'},
        {'id': 'l3', 'kind': 'live', 'liveStatus': 'ended', 'title': 'Messe d\'hier'},
        {'id': 't1', 'kind': 'teaching', 'title': 'Catéchèse'},
      ]});
      store.token = 'tok123';
      final s = makeState(server: fakeServer(down: true), store: store);
      await s.start();
      await s.loadMedia();
      expect(s.media.map((m) => m['id']), ['l3', 't1']);
    });

    test('déconnexion : cache vidé, rien de personnel ne reste sur l\'appareil', () async {
      final store = MemorySessionStore();
      final s = makeState(store: store);
      await s.start();
      await s.signIn('a@b.c', 'bon-mot-de-passe');
      await s.loadAnnouncements();
      expect(store.cache, isNotEmpty);
      await s.signOut();
      expect(store.cache, isEmpty);
      expect(s.syncedAt, isEmpty);
    });

    test('lectures : on garde au plus 7 dates', () async {
      final store = MemorySessionStore();
      final s = makeState(store: store);
      await s.start();
      await s.signIn('a@b.c', 'bon-mot-de-passe');
      for (var i = 1; i <= 9; i++) {
        await s.loadDaily('2026-12-${i.toString().padLeft(2, '0')}');
      }
      final all = (jsonDecode(store.cache['daily']!) as Map)['data'] as Map;
      expect(all.length, 7);
      expect(all.containsKey('2026-12-01'), false);
      expect(all.containsKey('2026-12-09'), true);
    });
  });

  testWidgets('bandeau de fraîcheur : date de la dernière synchronisation affichée, inscription désactivée hors ligne', (t) async {
    t.view.physicalSize = const Size(800, 2400);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final store = MemorySessionStore();
    final on = makeState(store: store);
    final s1 = AppState(api: on.api, store: store, clock: () => DateTime(2026, 12, 18, 10, 5));
    await s1.start();
    await s1.signIn('a@b.c', 'bon-mot-de-passe');
    await s1.loadActivities();
    final off = makeState(server: fakeServer(down: true), store: store, bibleLoader: null);
    final s2 = AppState(api: off.api, store: store, clock: () => DateTime(2026, 12, 18, 12));
    await t.pumpWidget(ChurchApp(state: s2));
    await t.pumpAndSettle();
    expect(s2.auth, AuthStatus.signedIn);
    await t.tap(find.text('Activités').last);
    await t.pumpAndSettle();
    expect(find.textContaining('Hors ligne — données du 18/12/2026 à 10:05'), findsOneWidget);
    expect(find.text('Veillée de prière'), findsOneWidget);
    final btn = t.widget<FilledButton>(find.widgetWithText(FilledButton, 'S\'inscrire').first);
    expect(btn.onPressed, isNull);
  });
}
