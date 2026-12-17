import 'package:material_ui/material_ui.dart' show TextFormField;
import 'package:flutter_test/flutter_test.dart';
import 'package:jc_church_app/core/app_state.dart';
import 'package:jc_church_app/main.dart';
import 'helpers.dart';

Future<AppState> boot(WidgetTester tester, {Map<String, dynamic>? cfg}) async {
  final s = makeState(server: fakeServer(config: cfg));
  await tester.pumpWidget(ChurchApp(state: s));
  await tester.pumpAndSettle();
  return s;
}

void main() {
  testWidgets('affiche la connexion avec le nom de l\'église', (t) async {
    await boot(t);
    expect(find.text('Église Test'), findsOneWidget);
    expect(find.text('Se connecter'), findsOneWidget);
  });

  testWidgets('champs obligatoires validés', (t) async {
    await boot(t);
    await t.tap(find.text('Se connecter'));
    await t.pump();
    expect(find.text('Champ obligatoire'), findsNWidgets(2));
  });

  testWidgets('mauvais mot de passe : message d\'erreur, reste sur la connexion', (t) async {
    await boot(t);
    await t.enterText(find.byType(TextFormField).at(0), 'marie@test.fr');
    await t.enterText(find.byType(TextFormField).at(1), 'faux');
    await t.tap(find.text('Se connecter'));
    await t.pumpAndSettle();
    expect(find.text('Identifiants invalides.'), findsOneWidget);
  });

  testWidgets('connexion réussie : accueil avec annonces et barre de navigation filtrée', (t) async {
    await boot(t);
    await t.enterText(find.byType(TextFormField).at(0), 'marie@test.fr');
    await t.enterText(find.byType(TextFormField).at(1), 'bon-mot-de-passe');
    await t.tap(find.text('Se connecter'));
    await t.pumpAndSettle();
    expect(find.text('Culte dimanche'), findsOneWidget);
    expect(find.text('Urgent'), findsOneWidget);
    // modules : home, live, prayer, events => Accueil, Direct, Prière, Activités, Profil
    for (final l in ['Accueil', 'Direct', 'Prière', 'Activités', 'Profil']) {
      expect(find.text(l), findsWidgets, reason: l);
    }
  });

  testWidgets('un module désactivé n\'apparaît pas dans la navigation', (t) async {
    final s = await boot(t, cfg: cfgJson(modules: ['home']));
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    expect(find.text('Direct'), findsNothing);
    expect(find.text('Prière'), findsNothing);
  });

  testWidgets('rubrique non encore construite : message « bientôt »', (t) async {
    final s = await boot(t);
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    await t.tap(find.text('Direct'));
    await t.pumpAndSettle();
    expect(find.text('Cette rubrique arrive bientôt.'), findsOneWidget);
  });

  testWidgets('changement de langue en créole', (t) async {
    final s = await boot(t);
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Langue'));
    await t.pumpAndSettle();
    await t.tap(find.text('HT'));
    await t.pumpAndSettle();
    expect(find.text('Akèy'), findsWidgets);
  });

  testWidgets('profil : déconnexion ramène à la connexion', (t) async {
    final s = await boot(t);
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    await t.tap(find.text('Profil'));
    await t.pumpAndSettle();
    expect(find.textContaining('Marie'), findsOneWidget);
    await t.tap(find.text('Se déconnecter'));
    await t.pumpAndSettle();
    expect(find.text('Se connecter'), findsOneWidget);
  });
}
