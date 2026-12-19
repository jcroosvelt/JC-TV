import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../../core/app_state.dart';
import '../../core/strings.dart';
import '../member/member_pages.dart' show guarded;

const notificationCategories = ['announcements', 'live', 'events', 'daily'];

/// Boîte de réception : uniquement la liste des notifications (aucun réglage).
/// La boîte est alimentée par le serveur même si le push (téléphone) n'est pas configuré par l'église.
class NotificationsPage extends StatefulWidget {
  const NotificationsPage({super.key});
  @override
  State<NotificationsPage> createState() => _NotificationsPageState();
}

class _NotificationsPageState extends State<NotificationsPage> {
  List<Map<String, dynamic>>? _items;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final api = context.read<AppState>().api;
    List<Map<String, dynamic>>? items;
    final err = await guarded(context, () async {
      items = ((await api.call('GET', '/api/me/notifications')) as List).cast<Map<String, dynamic>>();
    });
    if (!mounted) return;
    setState(() {
      _error = err;
      _items = items ?? _items ?? [];
    });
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
          if (_items == null) const Center(child: CircularProgressIndicator()),
          if (_items != null && _items!.isEmpty) Text(t('noNotifications')),
          for (final n in _items ?? const <Map<String, dynamic>>[])
            Card(child: ListTile(title: Text(n['title'] as String), subtitle: Text('${n['body']}\n${t('nc_${n['category']}')}'), isThreeLine: true)),
        ]),
      ),
    );
  }
}
