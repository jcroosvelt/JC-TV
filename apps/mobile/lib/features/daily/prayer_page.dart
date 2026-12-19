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
  @override
  void initState() {
    super.initState();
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
      appBar: AppBar(title: Text(t('prayerOfDay'))),
      body: RefreshIndicator(
      onRefresh: () => s.loadDaily(s.daily?['date'] as String?),
      child: ListView(padding: const EdgeInsets.all(16), children: [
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
      ]),
      ),
    );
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
