import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jc_church_app/main.dart';
import 'helpers.dart';

Future<void> fill(WidgetTester t, String name, String email, String pw, String pw2) async {
  final fields = find.byType(TextFormField);
  await t.enterText(fields.at(0), name);
  await t.enterText(fields.at(1), email);
  await t.enterText(fields.at(2), pw);
  await t.enterText(fields.at(3), pw2);
}

void main() {
  void big(WidgetTester t) {
    t.view.physicalSize = const Size(800, 2400);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
  }

  testWidgets('Inscription : validations locales puis création et accueil', (t) async {
    big(t);
    final sent = <Map<String, dynamic>>[];
    final s = makeState(server: fakeServer(sent: sent));
    await t.pumpWidget(ChurchApp(state: s));
    await t.pumpAndSettle();
    await t.tap(find.text('Créer un compte'));
    await t.pumpAndSettle();
    expect(find.text('Politique de confidentialité'), findsOneWidget);   // liens légaux avant d'accepter
    expect(find.text('Conditions d\'utilisation'), findsOneWidget);
    await t.tap(find.widgetWithText(FilledButton, 'Créer un compte'));
    await t.pumpAndSettle();
    expect(find.text('Champ obligatoire'), findsWidgets);
    expect(find.text('Vous devez accepter pour continuer.'), findsOneWidget);
    await fill(t, 'Marie', 'marie@test.fr', 'court', 'court');
    await t.tap(find.byType(CheckboxListTile));
    await t.tap(find.widgetWithText(FilledButton, 'Créer un compte'));
    await t.pumpAndSettle();
    expect(find.text('8 caractères minimum.'), findsOneWidget);
    expect(sent, isEmpty);
    await fill(t, 'Marie', 'marie@test.fr', 'mot-de-passe-long', 'autre-chose-ici');
    await t.tap(find.widgetWithText(FilledButton, 'Créer un compte'));
    await t.pumpAndSettle();
    expect(find.text('Les mots de passe ne sont pas identiques.'), findsOneWidget);
    await fill(t, 'Marie', 'marie@test.fr', 'mot-de-passe-long', 'mot-de-passe-long');
    await t.tap(find.widgetWithText(FilledButton, 'Créer un compte'));
    await t.pumpAndSettle();
    expect(sent.single, {'email': 'marie@test.fr', 'displayName': 'Marie', 'password': 'mot-de-passe-long', 'acceptTerms': true, 'client': 'mobile'});
    expect(find.text('Accueil'), findsWidgets);        // session ouverte : l'app est affichée
  });

  testWidgets('Inscription : refus du serveur affiché ; bouton masqué si les inscriptions sont fermées', (t) async {
    big(t);
    final s = makeState(server: fakeServer());
    await t.pumpWidget(ChurchApp(state: s));
    await t.pumpAndSettle();
    await t.tap(find.text('Créer un compte'));
    await t.pumpAndSettle();
    await fill(t, 'Marie', 'deja@test.fr', 'mot-de-passe-long', 'mot-de-passe-long');
    await t.tap(find.byType(CheckboxListTile));
    await t.tap(find.widgetWithText(FilledButton, 'Créer un compte'));
    await t.pumpAndSettle();
    expect(find.text('Impossible de créer ce compte avec ces informations.'), findsOneWidget);
  });

  testWidgets('Inscription fermée : le bouton n\'apparaît pas', (t) async {
    big(t);
    final closed = makeState(server: fakeServer(config: {...cfgJson(), 'registrationOpen': false}));
    await t.pumpWidget(ChurchApp(state: closed));
    await t.pumpAndSettle();
    expect(find.text('Créer un compte'), findsNothing);
  });
}
