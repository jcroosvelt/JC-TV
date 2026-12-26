import 'dart:convert';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../shop/shop_pages.dart';
import '../../core/api_client.dart';
import '../../core/app_state.dart';
import '../../core/strings.dart';
import '../staff/dashboard_page.dart';
import '../../ui/user_avatar.dart';
import 'web_notifications.dart';
import '../../core/push_port.dart';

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

/// Liens vers les pages légales publiques de l'église (confidentialité, conditions, suppression de compte).
class LegalLinks extends StatelessWidget {
  const LegalLinks({super.key, this.withDeletion = false});
  final bool withDeletion;
  @override
  Widget build(BuildContext context) {
    final s = context.read<AppState>();
    final t = Strings(s.lang);
    final base = s.api.baseUrl;
    Widget link(String label, String path) => TextButton(
          style: TextButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 8), visualDensity: VisualDensity.compact),
          onPressed: () => openExternalLink(Uri.parse(base).resolve(path)),
          child: Text(label),
        );
    return Wrap(children: [
      link(t('privacyPolicy'), '/confidentialite'),
      link(t('termsOfUse'), '/conditions'),
      if (withDeletion) link(t('deletionInfo'), '/suppression-compte'),
    ]);
  }
}

void _toast(BuildContext c, String m) => ScaffoldMessenger.of(c).showSnackBar(SnackBar(content: Text(m)));

/* ---------- Demandes de prière : petit réseau communautaire (mur visible de tous les membres connectés) ---------- */
class PrayerRequestPage extends StatefulWidget {
  const PrayerRequestPage({super.key});
  @override
  State<PrayerRequestPage> createState() => _PrayerRequestPageState();
}

class _PrayerRequestPageState extends State<PrayerRequestPage> {
  final _text = TextEditingController();
  String _category = 'general';
  bool _share = true, _busy = false, _loading = true;
  String? _error;
  List<Map<String, dynamic>> _wall = [];

  @override
  void initState() {
    super.initState();
    _loadWall();
  }

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _loadWall() async {
    final s = context.read<AppState>();
    try {
      final w = await s.api.call('GET', '/api/prayer-requests/wall') as List;
      if (mounted) setState(() => _wall = w.cast<Map<String, dynamic>>());
    } catch (_) {/* le mur est facultatif */}
    if (mounted) setState(() => _loading = false);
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
      if (err == null) _text.clear();
    });
    if (err == null) {
      _toast(context, t('sent'));
      await _loadWall();
    }
  }

  Future<void> _support(Map<String, dynamic> w) async {
    final on = !(w['supported'] as bool);
    final before = Map<String, dynamic>.from(w);
    setState(() {
      w['supported'] = on;
      w['supportCount'] = (w['supportCount'] as int) + (on ? 1 : -1);
    });
    try {
      final r = await context.read<AppState>().api.call('POST', '/api/prayer-requests/${w['id']}/support', {'on': on}) as Map;
      if (mounted) setState(() => w['supportCount'] = r['supportCount']);
    } catch (_) {
      if (mounted) setState(() => w.addAll(before));
    }
  }

  void _comments(Map<String, dynamic> w) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => ChangeNotifierProvider.value(value: context.read<AppState>(), child: _CommentsSheet(item: w, onChanged: () => setState(() {}))),
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.watch<AppState>().lang);
    final th = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(title: Text(t('prayerRequest'))),
      body: RefreshIndicator(
        onRefresh: _loadWall,
        child: ListView(padding: const EdgeInsets.all(16), children: [
          Text(t('prayerPrivacy'), style: th.bodySmall),
          const SizedBox(height: 12),
          TextField(controller: _text, maxLines: 4, maxLength: 2000, decoration: InputDecoration(labelText: t('prayerText'), border: const OutlineInputBorder())),
          const SizedBox(height: 8),
          DropdownButtonFormField<String>(
            initialValue: _category,
            decoration: InputDecoration(labelText: t('category'), border: const OutlineInputBorder()),
            items: [for (final c in const ['general', 'healing', 'family', 'thanksgiving', 'other']) DropdownMenuItem(value: c, child: Text(t('c_$c')))],
            onChanged: (v) => setState(() => _category = v ?? 'general'),
          ),
          CheckboxListTile(contentPadding: EdgeInsets.zero, value: _share, onChanged: (v) => setState(() => _share = v ?? true), title: Text(t('shareWall'))),
          if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
          const SizedBox(height: 8),
          FilledButton(onPressed: _busy ? null : _send, child: Text(t('send'))),
          const SizedBox(height: 24),
          Text(t('prayerWall'), style: th.titleLarge),
          const SizedBox(height: 8),
          if (_loading) const Center(child: Padding(padding: EdgeInsets.all(16), child: CircularProgressIndicator())),
          if (!_loading && _wall.isEmpty) Text(t('noWall')),
          for (final w in _wall) _WallCard(item: w, onSupport: () => _support(w), onComments: () => _comments(w)),
        ]),
      ),
    );
  }
}

class _WallCard extends StatelessWidget {
  const _WallCard({required this.item, required this.onSupport, required this.onComments});
  final Map<String, dynamic> item;
  final VoidCallback onSupport, onComments;
  @override
  Widget build(BuildContext context) {
    final t = Strings(context.watch<AppState>().lang);
    final th = Theme.of(context);
    final author = (item['author'] as String?) ?? '';
    final supported = item['supported'] as bool;
    final n = item['supportCount'] as int, c = item['commentCount'] as int;
    final date = (item['createdAt'] as String).substring(0, 10);
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            MemberAvatar(item: item, name: author, radius: 18, background: th.colorScheme.primaryContainer, foreground: th.colorScheme.onPrimaryContainer),
            const SizedBox(width: 10),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(author, style: th.textTheme.titleSmall),
              Text('${t('c_${item['category']}')} · $date', style: th.textTheme.bodySmall),
            ])),
          ]),
          const SizedBox(height: 10),
          Text(item['body'] as String),
          const SizedBox(height: 8),
          Wrap(spacing: 8, children: [
            supported
                ? FilledButton.tonalIcon(onPressed: onSupport, icon: const Icon(Icons.favorite, size: 18), label: Text(n > 0 ? '${t('iPray')} · $n' : t('iPray')))
                : OutlinedButton.icon(onPressed: onSupport, icon: const Icon(Icons.favorite_border, size: 18), label: Text(n > 0 ? '${t('iPray')} · $n' : t('iPray'))),
            TextButton.icon(onPressed: onComments, icon: const Icon(Icons.chat_bubble_outline, size: 18), label: Text(c > 0 ? '${t('comments')} ($c)' : t('comment'))),
          ]),
        ]),
      ),
    );
  }
}

class _CommentsSheet extends StatefulWidget {
  const _CommentsSheet({required this.item, required this.onChanged});
  final Map<String, dynamic> item;
  final VoidCallback onChanged;
  @override
  State<_CommentsSheet> createState() => _CommentsSheetState();
}

class _CommentsSheetState extends State<_CommentsSheet> {
  final _c = TextEditingController();
  List<Map<String, dynamic>> _list = [];
  bool _loading = true, _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  String get _base => '/api/prayer-requests/${widget.item['id']}/comments';

  Future<void> _load() async {
    try {
      final r = await context.read<AppState>().api.call('GET', _base) as List;
      if (mounted) setState(() => _list = r.cast<Map<String, dynamic>>());
    } catch (_) {}
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _post() async {
    final body = _c.text.trim();
    if (body.isEmpty) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    final err = await guarded(context, () async {
      final r = await context.read<AppState>().api.call('POST', _base, {'body': body}) as Map;
      _list.add(r.cast<String, dynamic>());
      widget.item['commentCount'] = _list.length;
    });
    if (!mounted) return;
    setState(() {
      _busy = false;
      _error = err;
      if (err == null) _c.clear();
    });
    if (err == null) widget.onChanged();
  }

  Future<void> _delete(Map<String, dynamic> c) async {
    final err = await guarded(context, () => context.read<AppState>().api.call('DELETE', '/api/prayer-comments/${c['id']}'));
    if (!mounted || err != null) return;
    setState(() {
      _list.remove(c);
      widget.item['commentCount'] = _list.length;
    });
    widget.onChanged();
  }

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.watch<AppState>().lang);
    final th = Theme.of(context);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SizedBox(
        height: MediaQuery.of(context).size.height * 0.7,
        child: Column(children: [
          Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: Align(alignment: Alignment.centerLeft, child: Text(t('comments'), style: th.textTheme.titleLarge))),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _list.isEmpty
                    ? Center(child: Text(t('noComments')))
                    : ListView(padding: const EdgeInsets.all(16), children: [
                        for (final c in _list)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 12),
                            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              MemberAvatar(item: c, name: (c['author'] as String?) ?? '', radius: 14, background: th.colorScheme.secondaryContainer, foreground: th.colorScheme.onSecondaryContainer),
                              const SizedBox(width: 10),
                              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                Text((c['author'] as String?) ?? '', style: th.textTheme.labelLarge),
                                Text(c['body'] as String),
                              ])),
                              if (c['mine'] == true)
                                IconButton(tooltip: t('deleteRequest'), icon: const Icon(Icons.delete_outline, size: 20), onPressed: () => _delete(c)),
                            ]),
                          ),
                      ]),
          ),
          if (_error != null) Text(_error!, style: TextStyle(color: th.colorScheme.error)),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 8, 12),
            child: Row(children: [
              Expanded(child: TextField(controller: _c, maxLength: 500, decoration: InputDecoration(hintText: t('writeComment'), counterText: '', border: const OutlineInputBorder()))),
              IconButton.filled(tooltip: t('send'), onPressed: _busy ? null : _post, icon: const Icon(Icons.send)),
            ]),
          ),
        ]),
      ),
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
  final _name = TextEditingController(), _pseudo = TextEditingController(), _cur = TextEditingController(), _next = TextEditingController();
  String _locale = 'fr';
  Map<String, dynamic>? _deletion;
  String? _msg, _err;

  @override
  void initState() {
    super.initState();
    final s = context.read<AppState>();
    _name.text = ((s.me?['user'] as Map?)?['displayName'] ?? '') as String;
    _locale = s.lang;
    s.api.call('GET', '/api/me/profile').then((p) {
      if (mounted) _pseudo.text = ((p as Map)['pseudo'] ?? '') as String;
    }).catchError((_) {});
    guarded(context, () async {
      final d = await s.api.call('GET', '/api/me/deletion');
      if (mounted) setState(() => _deletion = d as Map<String, dynamic>?);
    });
  }

  Future<void> _photoMenu() async {
    final s = context.read<AppState>();
    final t = Strings(s.lang);
    final action = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (c) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          ListTile(leading: const Icon(Icons.photo_library_outlined), title: Text(t('choosePhoto')), onTap: () => Navigator.of(c).pop('pick')),
          if (s.avatarBytes != null) ListTile(leading: const Icon(Icons.delete_outline), title: Text(t('removePhoto')), onTap: () => Navigator.of(c).pop('remove')),
        ]),
      ),
    );
    if (action == null || !mounted) return;
    if (action == 'remove') {
      await _run(() => s.setAvatar(null), t('photoRemoved'));
      return;
    }
    final bytes = await avatarPicker();
    if (bytes == null || !mounted) return;
    if (bytes.length > avatarMaxBytes) {
      setState(() { _err = t('photoTooBig'); _msg = null; });
      return;
    }
    await _run(() => s.setAvatar(bytes), t('photoSaved'));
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
    final th = Theme.of(context).textTheme;
    final user = (s.me?['user'] as Map?)?['email'] ?? '';
    final cs = Theme.of(context).colorScheme;
    final shown = _name.text.trim().isEmpty ? '$user' : _name.text.trim();
    final initials = shown.trim().isEmpty ? '?' : shown.trim().split(RegExp(r'\s+')).take(2).map((w) => w[0].toUpperCase()).join();
    Widget section(String title, List<Widget> kids) => Card(
          elevation: 0,
          margin: const EdgeInsets.only(bottom: 14),
          color: cs.surfaceContainerLow,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18), side: BorderSide(color: cs.outlineVariant.withValues(alpha: .5))),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title.toUpperCase(), style: th.labelMedium?.copyWith(color: cs.primary, fontWeight: FontWeight.w700, letterSpacing: 1.1)),
              const SizedBox(height: 12),
              ...kids,
            ]),
          ),
        );
    final m = s.config.modules;
    Widget link(IconData icon, String label, Widget page) => ListTile(
          contentPadding: EdgeInsets.zero,
          dense: true,
          leading: Container(
            width: 38, height: 38,
            decoration: BoxDecoration(color: cs.primaryContainer.withValues(alpha: .6), borderRadius: BorderRadius.circular(11)),
            child: Icon(icon, size: 20, color: cs.primary),
          ),
          title: Text(label, style: th.bodyLarge?.copyWith(fontWeight: FontWeight.w500)),
          trailing: const Icon(Icons.chevron_right),
          onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => page)),
        );
    InputDecoration deco(String label, {String? help, IconData? icon}) => InputDecoration(
          labelText: label, helperText: help, counterText: '',
          prefixIcon: icon == null ? null : Icon(icon, size: 20),
          filled: true, fillColor: cs.surface,
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
        );
    return ListView(padding: const EdgeInsets.fromLTRB(16, 16, 16, 28), children: [
      Container(
        padding: const EdgeInsets.all(18),
        margin: const EdgeInsets.only(bottom: 16),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(22),
          gradient: LinearGradient(colors: [cs.primary, Color.lerp(cs.primary, cs.tertiary, .55) ?? cs.primary], begin: Alignment.topLeft, end: Alignment.bottomRight),
        ),
        child: Row(children: [
          GestureDetector(
            onTap: _photoMenu,
            child: Stack(children: [
              UserAvatar(bytes: s.avatarBytes, initials: initials, radius: 34, background: Colors.white.withValues(alpha: .22)),
              Positioned(
                right: 0, bottom: 0,
                child: Container(
                  padding: const EdgeInsets.all(5),
                  decoration: BoxDecoration(color: Colors.white, shape: BoxShape.circle, border: Border.all(color: cs.primary, width: 1.5)),
                  child: Icon(Icons.photo_camera_outlined, size: 14, color: cs.primary),
                ),
              ),
            ]),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(shown, maxLines: 1, overflow: TextOverflow.ellipsis, style: th.titleLarge?.copyWith(color: Colors.white, fontWeight: FontWeight.w700)),
              const SizedBox(height: 2),
              Text('$user', maxLines: 1, overflow: TextOverflow.ellipsis, style: th.bodyMedium?.copyWith(color: Colors.white.withValues(alpha: .85))),
            ]),
          ),
        ]),
      ),
      if (_msg != null) Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(_msg!, style: TextStyle(color: cs.primary, fontWeight: FontWeight.w600))),
      if (_err != null) Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(_err!, style: TextStyle(color: cs.error))),
      section(t('editProfile'), [
        TextField(controller: _name, maxLength: 120, decoration: deco(t('displayName'), icon: Icons.person_outline)),
        const SizedBox(height: 12),
        TextField(controller: _pseudo, maxLength: 30, decoration: deco(t('pseudo'), help: t('pseudoHelp'), icon: Icons.alternate_email)),
        if (s.config.languages.length > 1) ...[
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(
            initialValue: s.config.languages.contains(_locale) ? _locale : s.config.languages.first,
            decoration: deco(t('language'), icon: Icons.language),
            items: [for (final l in s.config.languages) DropdownMenuItem(value: l, child: Text(l.toUpperCase()))],
            onChanged: (v) => setState(() => _locale = v ?? 'fr'),
          ),
        ],
        const SizedBox(height: 14),
        SizedBox(
          width: double.infinity,
          child: FilledButton(
            onPressed: () => _run(() async {
              await s.api.call('PATCH', '/api/me/profile', {'displayName': _name.text.trim(), 'locale': _locale, 'pseudo': _pseudo.text.trim()});
              s.setLang(_locale);
              await s.refreshMe();
            }, t('sent')),
            child: Text(t('save')),
          ),
        ),
      ]),
      if (isStaff(s.me))
        section(t('mgmt_title'), [
          Text(t('mgmt_sub'), style: th.bodyMedium),
          const SizedBox(height: 12),
          FilledButton.icon(onPressed: () => openDashboard(context), icon: const Icon(Icons.dashboard_customize_rounded), label: Text(t('mgmt_open'))),
          if (canBroadcast(s.me)) ...[
            const SizedBox(height: 8),
            OutlinedButton.icon(onPressed: () => openBroadcast(context), icon: const Icon(Icons.videocam), label: Text(t('bc_button'))),
          ],
        ]),
      if (kIsWeb || AndroidPushPort.available) section(t('wn_title'), const [WebNotificationsTile()]),
      section(t('changePassword'), [
        TextField(controller: _cur, obscureText: true, decoration: deco(t('currentPassword'), icon: Icons.lock_outline)),
        const SizedBox(height: 12),
        TextField(controller: _next, obscureText: true, decoration: deco(t('newPassword'), icon: Icons.lock_reset)),
        const SizedBox(height: 14),
        SizedBox(
          width: double.infinity,
          child: OutlinedButton(
            onPressed: () => _run(() async {
              await s.api.call('POST', '/api/me/password', {'current': _cur.text, 'next': _next.text});
              _cur.clear();
              _next.clear();
            }, t('passwordChanged')),
            child: Text(t('changePassword')),
          ),
        ),
      ]),
      // Le reste (notifications, dons, boutique, pastorale…) est déjà sur l'accueil : ici seulement les suivis personnels.
      if (m.contains('shop') || m.contains('donations') || m.contains('requests') || m.contains('pastoral'))
        section(t('mySpace'), [
          if (m.contains('shop') || m.contains('donations')) link(Icons.receipt_long_outlined, t('myOrders'), const MyOrdersPage()),
          if (m.contains('requests') || m.contains('pastoral')) link(Icons.inbox_outlined, t('myRequests'), const MyRequestsPage()),
        ]),
      section(t('privacy'), [
      const LegalLinks(withDeletion: true),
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
          child: Text(t('deleteAccount'), style: TextStyle(color: cs.error)),
        ),
      ]),
      OutlinedButton.icon(
        icon: const Icon(Icons.logout),
        style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
        onPressed: s.signOut,
        label: Text(t('signOut')),
      ),
    ]);
  }
}
