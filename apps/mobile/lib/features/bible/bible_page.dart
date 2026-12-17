import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../../core/app_state.dart';
import '../../core/strings.dart';
import 'bible.dart';

/// Écran d'entrée : liste des livres, recherche, et licence du texte.
class BiblePage extends StatefulWidget {
  const BiblePage({super.key});
  @override
  State<BiblePage> createState() => _BiblePageState();
}

class _BiblePageState extends State<BiblePage> {
  late final Future<List<Bible>> _bibles = context.read<AppState>().bibleLoader();
  final _q = TextEditingController();
  String _query = '';

  @override
  void dispose() { _q.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.watch<AppState>().lang);
    return Scaffold(
      appBar: AppBar(title: Text(t('bible'))),
      body: FutureBuilder<List<Bible>>(
        future: _bibles,
        builder: (context, snap) {
          if (snap.connectionState != ConnectionState.done) return Center(child: Semantics(label: t('loading'), child: const CircularProgressIndicator()));
          final all = snap.data ?? const <Bible>[];
          if (all.isEmpty) return Center(child: Padding(padding: const EdgeInsets.all(24), child: Text(t('bibleUnavailable'))));
          final state = context.read<AppState>();
          final bible = all.firstWhere((b) => b.id == state.selectedBibleId, orElse: () => all.first);
          final hits = _query.trim().length >= 2 ? bible.search(_query) : null;
          return Column(children: [
            if (all.length > 1)
              Padding(
                padding: const EdgeInsets.fromLTRB(12, 12, 12, 0),
                child: DropdownButtonFormField<String>(
                  initialValue: bible.id,
                  isExpanded: true,
                  decoration: InputDecoration(labelText: t('translationLabel'), border: const OutlineInputBorder()),
                  items: [for (final b in all) DropdownMenuItem(value: b.id, child: Text(b.name, overflow: TextOverflow.ellipsis))],
                  onChanged: (v) => setState(() { state.selectedBibleId = v; }),
                ),
              ),
            Padding(
              padding: const EdgeInsets.all(12),
              child: TextField(
                controller: _q,
                decoration: InputDecoration(prefixIcon: const Icon(Icons.search), labelText: t('searchBible'), border: const OutlineInputBorder()),
                onChanged: (v) => setState(() => _query = v),
              ),
            ),
            Expanded(
              child: hits != null
                  ? _Results(bible: bible, hits: hits)
                  : ListView(children: [
                      _Section(title: t('oldTestament'), bible: bible, from: 0, to: bible.newTestamentStart),
                      _Section(title: t('newTestament'), bible: bible, from: bible.newTestamentStart, to: bible.books.length),
                    ]),
            ),
            Padding(
              padding: const EdgeInsets.all(8),
              child: Text('${bible.name} — ${t('licenseLabel')} : ${bible.license}', textAlign: TextAlign.center, style: Theme.of(context).textTheme.bodySmall),
            ),
          ]);
        },
      ),
    );
  }
}

class _Section extends StatelessWidget {
  final String title; final Bible bible; final int from, to;
  const _Section({required this.title, required this.bible, required this.from, required this.to});
  @override
  Widget build(BuildContext context) {
    final end = to.clamp(0, bible.books.length);
    if (from >= end) return const SizedBox.shrink();
    return ExpansionTile(
      title: Text(title, style: Theme.of(context).textTheme.titleMedium),
      children: [
        for (var i = from; i < end; i++)
          ListTile(
            title: Text(bible.books[i].name),
            onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ChapterPage(bible: bible, book: i))),
          ),
      ],
    );
  }
}

class _Results extends StatelessWidget {
  final Bible bible; final List<BibleHit> hits;
  const _Results({required this.bible, required this.hits});
  @override
  Widget build(BuildContext context) {
    final t = Strings(context.watch<AppState>().lang);
    if (hits.isEmpty) return Center(child: Text(t('noResults')));
    return ListView.builder(
      itemCount: hits.length,
      itemBuilder: (_, i) {
        final h = hits[i];
        return ListTile(
          title: Text('${bible.books[h.book].name} ${h.chapter}, ${h.verse}'),
          subtitle: Text(h.text, maxLines: 3, overflow: TextOverflow.ellipsis),
          onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ReaderPage(bible: bible, book: h.book, chapter: h.chapter))),
        );
      },
    );
  }
}

class ChapterPage extends StatelessWidget {
  final Bible bible; final int book;
  const ChapterPage({super.key, required this.bible, required this.book});
  @override
  Widget build(BuildContext context) {
    final b = bible.books[book];
    return Scaffold(
      appBar: AppBar(title: Text(b.name)),
      body: GridView.count(
        crossAxisCount: 5, padding: const EdgeInsets.all(12), mainAxisSpacing: 8, crossAxisSpacing: 8,
        children: [
          for (var c = 1; c <= b.chapters.length; c++)
            OutlinedButton(
              onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ReaderPage(bible: bible, book: book, chapter: c))),
              child: Text('$c'),
            ),
        ],
      ),
    );
  }
}

/// Lecture d'un chapitre avec passage au chapitre précédent/suivant.
class ReaderPage extends StatefulWidget {
  final Bible bible; final int book, chapter;
  const ReaderPage({super.key, required this.bible, required this.book, required this.chapter});
  @override
  State<ReaderPage> createState() => _ReaderPageState();
}

class _ReaderPageState extends State<ReaderPage> {
  late int _chapter = widget.chapter;
  @override
  Widget build(BuildContext context) {
    final t = Strings(context.watch<AppState>().lang);
    final b = widget.bible.books[widget.book];
    final verses = b.chapters[_chapter - 1];
    return Scaffold(
      appBar: AppBar(title: Text('${b.name} $_chapter')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        for (var v = 0; v < verses.length; v++)
          if (verses[v].isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: SelectableText.rich(TextSpan(children: [
                TextSpan(text: '${v + 1} ', style: TextStyle(fontWeight: FontWeight.bold, color: Theme.of(context).colorScheme.primary)),
                TextSpan(text: verses[v]),
              ])),
            ),
        const SizedBox(height: 16),
        Text('${widget.bible.name} — ${t('licenseLabel')} : ${widget.bible.license}', style: Theme.of(context).textTheme.bodySmall),
        Text('${t('sourceLabel')} : ${widget.bible.source}', style: Theme.of(context).textTheme.bodySmall),
      ]),
      bottomNavigationBar: BottomAppBar(
        child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
          IconButton(tooltip: t('previousChapter'), icon: const Icon(Icons.chevron_left), onPressed: _chapter > 1 ? () => setState(() => _chapter--) : null),
          Text('$_chapter / ${b.chapters.length}'),
          IconButton(tooltip: t('nextChapter'), icon: const Icon(Icons.chevron_right), onPressed: _chapter < b.chapters.length ? () => setState(() => _chapter++) : null),
        ]),
      ),
    );
  }
}
