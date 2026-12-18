import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../../core/app_state.dart';
import '../../core/strings.dart';
import '../../ui/offline_notice.dart';
import 'day_nav.dart';

/// Lecture du jour, méditation et commentaire (attribué à son auteur), avec traduction et source affichées.
class ReadingSection extends StatelessWidget {
  const ReadingSection({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final t = Strings(s.lang);
    final r = (s.daily?['reading'] as Map?)?.cast<String, dynamic>();
    final th = Theme.of(context).textTheme;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(t('readingOfDay'), style: th.headlineSmall),
          const DayNav(),
          if (s.dailyOffline) const OfflineNotice(section: 'daily'),
          if (r == null && s.dailyOffline) const SizedBox.shrink() else if (r == null) Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Text(t('noReading'))) else ...[
            Text(r['reference'] as String, style: th.titleMedium),
            const SizedBox(height: 8),
            Text(r['body'] as String),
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
        ]),
      ),
    );
  }
}
