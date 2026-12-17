import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:jc_church_app/core/api_client.dart';
import 'package:jc_church_app/core/app_state.dart';
import 'package:jc_church_app/core/session_store.dart';

Map<String, dynamic> cfgJson({List<String> modules = const ['home', 'live', 'prayer', 'events'], List<String> langs = const ['fr', 'ht']}) => {
      'name': 'Église Test', 'shortName': 'Test', 'timezone': 'America/Port-au-Prince',
      'theme': {'primary': '#112233', 'secondary': '#aabbcc', 'mode': 'light'},
      'languages': langs, 'enabledModules': modules, 'contact': {},
    };

/// Faux serveur : reproduit le contrat de l'API du Lot 3/5.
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
      case 'POST /api/auth/logout': return j({'ok': true});
    }
    return j({'error': 'inconnu'}, 404);
  });
}

AppState makeState({MockClient? server, SessionStore? store}) =>
    AppState(api: ApiClient(baseUrl: 'http://test', client: server ?? fakeServer()), store: store ?? MemorySessionStore());
