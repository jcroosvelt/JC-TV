import 'dart:convert';
import 'dart:isolate';
import 'package:flutter/services.dart' show rootBundle;

/// Nombre de livres de l'Ancien Testament dans le canon catholique (46) ; les 27 suivants forment le Nouveau.
const int oldTestamentBooks = 46;

class BibleBook {
  final String id;
  final String name;
  final List<List<String>> chapters; // chapters[c][v] ; '' = verset absent de cette édition
  const BibleBook({required this.id, required this.name, required this.chapters});
}

class BibleHit {
  final int book; // index dans Bible.books
  final int chapter; // 1-based
  final int verse; // 1-based
  final String text;
  const BibleHit(this.book, this.chapter, this.verse, this.text);
}

/// Bible embarquée. La licence et la source sont obligatoires et affichées dans l'application.
class Bible {
  final String id, name, language, license, source;
  final List<BibleBook> books;
  const Bible({required this.id, required this.name, required this.language, required this.license, required this.source, required this.books});

  factory Bible.fromJson(Map<String, dynamic> j) {
    String req(String k) {
      final v = j[k];
      if (v is! String || v.trim().isEmpty) throw FormatException('Bible invalide : $k manquant');
      return v;
    }

    final rawBooks = j['books'];
    if (rawBooks is! List || rawBooks.isEmpty) throw const FormatException('Bible invalide : books manquant');
    return Bible(
      id: req('id'),
      name: req('name'),
      language: req('language'),
      license: req('license'),
      source: req('source'),
      books: [
        for (final b in rawBooks)
          BibleBook(
            id: (b as Map)['id'] as String,
            name: b['name'] as String,
            chapters: [for (final c in b['chapters'] as List) (c as List).cast<String>()],
          ),
      ],
    );
  }

  static Bible parse(String json) => Bible.fromJson(jsonDecode(json) as Map<String, dynamic>);

  /// Minuscules sans accents : « Écriture » et « ecriture » se trouvent mutuellement.
  static const _fold = <String, String>{
    'à': 'a', 'â': 'a', 'ä': 'a', 'á': 'a', 'ã': 'a', 'å': 'a', 'ç': 'c', 'é': 'e', 'è': 'e', 'ê': 'e', 'ë': 'e',
    'í': 'i', 'ì': 'i', 'î': 'i', 'ï': 'i', 'ñ': 'n', 'ó': 'o', 'ò': 'o', 'ô': 'o', 'ö': 'o', 'õ': 'o',
    'ú': 'u', 'ù': 'u', 'û': 'u', 'ü': 'u', 'ý': 'y', 'ÿ': 'y', 'œ': 'oe', 'æ': 'ae',
  };

  static String fold(String s) {
    final b = StringBuffer();
    for (final r in s.toLowerCase().runes) {
      final c = String.fromCharCode(r);
      b.write(_fold[c] ?? c);
    }
    return b.toString();
  }

  /// Recherche tous les mots (ET) dans les versets ; au plus [limit] résultats.
  List<BibleHit> search(String query, {int limit = 100}) {
    final words = fold(query).split(RegExp(r'\s+')).where((w) => w.length >= 2).toList();
    if (words.isEmpty) return const [];
    final out = <BibleHit>[];
    for (var b = 0; b < books.length; b++) {
      for (var c = 0; c < books[b].chapters.length; c++) {
        final ch = books[b].chapters[c];
        for (var v = 0; v < ch.length; v++) {
          if (ch[v].isEmpty) continue;
          final f = fold(ch[v]);
          if (words.every(f.contains)) {
            out.add(BibleHit(b, c + 1, v + 1, ch[v]));
            if (out.length >= limit) return out;
          }
        }
      }
    }
    return out;
  }
}

typedef BibleLoader = Future<Bible?> Function();

/// Charge la Bible embarquée dans un isolat (le décodage ne gèle pas l'interface). null si le fichier n'est pas fourni.
Future<Bible?> loadBundledBible() async {
  final String raw;
  try {
    raw = await rootBundle.loadString('assets/bible/bible.json');
  } catch (_) {
    return null;
  }
  return Isolate.run(() => Bible.parse(raw));
}
