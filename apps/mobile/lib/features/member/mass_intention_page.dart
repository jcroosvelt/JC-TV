import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../../core/app_state.dart';
import '../../core/strings.dart';
import 'member_pages.dart' show guarded;

/// Intention de messe : type de messe, occasion, pour qui. Distincte des dons ; les options viennent de l'église (modifiables en administration).
class MassIntentionPage extends StatefulWidget {
  const MassIntentionPage({super.key});
  @override
  State<MassIntentionPage> createState() => _MassIntentionPageState();
}

class _MassIntentionPageState extends State<MassIntentionPage> {
  final _who = TextEditingController(), _details = TextEditingController();
  List<Map<String, dynamic>> _types = [], _circs = [], _mine = [];
  String? _typeId, _circId, _error;
  DateTime? _date;
  bool _busy = false, _loaded = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _who.dispose();
    _details.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final s = context.read<AppState>();
    final err = await guarded(context, () async {
      final o = await s.api.call('GET', '/api/mass-intentions/options') as Map<String, dynamic>;
      final m = await s.api.call('GET', '/api/mass-intentions') as List;
      if (!mounted) return;
      setState(() {
        _types = (o['types'] as List).cast<Map<String, dynamic>>();
        _circs = (o['circumstances'] as List).cast<Map<String, dynamic>>();
        _mine = m.cast<Map<String, dynamic>>();
        _loaded = true;
      });
    });
    if (mounted && err != null) setState(() => _error = err);
  }

  Future<void> _send() async {
    final t = Strings(context.read<AppState>().lang);
    if (_typeId == null) return setState(() => _error = t('massPickType'));
    if (_who.text.trim().isEmpty) return setState(() => _error = t('massWhoRequired'));
    setState(() {
      _busy = true;
      _error = null;
    });
    final s = context.read<AppState>();
    final err = await guarded(context, () => s.api.call('POST', '/api/mass-intentions', {
          'typeId': _typeId,
          'circumstanceId': _circId,
          'forWhom': _who.text.trim(),
          'details': _details.text.trim(),
          'preferredDate': _date?.toIso8601String().substring(0, 10),
        }));
    if (!mounted) return;
    setState(() {
      _busy = false;
      _error = err;
    });
    if (err == null) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(t('massSent'))));
      setState(() {
        _typeId = null;
        _circId = null;
        _date = null;
        _who.clear();
        _details.clear();
      });
      await _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.watch<AppState>().lang);
    final theme = Theme.of(context);
    Widget chips(List<Map<String, dynamic>> items, String? selected, void Function(String?) pick) => Wrap(spacing: 8, runSpacing: 4, children: [
          for (final o in items)
            ChoiceChip(
              label: Text(o['label'] as String),
              selected: selected == o['id'],
              onSelected: (on) => setState(() => pick(on ? o['id'] as String : null)),
            ),
        ]);
    return Scaffold(
      appBar: AppBar(title: Text(t('massTitle'))),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(padding: const EdgeInsets.all(16), children: [
          if (!_loaded && _error == null) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
          if (_loaded) ...[
            Text(t('massType'), style: theme.textTheme.titleMedium),
            const SizedBox(height: 8),
            chips(_types, _typeId, (v) => _typeId = v),
            const SizedBox(height: 20),
            Text(t('massWhen'), style: theme.textTheme.titleMedium),
            const SizedBox(height: 8),
            chips(_circs, _circId, (v) => _circId = v),
            const SizedBox(height: 20),
            TextField(controller: _who, maxLength: 300, decoration: InputDecoration(labelText: t('massForWhom'), border: const OutlineInputBorder())),
            const SizedBox(height: 8),
            TextField(controller: _details, maxLines: 3, maxLength: 2000, decoration: InputDecoration(labelText: t('massDetails'), border: const OutlineInputBorder())),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              icon: const Icon(Icons.event),
              label: Text(_date == null ? t('massDate') : '${t('massDate')} : ${_date!.day.toString().padLeft(2, '0')}/${_date!.month.toString().padLeft(2, '0')}/${_date!.year}'),
              onPressed: () async {
                final now = DateTime.now();
                final d = await showDatePicker(context: context, initialDate: _date ?? now, firstDate: now, lastDate: now.add(const Duration(days: 365)));
                if (d != null) setState(() => _date = d);
              },
            ),
            if (_date != null) Align(alignment: Alignment.centerLeft, child: TextButton(onPressed: () => setState(() => _date = null), child: Text(t('massNoDate')))),
          ],
          if (_error != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_error!, style: TextStyle(color: theme.colorScheme.error))),
          const SizedBox(height: 12),
          FilledButton(onPressed: _busy || !_loaded ? null : _send, child: Text(t('send'))),
          if (_mine.isNotEmpty) ...[
            const SizedBox(height: 28),
            Text(t('massMine'), style: theme.textTheme.titleLarge),
            const SizedBox(height: 8),
            for (final m in _mine)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${m['typeLabel']}${(m['circumstanceLabel'] as String).isEmpty ? '' : ' — ${m['circumstanceLabel']}'}', style: theme.textTheme.titleMedium),
                    Text('${t('massForWhomShort')} : ${m['forWhom']}'),
                    const SizedBox(height: 4),
                    Text([t(m['status'] == 'celebrated' ? 'ms_celebrated' : 's_${m['status']}'), if (m['scheduledDate'] != null) _fmt(m['scheduledDate'] as String)].join(' — '), style: theme.textTheme.bodySmall),
                    if ((m['response'] as String).isNotEmpty) Text('${t('response')} : ${m['response']}'),
                  ]),
                ),
              ),
          ],
        ]),
      ),
    );
  }

  String _fmt(String iso) => '${iso.substring(8, 10)}/${iso.substring(5, 7)}/${iso.substring(0, 4)}';
}
