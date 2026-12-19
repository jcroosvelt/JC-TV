import 'package:material_ui/material_ui.dart' show DropdownButtonFormField, TextField;
import 'package:flutter_test/flutter_test.dart';
import 'package:jc_church_app/features/bible/bible.dart';
import 'package:jc_church_app/main.dart';
import 'helpers.dart';

// Texte FICTIF : aucun verset réel dans les tests.
// [atCount] = 46 (catholique) ou 39 (protestant) livres de l'Ancien Testament, puis un livre du Nouveau (MAT).
Map<String, dynamic> fixture({String license = 'Fictif (tests)', String canon = 'catholic', int atCount = 46, String id = 'test', String name = 'Bible de test'}) => {
      'id': id, 'name': name, 'language': 'fr', 'canon': canon, 'license': license, 'source': 'générée par les tests',
      'books': [
        for (var i = 1; i <= atCount; i++)
          {'id': 'B$i', 'name': 'Livre AT $i', 'chapters': [['Premier verset de l\'été', 'Un verset sur l\'Écriture']]},
        {'id': 'MAT', 'name': 'Livre NT', 'chapters': [['Verset nouveau un', '', 'Verset nouveau trois'], ['Deuxième chapitre']]},
      ],
    };

Bible bible() => Bible.fromJson(fixture());
Bible protestant() => Bible.fromJson(fixture(canon: 'protestant', atCount: 39, id: 'prot', name: 'Bible protestante de test'));

void main() {
  group('Bible (modèle)', () {
    test('lit les livres, chapitres et versets', () {
      final b = bible();
      expect(b.books.length, 47);
      expect(b.canon, 'catholic');
      expect(b.books.last.chapters[0], ['Verset nouveau un', '', 'Verset nouveau trois']);
      expect(b.license, 'Fictif (tests)');
    });
    test('refuse un fichier sans licence ou sans source', () {
      expect(() => Bible.fromJson(fixture(license: '  ')), throwsFormatException);
      final j = fixture()..remove('source');
      expect(() => Bible.fromJson(j), throwsFormatException);
      expect(() => Bible.fromJson({...fixture(), 'books': []}), throwsFormatException);
    });
    test('le canon décide de la frontière Ancien/Nouveau Testament (46 ou 39 livres)', () {
      expect(bible().newTestamentStart, 46);
      expect(protestant().newTestamentStart, 39);
      expect(protestant().canon, 'protestant');
    });
    test('refuse un canon manquant ou inconnu', () {
      expect(() => Bible.fromJson({...fixture(), 'canon': 'orthodoxe'}), throwsFormatException);
      expect(() => Bible.fromJson(fixture()..remove('canon')), throwsFormatException);
    });
    test('fold retire les accents et la casse', () => expect(Bible.fold('Écriture À Œuvre'), 'ecriture a oeuvre'));
    test('la recherche ignore accents et casse, exige tous les mots, saute les versets absents', () {
      final b = bible();
      expect(b.search('ecriture').length, 46);
      expect(b.search('ÉCRITURE verset').length, 46);
      expect(b.search('ETE').length, 46); // « été » trouvé sans accents
      expect(b.search('ecriture inexistant'), isEmpty);
      final nt = b.search('nouveau');
      expect(nt.map((h) => h.verse), [1, 3]); // le verset absent (2) est ignoré
      expect(nt.first.chapter, 1);
    });
    test('la recherche respecte la limite et ignore les requêtes trop courtes', () {
      final b = bible();
      expect(b.search('verset', limit: 5).length, 5);
      expect(b.search('a'), isEmpty);
      expect(b.search('   '), isEmpty);
    });
  });

  group('Bible (écrans)', () {
    Future<void> openBible(WidgetTester t, {BibleLoader? loader, List<String> modules = const ['home', 'bible']}) async {
      final s = makeState(server: fakeServer(config: cfgJson(modules: modules)), bibleLoader: loader ?? () async => [bible()]);
      await t.pumpWidget(ChurchApp(state: s));
      await t.pumpAndSettle();
      await s.signIn('a@b.c', 'bon-mot-de-passe');
      await t.pumpAndSettle();
    }

    testWidgets('module Bible désactivé : la tuile reste visible mais annonce « Bientôt disponible »', (t) async {
      await openBible(t, modules: ['home']);
      await t.tap(find.text('Bible'));
      await t.pumpAndSettle();
      expect(find.text('Cette rubrique arrive bientôt.'), findsOneWidget);
      expect(find.text('Ancien Testament'), findsNothing);
    });

    testWidgets('livres, chapitre, lecture et licence affichée', (t) async {
      await openBible(t);
      await t.tap(find.text('Bible').first);
      await t.pumpAndSettle();
      expect(find.text('Ancien Testament'), findsOneWidget);
      expect(find.text('Livre AT 1'), findsNothing); // sections repliées par défaut
      expect(find.textContaining('Licence : Fictif (tests)'), findsOneWidget);
      await t.tap(find.text('Nouveau Testament'));
      await t.pumpAndSettle();
      await t.tap(find.text('Livre NT'));
      await t.pumpAndSettle();
      await t.tap(find.text('1'));
      await t.pumpAndSettle();
      expect(find.textContaining('Verset nouveau un', findRichText: true), findsOneWidget);
      expect(find.textContaining('Source : générée par les tests'), findsOneWidget);
      await t.tap(find.byTooltip('Chapitre suivant'));
      await t.pumpAndSettle();
      expect(find.textContaining('Deuxième chapitre', findRichText: true), findsOneWidget);
    });

    testWidgets('recherche : résultats puis ouverture du chapitre', (t) async {
      await openBible(t);
      await t.tap(find.text('Bible').first);
      await t.pumpAndSettle();
      await t.enterText(find.byType(TextField), 'nouveau trois');
      await t.pumpAndSettle();
      expect(find.text('Livre NT 1, 3'), findsOneWidget);
      await t.enterText(find.byType(TextField), 'zzzzzz');
      await t.pumpAndSettle();
      expect(find.text('Aucun résultat.'), findsOneWidget);
    });

    testWidgets('deux Bibles : sélecteur de traduction, frontière des testaments propre à chaque canon', (t) async {
      await openBible(t, loader: () async => [bible(), protestant()]);
      await t.tap(find.text('Bible').first);
      await t.pumpAndSettle();
      expect(find.text('Bible de test'), findsWidgets); // traduction affichée par défaut
      expect(find.textContaining('Licence : Fictif (tests)'), findsOneWidget);
      await t.tap(find.byType(DropdownButtonFormField<String>));
      await t.pumpAndSettle();
      await t.tap(find.text('Bible protestante de test').last);
      await t.pumpAndSettle();
      expect(find.textContaining('Bible protestante de test — Licence'), findsOneWidget);
      await t.tap(find.text('Ancien Testament'));
      await t.pumpAndSettle();
      expect(find.text('Livre AT 39'), findsOneWidget);   // dernier livre de l'AT protestant
      expect(find.text('Livre AT 40'), findsNothing);
    });

    testWidgets('Bible non fournie : message clair, pas de plantage', (t) async {
      await openBible(t, loader: () async => const <Bible>[]);
      await t.tap(find.text('Bible').first);
      await t.pumpAndSettle();
      expect(find.textContaining('n\'est pas disponible'), findsOneWidget);
    });
  });
}
