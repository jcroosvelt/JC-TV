import 'package:material_ui/material_ui.dart' show Icons, OutlinedButton, TextField;
import 'package:flutter/widgets.dart' show Size, ListView;
import 'dart:typed_data';
import 'package:flutter_test/flutter_test.dart';
import 'package:jc_church_app/ui/user_avatar.dart';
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
  testWidgets('profil : photo de profil choisie dans la galerie, envoyée au serveur, puis supprimable', (t) async {
    final sent = <Map<String, dynamic>>[];
    // petit PNG 1×1 valide
    final png = Uint8List.fromList(const [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 248, 255, 255, 63, 0, 5, 254, 2, 254, 167, 53, 129, 132, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]);
    final old = avatarPicker;
    avatarPicker = () async => png;
    addTearDown(() => avatarPicker = old);
    await open(t, ['home'], sent: sent);
    await t.tap(find.text('Profil').last);
    await t.pumpAndSettle();
    await t.tap(find.byIcon(Icons.photo_camera_outlined));
    await t.pumpAndSettle();
    expect(find.text('Supprimer la photo'), findsNothing);
    await t.tap(find.text('Choisir une photo'));
    await t.pumpAndSettle();
    expect((sent.last['image'] as String).startsWith('data:image/jpeg;base64,'), isTrue);
    expect(find.text('Photo de profil enregistrée.'), findsOneWidget);
    await t.tap(find.byIcon(Icons.photo_camera_outlined));
    await t.pumpAndSettle();
    await t.tap(find.text('Supprimer la photo'));
    await t.pumpAndSettle();
    expect(sent.last, {'image': null});
  });

  testWidgets('demande de prière : partagée par défaut, mur avec pseudo, texte vide refusé', (t) async {
    final sent = <Map<String, dynamic>>[];
    await open(t, ['home', 'prayer', 'requests'], sent: sent);
    await t.tap(find.text('Demande de prière').first);
    await t.pumpAndSettle();
    expect(find.text('Pour la paix'), findsOneWidget);                     // mur
    expect(find.text('Marie-Jeanne'), findsOneWidget);                     // pseudo de l'auteur
    expect(find.textContaining('visibles par tous les membres'), findsOneWidget);
    await t.tap(find.text('Envoyer').last);
    await t.pumpAndSettle();
    expect(sent, isEmpty);
    expect(find.text('Champ obligatoire'), findsOneWidget);
    await t.enterText(find.byType(TextField).first, 'Priez pour moi');
    await t.tap(find.text('Envoyer').last);
    await t.pumpAndSettle();
    expect(sent.single, {'body': 'Priez pour moi', 'category': 'general', 'sharePublic': true});
  });

  testWidgets('mur de prière : « Je vais prier pour vous » et commentaires', (t) async {
    final sent = <Map<String, dynamic>>[];
    await open(t, ['home', 'prayer', 'requests'], sent: sent);
    await t.tap(find.text('Demande de prière').first);
    await t.pumpAndSettle();
    await t.dragUntilVisible(find.textContaining('Je vais prier pour vous'), find.byType(ListView).first, const Offset(0, -200));
    await t.tap(find.textContaining('Je vais prier pour vous'));
    await t.pumpAndSettle();
    expect(sent.last, {'on': true});
    expect(find.textContaining('Je vais prier pour vous · 3'), findsOneWidget);
    await t.tap(find.textContaining('Commentaires (1)'));
    await t.pumpAndSettle();
    expect(find.text('Courage !'), findsOneWidget);
    await t.enterText(find.byType(TextField).last, 'Je prie pour vous');
    await t.tap(find.byTooltip('Envoyer'));
    await t.pumpAndSettle();
    expect(sent.last, {'body': 'Je prie pour vous'});
    expect(find.text('Je prie pour vous'), findsOneWidget);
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
    await t.tap(find.text('Pastorale'));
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

  testWidgets('intention de messe : bouton distinct des dons, type et occasion choisis, pour qui obligatoire', (t) async {
    final sent = <Map<String, dynamic>>[];
    await open(t, ['home', 'donations'], sent: sent);
    await t.tap(find.text('Intention de messe'));
    await t.pumpAndSettle();
    expect(find.text('Action de grâce'), findsOneWidget);
    expect(find.text('Anniversaire de mariage'), findsOneWidget);
    expect(find.textContaining('Messe de 7 h'), findsOneWidget);            // historique du fidèle
    await t.tap(find.text('Envoyer').last);
    await t.pumpAndSettle();
    expect(sent, isEmpty);                                                  // type manquant
    await t.tap(find.text('Action de grâce'));
    await t.tap(find.text('Anniversaire de mariage'));
    await t.pumpAndSettle();
    await t.tap(find.text('Envoyer').last);
    await t.pumpAndSettle();
    expect(sent, isEmpty);                                                  // « pour qui » manquant
    await t.enterText(find.byType(TextField).at(0), 'Marie et Jean');
    await t.tap(find.text('Envoyer').last);
    await t.pumpAndSettle();
    expect(sent.single['typeId'], 't1');
    expect(sent.single['circumstanceId'], 'c1');
    expect(sent.single['forWhom'], 'Marie et Jean');
  });

  testWidgets('profil : mot de passe trop court refusé par le serveur, message affiché ; suppression de compte confirmée', (t) async {
    await open(t, ['home']);
    await t.tap(find.text('Profil').last);
    await t.pumpAndSettle();
    await t.enterText(find.widgetWithText(TextField, 'Mot de passe actuel'), 'ancien-mot-de-passe');
    await t.enterText(find.widgetWithText(TextField, 'Nouveau mot de passe (8 caractères minimum)'), 'court');
    await t.tap(find.widgetWithText(OutlinedButton, 'Changer le mot de passe'));
    await t.pumpAndSettle();
    expect(find.textContaining('8 caractères minimum.'), findsWidgets);
    await t.ensureVisible(find.text('Demander la suppression de mon compte'));
    await t.tap(find.text('Demander la suppression de mon compte'));
    await t.pumpAndSettle();
    await t.tap(find.text('Confirmer'));
    await t.pumpAndSettle();
    expect(find.text('Demande de suppression en cours de traitement.'), findsOneWidget);
  });
}
