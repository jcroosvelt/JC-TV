import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../../core/app_state.dart';
import '../../core/strings.dart';

/// Barre « jour précédent / aujourd'hui / jour suivant » commune à la lecture et à la prière.
class DayNav extends StatelessWidget {
  const DayNav({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final t = Strings(s.lang);
    final date = (s.daily?['date'] as String?) ?? '';
    return Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
      IconButton(
        tooltip: t('previousDay'),
        icon: const Icon(Icons.chevron_left),
        onPressed: date.isEmpty ? null : () => s.loadDaily(AppState.shiftDate(date, -1)),
      ),
      TextButton(onPressed: () => s.loadDaily(), child: Text(date.isEmpty ? t('today') : date)),
      IconButton(
        tooltip: t('nextDay'),
        icon: const Icon(Icons.chevron_right),
        onPressed: date.isEmpty ? null : () => s.loadDaily(AppState.shiftDate(date, 1)),
      ),
    ]);
  }
}
