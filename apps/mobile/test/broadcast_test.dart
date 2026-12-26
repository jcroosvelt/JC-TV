import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:jc_church_app/core/api_client.dart';
import 'package:jc_church_app/features/staff/broadcast_session.dart';
import 'package:jc_church_app/features/staff/dashboard_page.dart';

void main() {
  late List<String> calls;
  late BroadcastSession session;
  setUp(() {
    calls = [];
    final client = MockClient((r) async {
      calls.add('${r.method} ${r.url.path} ${r.body}'.trim());
      if (r.method == 'POST') {
        return http.Response(jsonEncode({'id': 'i1', 'mediaId': 'm1', 'ingest': {'rtmpsUrl': 'rtmps://x/live/', 'streamKey': 'k'}}), 201);
      }
      return http.Response('{}', 200);
    });
    session = BroadcastSession(ApiClient(baseUrl: 'https://x', client: client));
  });

  test('les fidèles ne sont prévenus qu\'à l\'annonce, et la clôture termine le direct', () async {
    await session.prepare('Messe', 'Droits');
    expect(session.live, isFalse);
    await session.goLive();
    await session.end();
    expect(calls[1], 'PATCH /api/media/m1 {"status":"published","liveStatus":"live"}');
    expect(calls[2], 'PATCH /api/media/m1 {"status":"published","liveStatus":"ended"}');
    expect(session.live, isFalse);
  });

  test('un direct jamais annoncé est supprimé, un direct en cours ne l\'est pas', () async {
    await session.prepare('Messe', 'Droits');
    await session.abandon();
    expect(calls.last, 'DELETE /api/admin/live-inputs/i1');
    await session.prepare('Messe', 'Droits');
    await session.goLive();
    final n = calls.length;
    await session.abandon();
    expect(calls.length, n);
  });

  test('le direct vidéo est réservé à la gestion des médias', () {
    expect(canBroadcast({'permissions': ['content.write']}), isFalse);
    expect(canBroadcast({'permissions': ['media.write']}), isTrue);
    expect(canBroadcast(null), isFalse);
  });
}
