import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jc_church_app/features/media/media_page.dart';
import 'package:jc_church_app/features/media/live_chat.dart';
import 'package:jc_church_app/main.dart';
import 'helpers.dart';


void main() {
  setUp(() {
    mediaSurfaceBuilder = (c, i) => Text('LECTEUR ${i['id']}');
    chatPollInterval = const Duration(hours: 1);   // pas de sondage automatique en test
  });

  testWidgets('Notifications : boîte de réception et désabonnement par catégorie', (t) async {
    t.view.physicalSize = const Size(800, 2400);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final sent = <Map<String, dynamic>>[];
    final s = makeState(server: fakeServer(sent: sent));
    await t.pumpWidget(ChurchApp(state: s));
    await t.pumpAndSettle();
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    await t.tap(find.text('Profil').last);
    await t.pumpAndSettle();
    await t.tap(find.text('Notifications'));
    await t.pumpAndSettle();
    expect(find.text('Retraite samedi'), findsOneWidget);
    expect(find.textContaining('Départ à 8 h.'), findsOneWidget);
    final events = find.widgetWithText(SwitchListTile, 'Événements');
    expect(tester0(t, events).value, isFalse);          // préférence serveur : désactivé
    await t.tap(find.widgetWithText(SwitchListTile, 'Directs'));
    await t.pumpAndSettle();
    expect(sent.last, {'live': false});
  });

  testWidgets('Chat du direct : lecture, envoi, signalement, blocage', (t) async {
    t.view.physicalSize = const Size(800, 2400);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final sent = <Map<String, dynamic>>[];
    final s = makeState(server: fakeServer(config: cfgJson(modules: ['home', 'live']), sent: sent));
    await t.pumpWidget(ChurchApp(state: s));
    await t.pumpAndSettle();
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    await t.tap(find.text('Direct').last);
    await t.pumpAndSettle();
    await t.tap(find.text('Culte en direct'));
    await t.pumpAndSettle();
    await t.scrollUntilVisible(find.text('Bonjour de Léogâne'), 300, scrollable: find.byType(Scrollable).first);
    expect(find.text('Soyez respectueux.'), findsOneWidget);
    await t.enterText(find.byType(TextField), 'Gloire à Dieu');
    await t.tap(find.byTooltip('Envoyer'));
    await t.pumpAndSettle();
    expect(sent.last, {'body': 'Gloire à Dieu'});
    // signalement
    await t.tap(find.byTooltip('Signaler').first);
    await t.pumpAndSettle();
    await t.tap(find.text('Signaler').last);
    await t.pumpAndSettle();
    await t.tap(find.text('Spam'));
    await t.pumpAndSettle();
    expect(sent.last, {'report': {'reason': 'spam'}});
    expect(find.text('Signalement envoyé.'), findsOneWidget);
    // blocage : les messages du membre disparaissent
    await t.pump(const Duration(seconds: 5));
    await t.tap(find.byTooltip('Signaler').first);
    await t.pumpAndSettle();
    await t.tap(find.text('Bloquer ce membre'));
    await t.pumpAndSettle();
    expect(find.text('Bonjour de Léogâne'), findsNothing);
    expect(sent.last, {'block': 'u-paul'});
  });

  testWidgets('Chat : pas de chat pour un enseignement ou un direct à venir', (t) async {
    t.view.physicalSize = const Size(800, 2400);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final s = makeState(server: fakeServer(config: cfgJson(modules: ['home', 'live', 'teachings'])));
    await t.pumpWidget(ChurchApp(state: s));
    await t.pumpAndSettle();
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    await t.tap(find.text('Direct').last);
    await t.pumpAndSettle();
    await t.tap(find.text('La grâce'));
    await t.pumpAndSettle();
    expect(find.text('Chat du direct'), findsNothing);
  });
}

SwitchListTile tester0(WidgetTester t, Finder f) => t.widget<SwitchListTile>(f);
