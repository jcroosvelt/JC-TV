import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:jc_church_app/core/api_client.dart';
import 'package:jc_church_app/core/app_state.dart';
import 'package:jc_church_app/core/session_store.dart';
import 'package:jc_church_app/features/bible/bible.dart';

Map<String, dynamic> cfgJson({List<String> modules = const ['home', 'live', 'prayer', 'events'], List<String> langs = const ['fr', 'ht']}) => {
      'name': 'Église Test', 'shortName': 'Test', 'timezone': 'America/Port-au-Prince',
      'theme': {'primary': '#112233', 'secondary': '#aabbcc', 'mode': 'light'},
      'languages': langs, 'enabledModules': modules, 'contact': {},
    };

/// Faux serveur : reproduit le contrat de l'API du Lot 3/5.
const _reading = {'date': '2026-12-20', 'reference': 'Jean 3, 16-18', 'translation': 'Crampon 1923', 'source': 'Domaine public',
  'body': 'Car Dieu a tant aimé le monde.', 'meditation': 'L\'amour d\'abord.', 'commentary': 'Une note.', 'commentaryAuthor': 'Père Jean', 'status': 'published'};
const _prayer = {'date': '2026-12-20', 'title': 'Prière du matin', 'body': 'Seigneur, merci.', 'status': 'published'};

MockClient fakeServer({Map<String, dynamic>? config, bool down = false, List<Map<String, dynamic>>? anns, List<String>? log}) {
  return MockClient((req) async {
    log?.add('${req.method} ${req.url.path}');
    if (down) throw http.ClientException('hors ligne');
    http.Response j(Object b, [int s = 200]) => http.Response.bytes(utf8.encode(jsonEncode(b)), s, headers: {'content-type': 'application/json'});
    final authed = req.headers['authorization'] == 'Bearer tok123';
    switch ('${req.method} ${req.url.path}') {
      case 'GET /api/config': return j(config ?? cfgJson());
      case 'POST /api/auth/login':
        final b = jsonDecode(req.body) as Map;
        return (b['password'] == 'bon-mot-de-passe' && b['client'] == 'mobile')
            ? j({'token': 'tok123'}) : j({'error': 'Identifiants invalides.'}, 401);
      case 'GET /api/auth/me': return authed ? j({'user': {'displayName': 'Marie'}, 'role': 'member', 'permissions': []}) : j({'error': 'x'}, 401);
      case 'GET /api/announcements':
        return authed ? j(anns ?? [{'id': '1', 'title': 'Culte dimanche', 'body': 'À 9h', 'urgent': true}]) : j({'error': 'x'}, 401);
      case 'GET /api/daily':
        if (!authed) return j({'error': 'x'}, 401);
        final d = req.url.queryParameters['date'] ?? '2026-12-20';
        return j(d == '2026-12-20' ? {'date': d, 'reading': _reading, 'prayer': _prayer} : {'date': d, 'reading': null, 'prayer': null});
      case 'POST /api/auth/logout': return j({'ok': true});
    }
    return j({'error': 'inconnu'}, 404);
  });
}

AppState makeState({MockClient? server, SessionStore? store, BibleLoader? bibleLoader}) => AppState(
    api: ApiClient(baseUrl: 'http://test', client: server ?? fakeServer()), store: store ?? MemorySessionStore(), bibleLoader: bibleLoader);
