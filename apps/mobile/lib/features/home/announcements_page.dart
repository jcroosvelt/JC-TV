import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../../core/app_state.dart';
import '../../core/strings.dart';
import '../daily/reading_section.dart';

class AnnouncementsPage extends StatefulWidget {
  const AnnouncementsPage({super.key});
  @override
  State<AnnouncementsPage> createState() => _AnnouncementsPageState();
}

class _AnnouncementsPageState extends State<AnnouncementsPage> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final s = context.read<AppState>();
      s.loadAnnouncements();
      if (s.config.modules.contains('reading') && s.daily == null) s.loadDaily();
    });
  }

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final t = Strings(s.lang);
    return RefreshIndicator(
      onRefresh: s.loadAnnouncements,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        if (s.config.modules.contains('reading')) ...[const ReadingSection(), const SizedBox(height: 16)],
        Text(t('announcements'), style: Theme.of(context).textTheme.headlineSmall),
        const SizedBox(height: 12),
        if (s.announcementsOffline)
          Padding(padding: const EdgeInsets.only(bottom: 12), child: Text(t('networkError'), style: TextStyle(color: Theme.of(context).colorScheme.error))),
        if (s.announcements.isEmpty && !s.announcementsOffline) Text(t('noAnnouncements')),
        for (final a in s.announcements)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                if (a['urgent'] == true)
                  Text(t('urgent'), style: TextStyle(color: Theme.of(context).colorScheme.error, fontWeight: FontWeight.bold)),
                Text(a['title'] as String, style: Theme.of(context).textTheme.titleMedium),
                if ((a['body'] as String).isNotEmpty) ...[const SizedBox(height: 8), Text(a['body'] as String)],
              ]),
            ),
          ),
      ]),
    );
  }
}
