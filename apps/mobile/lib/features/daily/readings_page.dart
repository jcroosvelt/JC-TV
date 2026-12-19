import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../../core/app_state.dart';
import 'prayer_page.dart';
import 'reading_section.dart';

/// Onglet « Lectures » : lectures du jour (synchronisées avec l'AELF ou saisies par l'église) et prière du jour.
class ReadingsPage extends StatefulWidget {
  const ReadingsPage({super.key});
  @override
  State<ReadingsPage> createState() => _ReadingsPageState();
}

class _ReadingsPageState extends State<ReadingsPage> {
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
    final m = s.config.modules;
    return RefreshIndicator(
      onRefresh: () => s.loadDaily(s.daily?['date'] as String?),
      child: ListView(padding: const EdgeInsets.all(16), children: [
        if (m.contains('reading')) const ReadingSection(),
        if (m.contains('prayer')) ...[const SizedBox(height: 12), const PrayerSection()],
      ]),
    );
  }
}
