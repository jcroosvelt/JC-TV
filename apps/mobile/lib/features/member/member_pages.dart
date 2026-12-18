import 'dart:convert';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../notifications/notifications_page.dart';
import '../shop/shop_pages.dart';
import '../../core/api_client.dart';
import '../../core/app_state.dart';
import '../../core/strings.dart';

/// Exécute un appel ; renvoie null si OK, sinon le message à afficher. Une session expirée (401) déconnecte.
Future<String?> guarded(BuildContext context, Future<dynamic> Function() call) async {
  final s = context.read<AppState>();
  final t = Strings(s.lang);
  try {
    await call();
    return null;
  } on ApiException catch (e) {
    if (e.status == 401) {
      await s.signOut();
      return null;
    }
    return e.isNetwork ? t('networkError') : e.message;
  }
}

void _toast(BuildContext c, String m) => ScaffoldMessenger.of(c).showSnackBar(SnackBar(content: Text(m)));

/* ---------- Intention de prière + mur de prière ---------- */
class PrayerRequestPage extends StatefulWidget {
  const PrayerRequestPage({super.key});
  @override
  State<PrayerRequestPage> createState() => _PrayerRequestPageState();
}

class _PrayerRequestPageState extends State<PrayerRequestPage> {
  final _text = TextEditingController();
  String _category = 'general';
  bool _share = false, _busy = false;
  String? _error;
  List<Map<String, dynamic>> _wall = [];

  @override
  void initState() {
    super.initState();
    _loadWall();
  }

  Future<void> _loadWall() async {
    final s = context.read<AppState>();
    try {
      final w = await s.api.call('GET', '/api/prayer-requests/wall') as List;
      if (mounted) setState(() => _wall = w.cast<Map<String, dynamic>>());
    } catch (_) {/* le mur est facultatif */}
  }

  Future<void> _send() async {
    final t = Strings(context.read<AppState>().lang);
    if (_text.text.trim().isEmpty) {
      setState(() => _error = t('required'));
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final err = await guarded(context, () => context.read<AppState>().api.call('POST', '/api/prayer-requests', {'body': _text.text.trim(), 'category': _category, 'sharePublic': _share}));
    if (!mounted) return;
    setState(() {
      _busy = false;
      _error = err;
      if (err == null) {
        _text.clear();
        _share = false;
      }
    });
    if (err == null) _toast(context, t('sent'));
  }

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.watch<AppState>().lang);
    final th = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(title: Text(t('sendPrayer'))),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Text(t('prayerPrivacy'), style: th.bodySmall),
        const SizedBox(height: 12),
        TextField(controller: _text, maxLines: 5, maxLength: 2000, decoration: InputDecoration(labelText: t('prayerText'), border: const OutlineInputBorder())),
        const SizedBox(height: 8),
        DropdownButtonFormField<String>(
          initialValue: _category,
          decoration: InputDecoration(labelText: t('category'), border: const OutlineInputBorder()),
          items: [for (final c in const ['general', 'healing', 'family', 'thanksgiving', 'other']) DropdownMenuItem(value: c, child: Text(t('c_$c')))],
          onChanged: (v) => setState(() => _category = v ?? 'general'),
        ),
        CheckboxListTile(contentPadding: EdgeInsets.zero, value: _share, onChanged: (v) => setState(() => _share = v ?? false), title: Text(t('shareWall'))),
        if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
        const SizedBox(height: 8),
        FilledButton(onPressed: _busy ? null : _send, child: Text(t('send'))),
        const SizedBox(height: 24),
        Text(t('prayerWall'), style: th.titleLarge),
        const SizedBox(height: 8),
        if (_wall.isEmpty) Text(t('noWall')),
        for (final w in _wall) Card(child: ListTile(title: Text(w['body'] as String), subtitle: Text(t('c_${w['category']}')))),
      ]),
    );
  }
}

/* ---------- Assistance pastorale ---------- */
class PastoralRequestPage extends StatefulWidget {
  const PastoralRequestPage({super.key});
  @override
  State<PastoralRequestPage> createState() => _PastoralRequestPageState();
}

class _PastoralRequestPageState extends State<PastoralRequestPage> {
  final _subject = TextEditingController(), _message = TextEditingController(), _contact = TextEditingController();
  String _kind = 'appointment', _via = 'app';
  bool _busy = false;
  String? _error;

  Future<void> _send() async {
    final t = Strings(context.read<AppState>().lang);
    if (_subject.text.trim().isEmpty || (_via != 'app' && _contact.text.trim().isEmpty)) {
      setState(() => _error = t('required'));
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final err = await guarded(context, () => context.read<AppState>().api.call('POST', '/api/pastoral-requests',
        {'kind': _kind, 'subject': _subject.text.trim(), 'message': _message.text, 'contactPreference': _via, 'contactValue': _via == 'app' ? '' : _contact.text.trim()}));
    if (!mounted) return;
    setState(() {
      _busy = false;
      _error = err;
    });
    if (err == null) {
      _toast(context, t('sent'));
      Navigator.of(context).pop();
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.watch<AppState>().lang);
    return Scaffold(
      appBar: AppBar(title: Text(t('pastoral'))),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Text(t('pastoralNote'), style: Theme.of(context).textTheme.bodySmall),
        const SizedBox(height: 12),
        DropdownButtonFormField<String>(
          initialValue: _kind,
          isExpanded: true,
          items: [for (final k in const ['appointment', 'callback', 'ceremony', 'other']) DropdownMenuItem(value: k, child: Text(t('k_$k')))],
          onChanged: (v) => setState(() => _kind = v ?? 'appointment'),
          decoration: const InputDecoration(border: OutlineInputBorder()),
        ),
        const SizedBox(height: 12),
        TextField(controller: _subject, maxLength: 150, decoration: InputDecoration(labelText: t('subject'), border: const OutlineInputBorder())),
        const SizedBox(height: 8),
        TextField(controller: _message, maxLines: 5, maxLength: 3000, decoration: InputDecoration(labelText: t('message'), border: const OutlineInputBorder())),
        const SizedBox(height: 8),
        DropdownButtonFormField<String>(
          initialValue: _via,
          decoration: InputDecoration(labelText: t('contactVia'), border: const OutlineInputBorder()),
          items: [for (final v in const ['app', 'phone', 'email']) DropdownMenuItem(value: v, child: Text(t('via${v[0].toUpperCase()}${v.substring(1)}')))],
          onChanged: (v) => setState(() => _via = v ?? 'app'),
        ),
        if (_via != 'app') ...[
          const SizedBox(height: 8),
          TextField(controller: _contact, maxLength: 120, decoration: InputDecoration(labelText: t('contactValue'), border: const OutlineInputBorder())),
        ],
        if (_error != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
        const SizedBox(height: 12),
        FilledButton(onPressed: _busy ? null : _send, child: Text(t('send'))),
      ]),
    );
  }
}

/* ---------- Mes demandes ---------- */
class MyRequestsPage extends StatefulWidget {
  const MyRequestsPage({super.key});
  @override
  State<MyRequestsPage> createState() => _MyRequestsPageState();
}

class _MyRequestsPageState extends State<MyRequestsPage> {
  List<Map<String, dynamic>> _prayer = [], _pastoral = [];
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final s = context.read<AppState>();
    final err = await guarded(context, () async {
      final r = await s.api.call('GET', '/api/me/requests') as Map<String, dynamic>;
      if (mounted) {
        setState(() {
          _prayer = (r['prayer'] as List).cast<Map<String, dynamic>>();
          _pastoral = (r['pastoral'] as List).cast<Map<String, dynamic>>();
        });
      }
    });
    if (mounted) setState(() => _error = err);
  }

  Future<void> _act(Future<dynamic> Function() call) async {
    final err = await guarded(context, call);
    if (!mounted) return;
    if (err != null) _toast(context, err);
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final t = Strings(s.lang);
    return Scaffold(
      appBar: AppBar(title: Text(t('myRequests'))),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(padding: const EdgeInsets.all(16), children: [
          if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
          if (_prayer.isEmpty && _pastoral.isEmpty && _error == null) Text(t('noRequests')),
          for (final p in _pastoral)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('${t('k_${p['kind']}')} — ${p['subject']}', style: Theme.of(context).textTheme.titleMedium),
                  const SizedBox(height: 4),
                  Text(t('s_${p['status']}')),
                  if ((p['response'] as String).isNotEmpty) Text('${t('response')} : ${p['response']}'),
                  if (p['status'] == 'new' || p['status'] == 'scheduled')
                    Align(alignment: Alignment.centerRight, child: TextButton(onPressed: () => _act(() => s.api.call('POST', '/api/pastoral-requests/${p['id']}/cancel')), child: Text(t('cancelRequest')))),
                ]),
              ),
            ),
          for (final p in _prayer)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(p['body'] as String, style: Theme.of(context).textTheme.titleMedium),
                  const SizedBox(height: 4),
                  Text([t('s_${p['status']}'), if (p['sharePublic'] == true) t('m_${p['moderation']}')].join(' — ')),
                  Align(alignment: Alignment.centerRight, child: TextButton(onPressed: () => _act(() => s.api.call('DELETE', '/api/prayer-requests/${p['id']}')), child: Text(t('deleteRequest')))),
                ]),
              ),
            ),
        ]),
      ),
    );
  }
}

/* ---------- Profil ---------- */
class ProfilePage extends StatefulWidget {
  const ProfilePage({super.key});
  @override
  State<ProfilePage> createState() => _ProfilePageState();
}

class _ProfilePageState extends State<ProfilePage> {
  final _name = TextEditingController(), _cur = TextEditingController(), _next = TextEditingController();
  String _locale = 'fr';
  Map<String, dynamic>? _deletion;
  String? _msg, _err;

  @override
  void initState() {
    super.initState();
    final s = context.read<AppState>();
    _name.text = ((s.me?['user'] as Map?)?['displayName'] ?? '') as String;
    _locale = s.lang;
    guarded(context, () async {
      final d = await s.api.call('GET', '/api/me/deletion');
      if (mounted) setState(() => _deletion = d as Map<String, dynamic>?);
    });
  }

  Future<void> _run(Future<dynamic> Function() call, String ok) async {
    final err = await guarded(context, call);
    if (!mounted) return;
    setState(() {
      _err = err;
      _msg = err == null ? ok : null;
    });
  }

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final t = Strings(s.lang);
    final m = s.config.modules;
    final th = Theme.of(context).textTheme;
    final user = (s.me?['user'] as Map?)?['email'] ?? '';
    return ListView(padding: const EdgeInsets.all(16), children: [
      Text('${t('signedInAs')} $user'),
      const SizedBox(height: 16),
      if (_msg != null) Text(_msg!, style: TextStyle(color: Theme.of(context).colorScheme.primary)),
      if (_err != null) Text(_err!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
      Text(t('editProfile'), style: th.titleLarge),
      const SizedBox(height: 8),
      TextField(controller: _name, maxLength: 120, decoration: InputDecoration(labelText: t('displayName'), border: const OutlineInputBorder())),
      if (s.config.languages.length > 1)
        DropdownButtonFormField<String>(
          initialValue: s.config.languages.contains(_locale) ? _locale : s.config.languages.first,
          decoration: InputDecoration(labelText: t('language'), border: const OutlineInputBorder()),
          items: [for (final l in s.config.languages) DropdownMenuItem(value: l, child: Text(l.toUpperCase()))],
          onChanged: (v) => setState(() => _locale = v ?? 'fr'),
        ),
      const SizedBox(height: 8),
      FilledButton(
        onPressed: () => _run(() async {
          await s.api.call('PATCH', '/api/me/profile', {'displayName': _name.text.trim(), 'locale': _locale});
          s.setLang(_locale);
          await s.refreshMe();
        }, t('sent')),
        child: Text(t('save')),
      ),
      const Divider(height: 32),
      Text(t('changePassword'), style: th.titleLarge),
      const SizedBox(height: 8),
      TextField(controller: _cur, obscureText: true, decoration: InputDecoration(labelText: t('currentPassword'), border: const OutlineInputBorder())),
      const SizedBox(height: 8),
      TextField(controller: _next, obscureText: true, decoration: InputDecoration(labelText: t('newPassword'), border: const OutlineInputBorder())),
      const SizedBox(height: 8),
      OutlinedButton(
        onPressed: () => _run(() async {
          await s.api.call('POST', '/api/me/password', {'current': _cur.text, 'next': _next.text});
          _cur.clear();
          _next.clear();
        }, t('passwordChanged')),
        child: Text(t('changePassword')),
      ),
      const Divider(height: 32),
        ListTile(contentPadding: EdgeInsets.zero, title: Text(t('notifications')), trailing: const Icon(Icons.chevron_right), onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const NotificationsPage()))),
      if (m.contains('shop'))
        ListTile(contentPadding: EdgeInsets.zero, title: Text(t('shop')), trailing: const Icon(Icons.chevron_right), onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const ShopPage()))),
      if (m.contains('donations'))
        ListTile(contentPadding: EdgeInsets.zero, title: Text(t('donate')), trailing: const Icon(Icons.chevron_right), onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const DonatePage()))),
      if (m.contains('shop') || m.contains('donations'))
        ListTile(contentPadding: EdgeInsets.zero, title: Text(t('myOrders')), trailing: const Icon(Icons.chevron_right), onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const MyOrdersPage()))),
      if (m.contains('requests') || m.contains('pastoral')) ...[
        ListTile(contentPadding: EdgeInsets.zero, title: Text(t('myRequests')), trailing: const Icon(Icons.chevron_right), onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const MyRequestsPage()))),
      ],
      if (m.contains('pastoral'))
        ListTile(contentPadding: EdgeInsets.zero, title: Text(t('pastoral')), trailing: const Icon(Icons.chevron_right), onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const PastoralRequestPage()))),
      const Divider(height: 32),
      Text(t('privacy'), style: th.titleLarge),
      const SizedBox(height: 8),
      OutlinedButton(
        onPressed: () async {
          String? text;
          final err = await guarded(context, () async => text = const JsonEncoder.withIndent('  ').convert(await s.api.call('GET', '/api/me/export')));
          if (!context.mounted) return;
          if (err != null) {
            setState(() => _err = err);
            return;
          }
          await showDialog<void>(
            context: context,
            builder: (_) => AlertDialog(
              title: Text(t('exportData')),
              content: SingleChildScrollView(child: SelectableText(text ?? '')),
              actions: [TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(t('close')))],
            ),
          );
        },
        child: Text(t('exportData')),
      ),
      const SizedBox(height: 8),
      if (_deletion != null && _deletion!['status'] == 'pending')
        Text(t('deletionPending'))
      else
        OutlinedButton(
          onPressed: () async {
            final ok = await showDialog<bool>(
              context: context,
              builder: (_) => AlertDialog(
                content: Text(t('confirmDelete')),
                actions: [
                  TextButton(onPressed: () => Navigator.of(context).pop(false), child: Text(t('cancel'))),
                  TextButton(onPressed: () => Navigator.of(context).pop(true), child: Text(t('confirm'))),
                ],
              ),
            );
            if (ok != true || !context.mounted) return;
            await _run(() async {
              final d = await s.api.call('POST', '/api/me/deletion', {});
              if (mounted) setState(() => _deletion = d as Map<String, dynamic>?);
            }, t('deletionSent'));
          },
          child: Text(t('deleteAccount')),
        ),
      const Divider(height: 32),
      OutlinedButton(onPressed: s.signOut, child: Text(t('signOut'))),
    ]);
  }
}
