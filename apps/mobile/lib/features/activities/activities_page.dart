import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../../core/app_state.dart';
import '../../core/strings.dart';

String _two(int n) => n.toString().padLeft(2, '0');

/// Date et heure locales de l'appareil, sans dépendance : JJ/MM/AAAA HH:MM.
String formatWhen(String iso) {
  final d = DateTime.parse(iso).toLocal();
  return '${_two(d.day)}/${_two(d.month)}/${d.year} ${_two(d.hour)}:${_two(d.minute)}';
}

class ActivitiesPage extends StatefulWidget {
  const ActivitiesPage({super.key});
  @override
  State<ActivitiesPage> createState() => _ActivitiesPageState();
}

class _ActivitiesPageState extends State<ActivitiesPage> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => context.read<AppState>().loadActivities());
  }

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final t = Strings(s.lang);
    final m = s.config.modules;
    final head = Theme.of(context).textTheme.headlineSmall;
    return RefreshIndicator(
      onRefresh: s.loadActivities,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        if (s.activitiesOffline)
          Padding(padding: const EdgeInsets.only(bottom: 12), child: Text(t('networkError'), style: TextStyle(color: Theme.of(context).colorScheme.error))),
        if (s.activitiesError != null)
          Padding(padding: const EdgeInsets.only(bottom: 12), child: Text(s.activitiesError!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
        if (m.contains('events')) ...[
          Text(t('events'), style: head),
          const SizedBox(height: 12),
          if (s.events.isEmpty && !s.activitiesOffline) Text(t('noEvents')),
          for (final e in s.events) _EventCard(event: e),
          const SizedBox(height: 16),
        ],
        if (m.contains('groups')) ...[
          Text(t('groups'), style: head),
          const SizedBox(height: 12),
          if (s.groups.isEmpty && !s.activitiesOffline) Text(t('noGroups')),
          for (final g in s.groups) _GroupCard(group: g),
        ],
      ]),
    );
  }
}

class _EventCard extends StatelessWidget {
  final Map<String, dynamic> event;
  const _EventCard({required this.event});

  @override
  Widget build(BuildContext context) {
    final s = context.read<AppState>();
    final t = Strings(s.lang);
    final theme = Theme.of(context);
    final cancelled = event['status'] == 'cancelled';
    final capacity = event['capacity'] as int?;
    final count = event['registeredCount'] as int? ?? 0;
    final registered = event['registered'] == true;
    final full = capacity != null && count >= capacity;
    final location = event['location'] as String? ?? '';
    final description = event['description'] as String? ?? '';
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (cancelled) Text(t('cancelled'), style: TextStyle(color: theme.colorScheme.error, fontWeight: FontWeight.bold)),
          Text(event['title'] as String, style: theme.textTheme.titleMedium),
          const SizedBox(height: 4),
          Text(formatWhen(event['startsAt'] as String)),
          if (location.isNotEmpty) Text(location),
          if (description.isNotEmpty) ...[const SizedBox(height: 8), Text(description)],
          if (event['registrationOpen'] == true && !cancelled) ...[
            const SizedBox(height: 8),
            Text(capacity == null
                ? '$count ${t('registrations')}'
                : () {
                    final left = (capacity - count).clamp(0, capacity);
                    return '$left ${t(left == 1 ? 'spotLeft' : 'spotsLeft')}';
                  }()),
            const SizedBox(height: 8),
            if (registered)
              OutlinedButton(onPressed: () => s.toggleRegistration(event), child: Text('${t('registered')} — ${t('unregister')}'))
            else
              FilledButton(onPressed: full ? null : () => s.toggleRegistration(event), child: Text(full ? t('full') : t('register'))),
          ],
        ]),
      ),
    );
  }
}

class _GroupCard extends StatelessWidget {
  final Map<String, dynamic> group;
  const _GroupCard({required this.group});

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.read<AppState>().lang);
    String v(String k) => group[k] as String? ?? '';
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (group['kind'] == 'ministry') Text(t('ministry'), style: Theme.of(context).textTheme.labelSmall),
          Text(v('name'), style: Theme.of(context).textTheme.titleMedium),
          if (v('schedule').isNotEmpty) Text(v('schedule')),
          if (v('location').isNotEmpty) Text(v('location')),
          if (v('description').isNotEmpty) ...[const SizedBox(height: 8), Text(v('description'))],
          if (v('contact').isNotEmpty) ...[const SizedBox(height: 8), Text(v('contact'), style: const TextStyle(fontWeight: FontWeight.w600))],
        ]),
      ),
    );
  }
}
