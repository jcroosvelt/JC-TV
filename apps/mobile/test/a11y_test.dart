import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:jc_church_app/main.dart';
import 'helpers.dart';

/// Accessibilité : cibles tactiles (48 dp), libellés pour les lecteurs d'écran, contraste du texte.
void main() {
  Future<void> open(WidgetTester t, {bool signedIn = true, List<String> modules = const ['home', 'live', 'radio', 'prayer', 'events', 'groups', 'bible', 'reading']}) async {
    t.view.physicalSize = const Size(800, 2000);
    t.view.devicePixelRatio = 2;
    addTearDown(t.view.reset);
    final s = makeState(server: fakeServer(config: cfgJson(modules: modules)));
    await t.pumpWidget(ChurchApp(state: s));
    await t.pumpAndSettle();
    if (signedIn) {
      await s.signIn('a@b.c', 'bon-mot-de-passe');
      await t.pumpAndSettle();
    }
  }

  testWidgets('connexion : cibles tactiles, libellés et contraste', (t) async {
    final h = t.ensureSemantics();
    await open(t, signedIn: false);
    await expectLater(t, meetsGuideline(androidTapTargetGuideline));
    await expectLater(t, meetsGuideline(labeledTapTargetGuideline));
    await expectLater(t, meetsGuideline(textContrastGuideline));
    h.dispose();
  });

  testWidgets('accueil : cibles tactiles et libellés', (t) async {
    final h = t.ensureSemantics();
    await open(t);
    await expectLater(t, meetsGuideline(androidTapTargetGuideline));
    await expectLater(t, meetsGuideline(labeledTapTargetGuideline));
    h.dispose();
  });

  for (final tab in ['Direct', 'Activités', 'Profil']) {
    testWidgets('onglet $tab : cibles tactiles et libellés', (t) async {
      final h = t.ensureSemantics();
      await open(t);
      await t.tap(find.text(tab).last);
      await t.pumpAndSettle();
      await expectLater(t, meetsGuideline(androidTapTargetGuideline));
      await expectLater(t, meetsGuideline(labeledTapTargetGuideline));
      h.dispose();
    });
  }

  testWidgets('texte agrandi à 200 % : l\'accueil ne déborde pas', (t) async {
    t.view.physicalSize = const Size(800, 2000);
    t.view.devicePixelRatio = 2;
    t.platformDispatcher.textScaleFactorTestValue = 2.0;
    addTearDown(() { t.view.reset(); t.platformDispatcher.clearTextScaleFactorTestValue(); });
    final s = makeState(server: fakeServer(config: cfgJson(modules: ['home', 'live', 'radio', 'prayer', 'events', 'bible'])));
    await t.pumpWidget(ChurchApp(state: s));
    await t.pumpAndSettle();
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    expect(t.takeException(), isNull);
  });
}
