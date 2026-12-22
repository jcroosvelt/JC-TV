import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../../core/app_state.dart';
import '../../core/strings.dart';
import '../../core/web_push.dart';

/// Accès au navigateur (remplaçable dans les tests : hors navigateur, WebPush ne fait rien).
class WebPushPort {
  const WebPushPort();
  Future<String> state() => WebPush.state();
  Future<String?> subscribe(String key) => WebPush.subscribe(key);
  Future<void> unsubscribe() => WebPush.unsubscribe();
  String? stored(String key) => WebPush.stored(key);
  void store(String key, String? value) => WebPush.store(key, value);
}

/// Interrupteur « Notifications sur cet appareil » de l'application web (profil). Affiché seulement dans un navigateur.
/// La clé publique est lue dès l'ouverture de l'écran : iOS n'accepte la demande d'autorisation que dans la foulée du toucher de l'utilisateur.
class WebNotificationsTile extends StatefulWidget {
  final WebPushPort port;
  const WebNotificationsTile({super.key, this.port = const WebPushPort()});
  @override
  State<WebNotificationsTile> createState() => _WebNotificationsTileState();
}

class _WebNotificationsTileState extends State<WebNotificationsTile> {
  static const _idKey = 'push_device';
  String _state = 'loading';   // + 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on' | 'not-configured'
  String? _key;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final api = context.read<AppState>().api;
    var st = await widget.port.state();
    if (st == 'off' || st == 'on') {
      try {
        final k = await api.call('GET', '/api/push/key') as Map<String, dynamic>;
        if (k['enabled'] == true) {
          _key = k['publicKey'] as String;
        } else {
          st = 'not-configured';
        }
      } catch (_) {
        st = 'unsupported';
      }
    }
    if (!mounted) return;
    setState(() => _state = st);
    if (st == 'on') await _register();   // garde l'appareil rattaché au membre connecté (appareil partagé, abonnement renouvelé)
  }

  Future<String?> _register([String? subscription]) async {
    final s = context.read<AppState>();
    final sub = subscription ?? await widget.port.subscribe(_key!);
    if (sub == null) return null;
    final d = await s.api.call('POST', '/api/me/devices', {'platform': 'web', 'token': sub, 'locale': s.lang}) as Map<String, dynamic>;
    widget.port.store(_idKey, d['id'] as String?);
    return sub;
  }

  Future<void> _toggle(bool on) async {
    if (_busy || _key == null) return;
    final api = context.read<AppState>().api;
    setState(() { _busy = true; _error = null; });
    try {
      if (on) {
        final sub = await _register();   // première opération asynchrone = la demande d'autorisation du navigateur (geste utilisateur)
        _state = sub == null ? await widget.port.state() : 'on';
      } else {
        final id = widget.port.stored(_idKey);
        if (id != null) { try { await api.call('DELETE', '/api/me/devices/$id'); } catch (_) {} }
        await widget.port.unsubscribe();
        widget.port.store(_idKey, null);
        _state = 'off';
      }
    } catch (_) {
      _error = 'error';
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.read<AppState>().lang);
    final cs = Theme.of(context).colorScheme;
    if (_state == 'loading') return const Padding(padding: EdgeInsets.all(8), child: LinearProgressIndicator());
    final msg = switch (_state) {
      'needs-install' => t('wn_install'),
      'denied' => t('wn_denied'),
      'unsupported' => t('wn_unsupported'),
      'not-configured' => t('wn_notconfigured'),
      _ => t('wn_help'),
    };
    final usable = _state == 'on' || _state == 'off';
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      SwitchListTile(
        contentPadding: EdgeInsets.zero,
        title: Text(t('wn_switch')),
        subtitle: Text(msg),
        value: _state == 'on',
        onChanged: usable && !_busy ? _toggle : null,
      ),
      if (_error != null) Text(t('networkError'), style: TextStyle(color: cs.error)),
    ]);
  }
}
