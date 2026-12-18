import 'dart:async';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../../core/app_state.dart';
import '../../core/strings.dart';
import '../member/member_pages.dart' show guarded;

/// Intervalle de sondage du chat (le serveur est sans état : pas de connexion permanente sur Vercel).
Duration chatPollInterval = const Duration(seconds: 4);

class LiveChat extends StatefulWidget {
  final String mediaId;
  const LiveChat({super.key, required this.mediaId});
  @override
  State<LiveChat> createState() => _LiveChatState();
}

class _LiveChatState extends State<LiveChat> {
  final _text = TextEditingController();
  final _messages = <Map<String, dynamic>>[];
  final _blocked = <String>{};
  Timer? _timer;
  String? _cursor, _error, _rules;
  bool _open = true, _canPost = true, _muted = false, _busy = false;

  String get _path => '/api/media/${widget.mediaId}/chat';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _poll();
      _timer = Timer.periodic(chatPollInterval, (_) => _poll());
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _text.dispose();
    super.dispose();
  }

  Future<void> _poll() async {
    if (!mounted) return;
    Map<String, dynamic>? r;
    final err = await guarded(context, () async {
      r = (await context.read<AppState>().api.call('GET', _cursor == null ? _path : '$_path?after=${Uri.encodeQueryComponent(_cursor!)}')) as Map<String, dynamic>;
    });
    if (!mounted) return;
    setState(() {
      _error = err;
      if (r == null) return;
      final fresh = (r!['messages'] as List).cast<Map<String, dynamic>>();
      _messages.addAll(fresh);
      if (fresh.isNotEmpty) _cursor = fresh.last['cursor'] as String;
      _open = r!['open'] == true;
      _canPost = r!['canPost'] == true;
      _muted = r!['muted'] == true;
      _rules = r!['rules'] as String?;
    });
  }

  Future<void> _send() async {
    final body = _text.text.trim();
    if (body.isEmpty || _busy) return;
    setState(() { _busy = true; _error = null; });
    final err = await guarded(context, () => context.read<AppState>().api.call('POST', _path, {'body': body}));
    if (!mounted) return;
    setState(() { _busy = false; _error = err; });
    if (err == null) { _text.clear(); await _poll(); }
  }

  Future<void> _report(Map<String, dynamic> m) async {
    final t = Strings(context.read<AppState>().lang);
    final reason = await showDialog<String>(
      context: context,
      builder: (c) => SimpleDialog(title: Text(t('report')), children: [
        for (final r in ['abuse', 'spam', 'inappropriate']) SimpleDialogOption(onPressed: () => Navigator.pop(c, r), child: Text(t('r_$r'))),
      ]),
    );
    if (reason == null || !mounted) return;
    final err = await guarded(context, () => context.read<AppState>().api.call('POST', '/api/chat/messages/${m['id']}/report', {'reason': reason}));
    if (!mounted) return;
    _note(err ?? t('reported'));
  }

  Future<void> _block(Map<String, dynamic> m) async {
    final t = Strings(context.read<AppState>().lang);
    final err = await guarded(context, () => context.read<AppState>().api.call('POST', '/api/chat/blocks/${m['userId']}'));
    if (!mounted) return;
    if (err == null) setState(() => _blocked.add(m['userId'] as String));
    _note(err ?? t('blocked'));
  }

  void _note(String s) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(s)));

  @override
  Widget build(BuildContext context) {
    final s = context.read<AppState>();
    final t = Strings(s.lang);
    final me = s.me?['user']?['id'];
    final shown = _messages.where((m) => !_blocked.contains(m['userId'])).toList();
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(t('chat'), style: Theme.of(context).textTheme.titleMedium),
      if (_rules != null) Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: Text(_rules!, style: Theme.of(context).textTheme.bodySmall)),
      if (shown.isEmpty) Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Text(t('chatEmpty'))),
      for (final m in shown)
        ListTile(
          dense: true,
          contentPadding: EdgeInsets.zero,
          title: Text(m['authorName'] as String, style: const TextStyle(fontWeight: FontWeight.w600)),
          subtitle: Text(m['body'] as String),
          trailing: m['userId'] == me
              ? null
              : PopupMenuButton<String>(
                  tooltip: t('report'),
                  onSelected: (v) => v == 'report' ? _report(m) : _block(m),
                  itemBuilder: (_) => [PopupMenuItem(value: 'report', child: Text(t('report'))), PopupMenuItem(value: 'block', child: Text(t('blockUser')))],
                ),
        ),
      if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
      if (!_open) Text(t('chatClosed'))
      else if (!_canPost) Text(_muted ? t('chatReadOnly') : t('chatClosed'))
      else Row(children: [
        Expanded(child: TextField(controller: _text, maxLength: 500, decoration: InputDecoration(hintText: t('chatHint'), counterText: ''), onSubmitted: (_) => _send())),
        IconButton(tooltip: t('chatSend'), onPressed: _busy ? null : _send, icon: const Icon(Icons.send)),
      ]),
    ]);
  }
}
