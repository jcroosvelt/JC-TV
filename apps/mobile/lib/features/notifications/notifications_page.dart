import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../../core/app_state.dart';
import '../../core/strings.dart';
import '../member/member_pages.dart' show guarded;

const notificationCategories = ['announcements', 'live', 'events', 'daily'];

/// Boîte de réception des notifications + désabonnement par catégorie.
/// La boîte est alimentée par le serveur même si le push (téléphone) n'est pas configuré par l'église.
class NotificationsPage extends StatefulWidget {
  const NotificationsPage({super.key});
  @override
  State<NotificationsPage> createState() => _NotificationsPageState();
}

class _NotificationsPageState extends State<NotificationsPage> {
  List<Map<String, dynamic>>? _items;
  Map<String, bool> _prefs = {for (final c in notificationCategories) c: true};
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final api = context.read<AppState>().api;
    List<Map<String, dynamic>>? items;
    Map<String, dynamic>? prefs;
    final err = await guarded(context, () async {
      items = ((await api.call('GET', '/api/me/notifications')) as List).cast<Map<String, dynamic>>();
      prefs = (await api.call('GET', '/api/me/notification-preferences')) as Map<String, dynamic>;
    });
    if (!mounted) return;
    setState(() {
      _error = err;
      _items = items ?? _items ?? [];
      if (prefs != null) _prefs = {for (final c in notificationCategories) c: prefs![c] != false};
    });
  }

  Future<void> _toggle(String c, bool v) async {
    final before = _prefs[c];
    setState(() => _prefs = {..._prefs, c: v});
    final err = await guarded(context, () => context.read<AppState>().api.call('PUT', '/api/me/notification-preferences', {c: v}));
    if (!mounted) return;
    if (err != null) setState(() { _prefs = {..._prefs, c: before ?? true}; _error = err; });
  }

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.read<AppState>().lang);
    return Scaffold(
      appBar: AppBar(title: Text(t('notifications'))),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(padding: const EdgeInsets.all(16), children: [
          if (_error != null) Padding(padding: const EdgeInsets.only(bottom: 12), child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
          Text(t('notifPrefs'), style: Theme.of(context).textTheme.titleSmall),
          for (final c in notificationCategories)
            SwitchListTile(contentPadding: EdgeInsets.zero, title: Text(t('nc_$c')), value: _prefs[c] ?? true, onChanged: (v) => _toggle(c, v)),
          Text(t('notifNote'), style: Theme.of(context).textTheme.bodySmall),
          const Divider(height: 32),
          if (_items == null) const Center(child: CircularProgressIndicator()),
          if (_items != null && _items!.isEmpty) Text(t('noNotifications')),
          for (final n in _items ?? const <Map<String, dynamic>>[])
            Card(child: ListTile(title: Text(n['title'] as String), subtitle: Text('${n['body']}\n${t('nc_${n['category']}')}'), isThreeLine: true)),
        ]),
      ),
    );
  }
}
