import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jc_church_app/features/media/media_page.dart';
import 'package:jc_church_app/main.dart';
import 'helpers.dart';

void main() {
  setUp(() => mediaSurfaceBuilder = (c, i) => Text('LECTEUR ${i['id']}'));

  testWidgets('Direct : en direct, à venir, radio et enseignements selon les modules', (t) async {
    t.view.physicalSize = const Size(800, 2400);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final s = makeState(server: fakeServer(config: cfgJson(modules: ['home', 'live', 'radio', 'teachings'])));
    await t.pumpWidget(ChurchApp(state: s));
    await t.pumpAndSettle();
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    await t.tap(find.text('Direct').last);
    await t.pumpAndSettle();
    for (final x in ['À venir', 'Radio', 'Homélies et catéchèse', 'Culte en direct', 'Veillée', 'La grâce', 'Radio de l\'église']) {
      expect(find.text(x), findsWidgets, reason: x);
    }
  });

  testWidgets('module radio désactivé : la radio n\'apparaît pas', (t) async {
    t.view.physicalSize = const Size(800, 2400);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final s = makeState(server: fakeServer(config: cfgJson(modules: ['home', 'live'])));
    await t.pumpWidget(ChurchApp(state: s));
    await t.pumpAndSettle();
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    await t.tap(find.text('Direct').last);
    await t.pumpAndSettle();
    expect(find.text('Culte en direct'), findsOneWidget);
    expect(find.text('Radio de l\'église'), findsNothing);
    expect(find.text('La grâce'), findsNothing);
  });

  testWidgets('détail : lecteur, orateur et droits affichés', (t) async {
    t.view.physicalSize = const Size(800, 2400);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final s = makeState(server: fakeServer(config: cfgJson(modules: ['home', 'teachings'])));
    await t.pumpWidget(ChurchApp(state: s));
    await t.pumpAndSettle();
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    await t.tap(find.text('Direct').last);
    await t.pumpAndSettle();
    await t.tap(find.text('La grâce'));
    await t.pumpAndSettle();
    expect(find.text('LECTEUR m3'), findsOneWidget);
    expect(find.text('Orateur : Pasteur Jean'), findsOneWidget);
    expect(find.textContaining('Droits : Droits réservés'), findsOneWidget);
  });

  test('youtubeVideoId : seulement les adresses watch?v=ID enregistrées par le serveur', () {
    expect(youtubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    expect(youtubeVideoId('https://www.youtube.com/watch?v=court'), isNull);
    expect(youtubeVideoId('http://www.youtube.com/watch?v=dQw4w9WgXcQ'), isNull);
    expect(youtubeVideoId('https://evil.example/watch?v=dQw4w9WgXcQ'), isNull);
    expect(youtubeVideoId('https://cdn.example/live.m3u8'), isNull);
  });
}
