import 'package:material_ui/material_ui.dart' show OutlinedButton, TextField;
import 'package:flutter/widgets.dart' show Size;
import 'package:flutter_test/flutter_test.dart';
import 'package:jc_church_app/main.dart';
import 'helpers.dart';

Future<void> open(WidgetTester t, List<String> modules, {List<Map<String, dynamic>>? sent}) async {
  t.view.physicalSize = const Size(800, 3000);
  t.view.devicePixelRatio = 1;
  addTearDown(t.view.reset);
  final s = makeState(server: fakeServer(config: cfgJson(modules: modules), sent: sent));
  await t.pumpWidget(ChurchApp(state: s));
  await t.pumpAndSettle();
  await s.signIn('a@b.c', 'bon-mot-de-passe');
  await t.pumpAndSettle();
}

void main() {
  testWidgets('intention de prière : envoi avec consentement explicite, mur anonyme affiché', (t) async {
    final sent = <Map<String, dynamic>>[];
    await open(t, ['home', 'prayer', 'requests'], sent: sent);
    await t.tap(find.text('Prière').last);
    await t.pumpAndSettle();
    await t.tap(find.text('Envoyer une intention de prière'));
    await t.pumpAndSettle();
    expect(find.text('Pour la paix'), findsOneWidget);                     // mur
    expect(find.textContaining('Privée par défaut'), findsOneWidget);
    await t.enterText(find.byType(TextField).first, 'Priez pour moi');
    await t.tap(find.textContaining('Je consens'));
    await t.tap(find.text('Envoyer').last);
    await t.pumpAndSettle();
    expect(sent.single, {'body': 'Priez pour moi', 'category': 'general', 'sharePublic': true});
  });

  testWidgets('intention : sans consentement cochée, sharePublic reste faux ; texte vide refusé', (t) async {
    final sent = <Map<String, dynamic>>[];
    await open(t, ['home', 'prayer', 'requests'], sent: sent);
    await t.tap(find.text('Prière').last);
    await t.pumpAndSettle();
    await t.tap(find.text('Envoyer une intention de prière'));
    await t.pumpAndSettle();
    await t.tap(find.text('Envoyer').last);
    await t.pumpAndSettle();
    expect(sent, isEmpty);
    expect(find.text('Champ obligatoire'), findsOneWidget);
    await t.enterText(find.byType(TextField).first, 'Merci');
    await t.tap(find.text('Envoyer').last);
    await t.pumpAndSettle();
    expect(sent.single['sharePublic'], false);
  });

  testWidgets('profil : mes demandes avec statut et réponse du pasteur ; annulation', (t) async {
    await open(t, ['home', 'requests', 'pastoral']);
    await t.tap(find.text('Profil').last);
    await t.pumpAndSettle();
    await t.tap(find.text('Mes demandes'));
    await t.pumpAndSettle();
    expect(find.textContaining('Baptême'), findsOneWidget);
    expect(find.textContaining('Réponse : Samedi 10 h'), findsOneWidget);
    expect(find.textContaining('En attente de validation'), findsOneWidget);
    await t.tap(find.text('Annuler la demande'));
    await t.pumpAndSettle();
  });

  testWidgets('assistance pastorale : avertissement d\'urgence, contact obligatoire si téléphone', (t) async {
    final sent = <Map<String, dynamic>>[];
    await open(t, ['home', 'pastoral'], sent: sent);
    await t.tap(find.text('Profil').last);
    await t.pumpAndSettle();
    await t.tap(find.text('Assistance pastorale'));
    await t.pumpAndSettle();
    expect(find.textContaining('pas un service d\'urgence'), findsOneWidget);
    await t.enterText(find.byType(TextField).at(0), 'Baptême');
    await t.tap(find.text('L\'application'));
    await t.pumpAndSettle();
    await t.tap(find.text('Téléphone').last);
    await t.pumpAndSettle();
    await t.tap(find.text('Envoyer').last);
    await t.pumpAndSettle();
    expect(sent, isEmpty);                       // numéro manquant
    await t.enterText(find.byType(TextField).at(2), '+509 0000 0000');
    await t.tap(find.text('Envoyer').last);
    await t.pumpAndSettle();
    expect(sent.single['contactPreference'], 'phone');
    expect(sent.single['kind'], 'appointment');
  });

  testWidgets('profil : mot de passe trop court refusé par le serveur, message affiché ; suppression de compte confirmée', (t) async {
    await open(t, ['home']);
    await t.tap(find.text('Profil').last);
    await t.pumpAndSettle();
    await t.enterText(find.widgetWithText(TextField, 'Mot de passe actuel'), 'ancien-mot-de-passe');
    await t.enterText(find.widgetWithText(TextField, 'Nouveau mot de passe (10 caractères minimum)'), 'court');
    await t.tap(find.widgetWithText(OutlinedButton, 'Changer le mot de passe'));
    await t.pumpAndSettle();
    expect(find.textContaining('10 caractères minimum.'), findsWidgets);
    await t.ensureVisible(find.text('Demander la suppression de mon compte'));
    await t.tap(find.text('Demander la suppression de mon compte'));
    await t.pumpAndSettle();
    await t.tap(find.text('Confirmer'));
    await t.pumpAndSettle();
    expect(find.text('Demande de suppression en cours de traitement.'), findsOneWidget);
  });
}
