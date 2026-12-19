import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../../core/app_state.dart';
import '../../core/strings.dart';
import '../../ui/offline_notice.dart';
import 'day_nav.dart';

Color _liturgicalColor(String? c) => switch ((c ?? '').toLowerCase()) {
      'vert' => const Color(0xFF2E7D32),
      'violet' => const Color(0xFF6A1B9A),
      'rouge' => const Color(0xFFC62828),
      'rose' => const Color(0xFFEC7FA9),
      'noir' => const Color(0xFF212121),
      'blanc' => const Color(0xFFD9A441),   // le blanc liturgique est rendu en or pour rester visible sur fond clair
      _ => const Color(0xFF9E9E9E),
    };

String _cap(String s) => s.isEmpty ? s : s[0].toUpperCase() + s.substring(1);

/// Contexte liturgique du jour : « Lundi, 2e semaine du Temps ordinaire, Année B, vert » avec la pastille de couleur.
class LiturgicalContext extends StatelessWidget {
  final Map<String, dynamic> context_;
  const LiturgicalContext(this.context_, {super.key});
  @override
  Widget build(BuildContext context) {
    final th = Theme.of(context).textTheme;
    final title = (context_['title'] as String?) ?? '';
    return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Padding(
        padding: const EdgeInsets.only(top: 4, right: 10),
        child: Container(width: 14, height: 14, decoration: BoxDecoration(color: _liturgicalColor(context_['color'] as String?), shape: BoxShape.circle)),
      ),
      Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (title.isNotEmpty) Text(title, style: th.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
          Text(_cap((context_['line'] as String?) ?? ''), style: th.bodyMedium),
        ]),
      ),
    ]);
  }
}

/// Lecture du jour. En mode `compact` (accueil) : contexte et références seulement, avec un lien vers l'onglet Lectures.
/// Sinon : lectures complètes (1re lecture, psaume, [2e lecture], évangile), méditation et commentaire attribué à son auteur.
class ReadingSection extends StatelessWidget {
  final bool compact;
  final VoidCallback? onOpen;
  const ReadingSection({super.key, this.compact = false, this.onOpen});
  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final t = Strings(s.lang);
    final r = (s.daily?['reading'] as Map?)?.cast<String, dynamic>();
    final sections = ((r?['sections'] as List?) ?? const []).cast<Map<String, dynamic>>();
    final ctx = (r?['context'] as Map?)?.cast<String, dynamic>();
    final th = Theme.of(context).textTheme;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(t('readingOfDay'), style: th.headlineSmall),
          const DayNav(),
          if (s.dailyOffline) const OfflineNotice(section: 'daily'),
          if (r == null && s.dailyOffline) const SizedBox.shrink() else if (r == null) Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Text(t('noReading'))) else ...[
            if (ctx != null) ...[LiturgicalContext(ctx), const SizedBox(height: 12)],
            if (sections.isNotEmpty && compact) ...[
              for (final x in sections)
                Padding(
                  padding: const EdgeInsets.only(bottom: 4),
                  child: Text('${x['label']}${(x['reference'] as String).isEmpty ? '' : ' — ${x['reference']}'}', style: th.bodyMedium),
                ),
              if (onOpen != null) Align(alignment: Alignment.centerRight, child: TextButton(onPressed: onOpen, child: Text(t('readAll')))),
            ] else if (sections.isNotEmpty) ...[
              for (final x in sections) _SectionView(x),
            ] else if (compact) ...[
              Text(r['reference'] as String, style: th.titleMedium),
              if (onOpen != null) Align(alignment: Alignment.centerRight, child: TextButton(onPressed: onOpen, child: Text(t('readAll')))),
            ] else ...[
              Text(r['reference'] as String, style: th.titleMedium),
              const SizedBox(height: 8),
              Text(r['body'] as String),
            ],
            if (!compact) ...[
              const SizedBox(height: 8),
              Text('${t('translationLabel')} : ${r['translation']} — ${t('sourceLabel')} : ${r['source']}', style: th.bodySmall),
              if ((r['meditation'] as String).isNotEmpty) ...[
                const SizedBox(height: 16), Text(t('meditation'), style: th.titleSmall), Text(r['meditation'] as String),
              ],
              if ((r['commentary'] as String).isNotEmpty) ...[
                const SizedBox(height: 16),
                Text('${t('commentary')} — ${t('by')} ${r['commentaryAuthor']}', style: th.titleSmall),
                Text(r['commentary'] as String),
              ],
            ],
          ],
        ]),
      ),
    );
  }
}

class _SectionView extends StatelessWidget {
  final Map<String, dynamic> x;
  const _SectionView(this.x);
  @override
  Widget build(BuildContext context) {
    final th = Theme.of(context).textTheme;
    String v(String k) => (x[k] as String?) ?? '';
    final ref = v('reference');
    return Padding(
      padding: const EdgeInsets.only(bottom: 18),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(v('label'), style: th.titleMedium?.copyWith(fontWeight: FontWeight.w800, color: Theme.of(context).colorScheme.primary)),
        if (ref.isNotEmpty) Text(ref, style: th.labelLarge),
        if (v('title').isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(v('title'), style: th.bodyMedium?.copyWith(fontStyle: FontStyle.italic))),
        if (v('intro').isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(v('intro'), style: th.bodySmall)),
        if (v('refrain').isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text('Refrain : ${v('refrain')}', style: th.bodyMedium?.copyWith(fontWeight: FontWeight.w700))),
        if (v('acclamation').isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text('Acclamation : ${v('acclamation')}', style: th.bodyMedium?.copyWith(fontWeight: FontWeight.w700))),
        const SizedBox(height: 8),
        Text(v('text'), style: th.bodyLarge?.copyWith(height: 1.5)),
        const Divider(height: 28),
      ]),
    );
  }
}
