import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../../ui/offline_notice.dart';
import '../../core/app_state.dart';
import '../../core/strings.dart';
import '../member/member_pages.dart';
import 'day_nav.dart';

class PrayerPage extends StatefulWidget {
  const PrayerPage({super.key});
  @override
  State<PrayerPage> createState() => _PrayerPageState();
}

class _PrayerPageState extends State<PrayerPage> {
  List<Map<String, dynamic>> _library = [];
  bool _libLoaded = false;

  Future<void> _loadLibrary() async {
    try {
      final r = await context.read<AppState>().api.call('GET', '/api/prayers') as List;
      if (mounted) setState(() => _library = r.cast<Map<String, dynamic>>());
    } catch (_) {/* la bibliothèque est facultative */}
    if (mounted) setState(() => _libLoaded = true);
  }

  @override
  void initState() {
    super.initState();
    _loadLibrary();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final s = context.read<AppState>();
      if (s.daily == null) s.loadDaily();
    });
  }

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final t = Strings(s.lang);
    final p = (s.daily?['prayer'] as Map?)?.cast<String, dynamic>();
    final th = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(title: Text(t('prayer'))),
      body: RefreshIndicator(
      onRefresh: () async {
        await s.loadDaily(s.daily?['date'] as String?);
        await _loadLibrary();
      },
      child: ListView(padding: const EdgeInsets.all(16), children: [
        Text(t('prayerOfDay'), style: th.headlineSmall),
        const DayNav(),
        if (s.dailyOffline) const OfflineNotice(section: 'daily'),
        if (p == null && !s.dailyOffline) Text(t('noPrayer')) else if (p != null) ...[
          Text(p['title'] as String, style: th.titleMedium),
          const SizedBox(height: 8),
          Text(p['body'] as String),
        ],
        if (s.config.modules.contains('requests')) ...[
          const SizedBox(height: 24),
          FilledButton.icon(
            icon: const Icon(Icons.volunteer_activism_outlined),
            label: Text(t('sendPrayer')),
            onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const PrayerRequestPage())),
          ),
        ],
        const SizedBox(height: 28),
        Text(t('prayerLibrary'), style: th.headlineSmall),
        const SizedBox(height: 8),
        if (_libLoaded && _library.isEmpty) Text(t('noLibrary')),
        for (final c in _categories()) ...[
          Padding(padding: const EdgeInsets.only(top: 12, bottom: 4), child: Text(c, style: th.titleMedium?.copyWith(color: Theme.of(context).colorScheme.primary))),
          for (final p in _library.where((x) => x['category'] == c))
            Card(
              margin: const EdgeInsets.only(bottom: 8),
              child: ExpansionTile(
                shape: const Border(),
                collapsedShape: const Border(),
                title: Text(p['title'] as String),
                childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                expandedCrossAxisAlignment: CrossAxisAlignment.start,
                children: [SelectableText(p['body'] as String)],
              ),
            ),
        ],
      ]),
      ),
    );
  }

  List<String> _categories() {
    final out = <String>[];
    for (final p in _library) {
      final c = p['category'] as String;
      if (!out.contains(c)) out.add(c);
    }
    return out;
  }
}

/// Prière du jour sous forme de carte (onglet « Lectures »).
class PrayerSection extends StatelessWidget {
  const PrayerSection({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final t = Strings(s.lang);
    final p = (s.daily?['prayer'] as Map?)?.cast<String, dynamic>();
    final th = Theme.of(context).textTheme;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(t('prayerOfDay'), style: th.headlineSmall),
          const SizedBox(height: 8),
          if (p == null) Text(t('noPrayer')) else ...[
            Text(p['title'] as String, style: th.titleMedium),
            const SizedBox(height: 8),
            Text(p['body'] as String),
          ],
          if (s.config.modules.contains('requests')) ...[
            const SizedBox(height: 16),
            FilledButton.icon(
              icon: const Icon(Icons.volunteer_activism_outlined),
              label: Text(t('sendPrayer')),
              onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const PrayerRequestPage())),
            ),
          ],
        ]),
      ),
    );
  }
}
