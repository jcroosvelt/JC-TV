import 'package:flutter/widgets.dart' show Size;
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
  dailyTests();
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
    t.view.physicalSize = const Size(800, 2400);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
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
    t.view.physicalSize = const Size(800, 3000);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    await t.tap(find.text('Profil'));
    await t.pumpAndSettle();
    expect(find.textContaining('marie@test.fr'), findsOneWidget);
    await t.tap(find.text('Se déconnecter'));
    await t.pumpAndSettle();
    expect(find.text('Se connecter'), findsOneWidget);
  });
}

Map<String, dynamic> readingCfg() => cfgJson(modules: ['home', 'reading', 'prayer']);

void dailyTests() {
  testWidgets('accueil : lecture du jour avec traduction, source, méditation et auteur du commentaire', (t) async {
    final s = await boot(t, cfg: readingCfg());
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    expect(find.text('Lecture du jour'), findsOneWidget);
    expect(find.text('Jean 3, 16-18'), findsOneWidget);
    expect(find.textContaining('Crampon 1923'), findsOneWidget);
    expect(find.textContaining('Domaine public'), findsOneWidget);
    expect(find.text('Méditation'), findsOneWidget);
    expect(find.textContaining('par Père Jean'), findsOneWidget);
  });

  testWidgets('navigation vers un jour sans lecture : message explicite', (t) async {
    final s = await boot(t, cfg: readingCfg());
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Jour suivant'));
    await t.pumpAndSettle();
    expect(find.text('Pas de lecture pour ce jour.'), findsOneWidget);
    expect(find.text('2026-12-21'), findsOneWidget);
    await t.tap(find.byTooltip('Jour précédent'));
    await t.pumpAndSettle();
    expect(find.text('Jean 3, 16-18'), findsOneWidget);
  });

  testWidgets('rubrique Prière : prière du jour affichée', (t) async {
    final s = await boot(t, cfg: readingCfg());
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    await t.tap(find.text('Prière').last);
    await t.pumpAndSettle();
    expect(find.text('Prière du matin'), findsOneWidget);
    expect(find.text('Seigneur, merci.'), findsOneWidget);
  });

  testWidgets('onglet Lectures : remplace la Bible dans la barre, lecture et prière du jour', (t) async {
    final s = await boot(t, cfg: cfgJson(modules: ['home', 'reading', 'prayer', 'bible']));
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    await t.tap(find.text('Lectures'));
    await t.pumpAndSettle();
    expect(find.text('Jean 3, 16-18'), findsOneWidget);
    expect(find.text('Prière du matin'), findsOneWidget);
    // La Bible reste accessible par l'accès rapide de l'accueil, plus par la barre.
    await t.tap(find.text('Accueil').last);
    await t.pumpAndSettle();
    expect(find.text('Bible'), findsOneWidget);
  });

  testWidgets('sans le module lecture, aucune carte de lecture sur l\'accueil', (t) async {
    final s = await boot(t, cfg: cfgJson(modules: ['home']));
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    expect(find.text('Lecture du jour'), findsNothing);
  });
}
