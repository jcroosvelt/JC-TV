import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../core/app_state.dart';
import '../core/strings.dart';

/// Bandeau de fraîcheur : à afficher quand une rubrique n'a pas pu être actualisée.
/// Donne la date de la dernière synchronisation (ou dit qu'il n'y a rien d'enregistré) et prévient si les données sont anciennes.
class OfflineNotice extends StatelessWidget {
  final String section; // clé de AppState.syncedAt
  const OfflineNotice({super.key, required this.section});

  static String formatDate(DateTime d) {
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(d.day)}/${two(d.month)}/${d.year} à ${two(d.hour)}:${two(d.minute)}';
  }

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final t = Strings(s.lang);
    final at = s.syncedAt[section];
    final c = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: c.errorContainer.withValues(alpha: 0.5), borderRadius: BorderRadius.circular(12)),
        child: Row(children: [
          Icon(Icons.cloud_off_rounded, size: 18, color: c.error),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(at == null ? t('offlineNever') : '${t('offlineSince')} ${formatDate(at)}', style: TextStyle(color: c.onErrorContainer, fontWeight: FontWeight.w600)),
              if (at != null && s.isStale(section)) Text(t('offlineStale'), style: TextStyle(color: c.onErrorContainer)),
            ]),
          ),
        ]),
      ),
    );
  }
}
