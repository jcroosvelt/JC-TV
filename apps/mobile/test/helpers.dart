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

MockClient fakeServer({Map<String, dynamic>? config, bool down = false, List<Map<String, dynamic>>? anns, List<String>? log, List<Map<String, dynamic>>? sent, Future<http.Response?> Function(http.Request)? extra}) {
  final events = <Map<String, dynamic>>[
    {'id': 'e1', 'title': 'Veillée de prière', 'description': '', 'location': 'Temple', 'startsAt': '2030-12-31T20:00:00.000Z', 'endsAt': null, 'capacity': 2, 'registrationOpen': true, 'status': 'published', 'registeredCount': 1, 'registered': false},
    {'id': 'e2', 'title': 'Pique-nique', 'description': '', 'location': '', 'startsAt': '2030-12-30T10:00:00.000Z', 'endsAt': null, 'capacity': 1, 'registrationOpen': true, 'status': 'published', 'registeredCount': 1, 'registered': false},
  ];
  return MockClient((req) async {
    log?.add('${req.method} ${req.url.path}');
    if (down) throw http.ClientException('hors ligne');
    final extraResponse = await extra?.call(req);
    if (extraResponse != null) return extraResponse;
    http.Response j(Object b, [int s = 200]) => http.Response.bytes(utf8.encode(jsonEncode(b)), s, headers: {'content-type': 'application/json'});
    final authed = req.headers['authorization'] == 'Bearer tok123';
    switch ('${req.method} ${req.url.path}') {
      case 'GET /api/config': return j(config ?? cfgJson());
      case 'POST /api/auth/login':
        final b = jsonDecode(req.body) as Map;
        return (b['password'] == 'bon-mot-de-passe' && b['client'] == 'mobile')
            ? j({'token': 'tok123'}) : j({'error': 'Identifiants invalides.'}, 401);
      case 'POST /api/auth/register':
        final b = jsonDecode(req.body) as Map;
        sent?.add(b.cast<String, dynamic>());
        if (b['email'] == 'deja@test.fr') return j({'error': 'Impossible de créer ce compte avec ces informations.'}, 409);
        return (b['acceptTerms'] == true && b['client'] == 'mobile') ? j({'token': 'tok123'}, 201) : j({'error': 'x'}, 400);
      case 'GET /api/auth/me': return authed ? j({'user': {'id': 'u-marie', 'displayName': 'Marie', 'email': 'marie@test.fr'}, 'role': 'member', 'permissions': []}) : j({'error': 'x'}, 401);
      case 'GET /api/announcements':
        return authed ? j(anns ?? [{'id': '1', 'title': 'Culte dimanche', 'body': 'À 9h', 'urgent': true}]) : j({'error': 'x'}, 401);
      case 'GET /api/prayers':
        return authed ? j([
          {'id': 'l1', 'title': 'Prière modèle', 'category': 'Prières essentielles', 'body': 'Texte saisi par l\'église.', 'sortOrder': 0, 'status': 'published'},
          {'id': 'l2', 'title': 'Autre prière', 'category': 'Mariales', 'body': 'Autre texte.', 'sortOrder': 0, 'status': 'published'},
        ]) : j({'error': 'x'}, 401);
      case 'GET /api/daily':
        if (!authed) return j({'error': 'x'}, 401);
        final d = req.url.queryParameters['date'] ?? '2026-12-20';
        return j(d == '2026-12-20' ? {'date': d, 'reading': _reading, 'prayer': _prayer} : {'date': d, 'reading': null, 'prayer': null});
      case 'GET /api/events': return authed ? j(events) : j({'error': 'x'}, 401);
      case 'GET /api/groups': return authed ? j([{'id': 'g1', 'name': 'Chorale', 'kind': 'ministry', 'description': '', 'schedule': 'Jeudi 18 h 30', 'location': 'Grande salle', 'contact': ''}]) : j({'error': 'x'}, 401);
      case 'POST /api/events/e1/register':
        events[0] = {...events[0], 'registered': true, 'registeredCount': 2};
        return j(events[0]);
      case 'POST /api/events/e2/register': return j({'error': 'Cet événement est complet.'}, 409);
      case 'DELETE /api/events/e1/register':
        events[0] = {...events[0], 'registered': false, 'registeredCount': 1};
        return j(events[0]);
      case 'GET /api/media':
        return authed ? j([
          {'id': 'm1', 'kind': 'live', 'mediaType': 'video', 'title': 'Culte en direct', 'description': '', 'speaker': '', 'playbackUrl': 'https://x.test/l.m3u8', 'thumbnailUrl': null, 'rights': 'Diffusion autorisée', 'liveStatus': 'live', 'scheduledAt': null},
          {'id': 'm2', 'kind': 'live', 'mediaType': 'video', 'title': 'Veillée', 'description': '', 'speaker': '', 'playbackUrl': 'https://x.test/v.m3u8', 'thumbnailUrl': null, 'rights': 'r', 'liveStatus': 'scheduled', 'scheduledAt': '2030-12-31T20:00:00.000Z'},
          {'id': 'm3', 'kind': 'teaching', 'mediaType': 'audio', 'title': 'La grâce', 'description': 'Série', 'speaker': 'Pasteur Jean', 'playbackUrl': 'https://x.test/a.mp3', 'thumbnailUrl': null, 'rights': 'Droits réservés à l\'église', 'liveStatus': null, 'scheduledAt': null},
          {'id': 'm4', 'kind': 'radio', 'mediaType': 'audio', 'title': 'Radio de l\'église', 'description': '', 'speaker': '', 'playbackUrl': 'https://x.test/r', 'thumbnailUrl': null, 'rights': 'r', 'liveStatus': null, 'scheduledAt': null},
        ]) : j({'error': 'x'}, 401);
      case 'GET /api/me/deletion': return j(null as dynamic);
      case 'POST /api/me/deletion': return j({'id': 'd1', 'status': 'pending'}, 201);
      case 'GET /api/me/export': return j({'profile': {'email': 'a@b.c'}, 'prayerRequests': []});
      case 'POST /api/auth/forgot':
        sent?.add(jsonDecode(req.body) as Map<String, dynamic>);
        return j({'ok': true});
      case 'PUT /api/me/avatar':
        sent?.add(jsonDecode(req.body) as Map<String, dynamic>);
        return j({'avatar': (jsonDecode(req.body) as Map)['image']});
      case 'PATCH /api/me/profile': return j({'displayName': 'Nouveau', 'locale': 'ht'});
      case 'POST /api/me/password':
        final b = jsonDecode(req.body) as Map;
        return (b['next'] as String).length < 8 ? j({'error': 'Mot de passe : 8 caractères minimum.'}, 400) : j({'revokedSessions': 1});
      case 'GET /api/prayer-requests/wall':
        return j([{'id': 'w1', 'body': 'Pour la paix', 'category': 'family', 'createdAt': '2026-12-18T10:00:00Z', 'author': 'Marie-Jeanne', 'mine': false, 'supportCount': 2, 'supported': false, 'commentCount': 1}]);
      case 'POST /api/prayer-requests/w1/support':
        sent?.add(jsonDecode(req.body) as Map<String, dynamic>);
        return j({'supportCount': 3, 'supported': true});
      case 'GET /api/prayer-requests/w1/comments': return j([{'id': 'c1', 'body': 'Courage !', 'createdAt': '2026-12-18T11:00:00Z', 'author': 'Jean', 'mine': false}]);
      case 'POST /api/prayer-requests/w1/comments':
        sent?.add(jsonDecode(req.body) as Map<String, dynamic>);
        return j({'id': 'c2', 'body': 'Je prie pour vous', 'createdAt': '2026-12-18T12:00:00Z', 'author': 'Moi', 'mine': true}, 201);
      case 'POST /api/prayer-requests':
        sent?.add(jsonDecode(req.body) as Map<String, dynamic>);
        return j({'id': 'p1'}, 201);
      case 'GET /api/mass-intentions/options':
        return j({'types': [{'id': 't1', 'kind': 'type', 'label': 'Action de grâce', 'active': true}, {'id': 't2', 'kind': 'type', 'label': 'Requiem (pour un défunt)', 'active': true}],
          'circumstances': [{'id': 'c1', 'kind': 'circumstance', 'label': 'Anniversaire de mariage', 'active': true}]});
      case 'GET /api/mass-intentions':
        return j([{'id': 'i1', 'typeLabel': 'Requiem (pour un défunt)', 'circumstanceLabel': '', 'forWhom': 'Paul', 'details': '', 'preferredDate': null, 'status': 'scheduled', 'scheduledDate': '2030-05-02', 'response': 'Messe de 7 h', 'createdAt': '2030-01-01T10:00:00.000Z'}]);
      case 'POST /api/mass-intentions':
        sent?.add(jsonDecode(req.body) as Map<String, dynamic>);
        return j({'id': 'i2'}, 201);
      case 'POST /api/pastoral-requests':
        sent?.add(jsonDecode(req.body) as Map<String, dynamic>);
        return j({'id': 'r1'}, 201);
      case 'GET /api/me/requests':
        return j({'prayer': [{'id': 'p1', 'body': 'Mon intention', 'category': 'general', 'sharePublic': true, 'moderation': 'pending', 'status': 'new'}],
          'pastoral': [{'id': 'r1', 'kind': 'ceremony', 'subject': 'Baptême', 'message': '', 'contactPreference': 'app', 'contactValue': '', 'status': 'scheduled', 'response': 'Samedi 10 h'}]});
      case 'POST /api/pastoral-requests/r1/cancel': return j({'ok': true});
      case 'GET /api/me/notifications':
        return j([{'id': 'n1', 'category': 'events', 'title': 'Retraite samedi', 'body': 'Départ à 8 h.', 'sentAt': '2030-01-01T10:00:00.000Z'}]);
      case 'GET /api/me/notification-preferences': return j({'announcements': true, 'live': true, 'events': false, 'daily': true});
      case 'PUT /api/me/notification-preferences':
        sent?.add(jsonDecode(req.body) as Map<String, dynamic>);
        return j({'announcements': true, 'live': true, 'events': false, 'daily': true});
      case 'GET /api/media/m1/chat':
        return authed ? j({'open': true, 'canPost': true, 'muted': false, 'rules': 'Soyez respectueux.', 'messages': req.url.queryParameters.containsKey('after') ? [] : [
          {'id': 'c1', 'authorName': 'Paul', 'userId': 'u-paul', 'body': 'Bonjour de Léogâne', 'createdAt': '2030-01-01T10:00:00.000Z', 'cursor': '2030-01-01T10:00:00.000000Z'}]}) : j({'error': 'x'}, 401);
      case 'POST /api/media/m1/chat':
        sent?.add(jsonDecode(req.body) as Map<String, dynamic>);
        return j({'id': 'c2'}, 201);
      case 'POST /api/chat/messages/c1/report':
        sent?.add({'report': jsonDecode(req.body)});
        return j({'ok': true}, 201);
      case 'POST /api/chat/blocks/u-paul':
        sent?.add({'block': 'u-paul'});
        return j({'ok': true});
      case 'POST /api/auth/logout': return j({'ok': true});
    }
    return j({'error': 'inconnu'}, 404);
  });
}

AppState makeState({MockClient? server, SessionStore? store, BibleLoader? bibleLoader}) => AppState(
    api: ApiClient(baseUrl: 'http://test', client: server ?? fakeServer()), store: store ?? MemorySessionStore(), bibleLoader: bibleLoader);
