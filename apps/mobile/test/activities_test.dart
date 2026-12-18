import 'dart:ui' show Size;
import 'package:flutter_test/flutter_test.dart';
import 'package:jc_church_app/features/activities/activities_page.dart';
import 'package:jc_church_app/main.dart';
import 'helpers.dart';

void main() {
  testWidgets('Activités : événements et groupes selon les modules', (t) async {
    t.view.physicalSize = const Size(800, 2400);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final s = makeState(server: fakeServer(config: cfgJson(modules: ['home', 'events', 'groups'])));
    await t.pumpWidget(ChurchApp(state: s));
    await t.pumpAndSettle();
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    await t.tap(find.text('Activités').last);
    await t.pumpAndSettle();
    expect(find.text('Veillée de prière'), findsOneWidget);
    expect(find.text('Chorale'), findsOneWidget);
    expect(find.text('Ministère'), findsOneWidget);
    expect(find.text('Jeudi 18 h 30'), findsOneWidget);
  });

  testWidgets('inscription puis désinscription', (t) async {
    final s = makeState(server: fakeServer());
    await t.pumpWidget(ChurchApp(state: s));
    await t.pumpAndSettle();
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    await t.tap(find.text('Activités').last);
    await t.pumpAndSettle();
    await t.tap(find.text('S\'inscrire').first);
    await t.pumpAndSettle();
    expect(find.textContaining('Inscrit'), findsOneWidget);
    await t.tap(find.textContaining('Inscrit'));
    await t.pumpAndSettle();
    expect(find.textContaining('Inscrit'), findsNothing);
  });

  testWidgets('événement complet : bouton désactivé ; refus serveur affiché', (t) async {
    final s = makeState(server: fakeServer());
    await s.start();
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await s.loadActivities();
    expect(await s.toggleRegistration(s.events[1]), isFalse);
    expect(s.activitiesError, 'Cet événement est complet.');
    expect(s.events[1]['registered'], isFalse);
  });

  test('formatWhen : JJ/MM/AAAA HH:MM', () {
    final out = formatWhen('2030-12-31T20:00:00.000Z');
    expect(RegExp(r'^\d{2}/\d{2}/\d{4} \d{2}:\d{2}$').hasMatch(out), isTrue);
  });
}
