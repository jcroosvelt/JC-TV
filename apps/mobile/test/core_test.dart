import 'package:material_ui/material_ui.dart' show ThemeMode;
import 'package:flutter_test/flutter_test.dart';
import 'package:jc_church_app/core/api_client.dart';
import 'package:jc_church_app/core/app_state.dart';
import 'package:jc_church_app/core/church_config.dart';
import 'package:jc_church_app/core/session_store.dart';
import 'package:jc_church_app/core/strings.dart';
import 'helpers.dart';

void main() {
  group('ChurchConfig', () {
    test('lit thème, langues et modules', () {
      final c = ChurchConfig.fromJson(cfgJson());
      expect(c.name, 'Église Test');
      expect(c.primary.toARGB32(), 0xFF112233);
      expect(c.themeMode, ThemeMode.light);
      expect(c.modules, {'home', 'live', 'prayer', 'events'});
    });
    test('une couleur invalide retombe sur la valeur sûre', () {
      final c = ChurchConfig.fromJson({'name': 'X', 'theme': {'primary': 'rouge'}});
      expect(c.primary, ChurchConfig.fallback.primary);
    });
    test('une réponse vide ne plante pas', () {
      final c = ChurchConfig.fromJson({});
      expect(c.languages, ['fr']);
      expect(c.modules, {'home'});
    });
    test('aller-retour JSON pour le cache hors ligne', () {
      final c = ChurchConfig.fromJson(cfgJson());
      final c2 = ChurchConfig.fromJson(c.toJson());
      expect(c2.primary, c.primary);
      expect(c2.modules, c.modules);
    });
  });

  group('Strings', () {
    test('toutes les langues ont les mêmes clés que le français', () {
      final fr = const Strings('fr');
      for (final l in Strings.supported) {
        final t = Strings(l);
        for (final k in ['home', 'live', 'signIn', 'networkError', 'comingSoon', 'required', 'readingOfDay', 'prayerOfDay', 'noReading', 'previousDay', 'commentary']) {
          expect(t(k), isNot(k), reason: '$l manque $k');
        }
        expect(fr('home'), isNotEmpty);
      }
    });
    test('clé inconnue : renvoie la clé, langue inconnue : français', () {
      expect(const Strings('fr')('zzz'), 'zzz');
      expect(const Strings('xx')('home'), 'Accueil');
    });
  });

  group('ApiClient', () {
    test('login mobile renvoie un jeton, mauvais mot de passe => 401', () async {
      final api = ApiClient(baseUrl: 'http://test', client: fakeServer());
      expect(await api.login('a@b.c', 'bon-mot-de-passe'), 'tok123');
      expect(() => api.login('a@b.c', 'faux'), throwsA(isA<ApiException>().having((e) => e.status, 'status', 401)));
    });
    test('réseau coupé => ApiException réseau', () async {
      final api = ApiClient(baseUrl: 'http://test', client: fakeServer(down: true));
      expect(api.getConfig(), throwsA(isA<ApiException>().having((e) => e.isNetwork, 'isNetwork', true)));
    });
  });

  group('AppState', () {
    test('démarrage sans jeton : déconnecté, config chargée et mise en cache', () async {
      final store = MemorySessionStore();
      final s = makeState(store: store);
      await s.start();
      expect(s.auth, AuthStatus.signedOut);
      expect(s.config.name, 'Église Test');
      expect(store.config, isNotNull);
    });
    test('connexion enregistre le jeton ; déconnexion l\'efface', () async {
      final store = MemorySessionStore();
      final s = makeState(store: store);
      await s.start();
      await s.signIn(' a@b.c ', 'bon-mot-de-passe');
      expect(s.auth, AuthStatus.signedIn);
      expect(store.token, 'tok123');
      await s.signOut();
      expect(s.auth, AuthStatus.signedOut);
      expect(store.token, isNull);
    });
    test('jeton expiré (401) au démarrage : déconnexion propre', () async {
      final store = MemorySessionStore()..token = 'vieux';
      final s = makeState(store: store);
      await s.start();
      expect(s.auth, AuthStatus.signedOut);
      expect(store.token, isNull);
    });
    test('hors ligne au démarrage : garde la session et la config en cache', () async {
      final store = MemorySessionStore()
        ..token = 'tok123'
        ..config = '{"name":"Église Cache","enabledModules":["home"],"languages":["fr"],"theme":{},"contact":{}}';
      final s = makeState(server: fakeServer(down: true), store: store);
      await s.start();
      expect(s.auth, AuthStatus.signedIn);
      expect(s.config.name, 'Église Cache');
      expect(s.configFromCache, true);
    });
    test('annonces : succès puis marquage hors ligne sans perdre la liste', () async {
      final s = makeState();
      await s.start();
      await s.signIn('a@b.c', 'bon-mot-de-passe');
      await s.loadAnnouncements();
      expect(s.announcements.single['title'], 'Culte dimanche');
      final down = makeState(server: fakeServer(down: true));
      down.announcements = s.announcements;
      await down.loadAnnouncements();
      expect(down.announcementsOffline, true);
      expect(down.announcements, isNotEmpty);
    });
    test('shiftDate gère changements de mois, d\'année et années bissextiles', () {
      expect(AppState.shiftDate('2026-12-31', 1), '2027-01-01');
      expect(AppState.shiftDate('2027-01-01', -1), '2026-12-31');
      expect(AppState.shiftDate('2028-02-28', 1), '2028-02-29');
      expect(AppState.shiftDate('2026-03-01', -1), '2026-02-28');
    });
    test('loadDaily charge un jour, puis marque hors ligne sans effacer l\'affichage', () async {
      final s = makeState();
      await s.start();
      await s.signIn('a@b.c', 'bon-mot-de-passe');
      await s.loadDaily();
      expect((s.daily!['reading'] as Map)['reference'], 'Jean 3, 16-18');
      await s.loadDaily('2026-12-21');
      expect(s.daily!['reading'], isNull);
      final off = makeState(server: fakeServer(down: true));
      off.daily = s.daily;
      await off.loadDaily();
      expect(off.dailyOffline, true);
      expect(off.daily, isNotNull);
    });
    test('changement de langue limité aux langues de l\'église', () async {
      final s = makeState();
      await s.start();
      s.setLang('ht');
      expect(s.lang, 'ht');
      s.setLang('en');
      expect(s.lang, 'ht');
    });
  });
}
