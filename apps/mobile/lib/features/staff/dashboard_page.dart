import 'package:file_selector/file_selector.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

import '../../core/app_state.dart';
import '../../core/strings.dart';
import 'broadcast_page.dart';

/// Vrai pour les membres de l'équipe (tout rôle autre que « fidèle »). Le serveur reste seul juge des droits de chaque action.
bool isStaff(Map<String, dynamic>? me) {
  final role = me?['role'];
  return role is String && role != 'member';
}

/// Le direct vidéo natif : Android seulement, réservé aux personnes autorisées à gérer les médias.
bool canBroadcast(Map<String, dynamic>? me) => !kIsWeb && ((me?['permissions'] as List?)?.contains('media.write') ?? false);

void openBroadcast(BuildContext context) => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const BroadcastPage()));

/// Ouvre la gestion de l'église : vue web intégrée sur Android ; dans l'application installée (web), même fenêtre.
Future<void> openDashboard(BuildContext context) async {
  final s = context.read<AppState>();
  final t = Strings(s.lang);
  final messenger = ScaffoldMessenger.of(context);
  if (kIsWeb) {
    try {
      await s.api.openWebSession();
      await launchUrl(s.api.dashboardEntry.resolve('/dashboard?app=1'), webOnlyWindowName: '_self');
    } catch (_) {
      messenger.showSnackBar(SnackBar(content: Text(t('mgmt_error'))));
    }
    return;
  }
  await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const DashboardPage()));
}

/// Le tableau de bord complet, dans l'application.
class DashboardPage extends StatefulWidget {
  const DashboardPage({super.key});
  @override
  State<DashboardPage> createState() => _DashboardPageState();
}

class _DashboardPageState extends State<DashboardPage> {
  late final WebViewController _web;
  int _progress = 0;
  bool _failed = false;

  Strings get _t => Strings(context.read<AppState>().lang);

  @override
  void initState() {
    super.initState();
    final api = context.read<AppState>().api;
    final home = api.dashboardEntry;
    _web = WebViewController(onPermissionRequest: _permission)
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setNavigationDelegate(NavigationDelegate(
        onProgress: (p) => mounted ? setState(() => _progress = p) : null,
        onWebResourceError: (e) {
          if ((e.isForMainFrame ?? false) && mounted) setState(() => _failed = true);
        },
        onNavigationRequest: (req) {
          final u = Uri.parse(req.url);
          // Hors de notre serveur (YouTube, etc.) : navigateur du téléphone, jamais dans la vue connectée.
          if (u.host != home.host || u.scheme != home.scheme) {
            if (req.isMainFrame) launchUrl(u, mode: LaunchMode.externalApplication);
            return NavigationDecision.prevent;
          }
          // Session expirée ou « retour à l'app » : on referme.
          if (u.path == '/login' || u.path.startsWith('/app')) {
            Navigator.of(context).maybePop();
            return NavigationDecision.prevent;
          }
          if (u.path == '/api/admin/payments/export') {
            _saveExport(u);
            return NavigationDecision.prevent;
          }
          return NavigationDecision.navigate;
        },
      ))
      ..setOnJavaScriptAlertDialog((r) async {
        await _dialog<void>(r.message, actions: (c) => [TextButton(onPressed: () => Navigator.pop(c), child: const Text('OK'))]);
      })
      ..setOnJavaScriptConfirmDialog((r) async =>
          await _dialog<bool>(r.message, actions: (c) => [
                TextButton(onPressed: () => Navigator.pop(c, false), child: Text(_t('cancel'))),
                FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('OK')),
              ]) ??
          false)
      ..setOnJavaScriptTextInputDialog((r) async {
        final input = TextEditingController(text: r.defaultText ?? '');
        final out = await _dialog<String>(r.message,
            field: input,
            actions: (c) => [
                  TextButton(onPressed: () => Navigator.pop(c), child: Text(_t('cancel'))),
                  FilledButton(onPressed: () => Navigator.pop(c, input.text), child: const Text('OK')),
                ]);
        // La page ne distingue pas « annuler » d'une saisie vide : on renvoie alors la valeur d'origine.
        return out ?? r.defaultText ?? '';
      });
    final platform = _web.platform;
    if (platform is AndroidWebViewController) {
      platform.setMediaPlaybackRequiresUserGesture(false);
      platform.setOnShowFileSelector(_pickFiles);
    }
    _web.loadRequest(home, headers: api.authHeaders);
  }

  Future<T?> _dialog<T>(String message, {TextEditingController? field, required List<Widget> Function(BuildContext) actions}) =>
      showDialog<T>(
        context: context,
        builder: (c) => AlertDialog(
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            Text(message),
            if (field != null) TextField(controller: field, autofocus: true),
          ]),
          actions: actions(c),
        ),
      );

  Future<void> _permission(WebViewPermissionRequest request) async {
    final onlyMic = request.types.every((x) => x == WebViewPermissionResourceType.microphone);
    if (onlyMic && (await Permission.microphone.request()).isGranted) {
      await request.grant();
    } else {
      await request.deny();
    }
  }

  Future<List<String>> _pickFiles(FileSelectorParams params) async {
    final accept = params.acceptTypes.join(',');
    final group = accept.contains('audio')
        ? const XTypeGroup(label: 'audio', mimeTypes: ['audio/*'])
        : (accept.contains('image') ? const XTypeGroup(label: 'image', mimeTypes: ['image/*']) : const XTypeGroup(label: 'fichiers'));
    final files = params.mode == FileSelectorMode.openMultiple
        ? await openFiles(acceptedTypeGroups: [group])
        : [?await openFile(acceptedTypeGroups: [group])];
    return [for (final f in files) Uri.file(f.path).toString()];
  }

  Future<void> _saveExport(Uri url) async {
    final api = context.read<AppState>().api;
    final messenger = ScaffoldMessenger.of(context);
    final t = _t;
    try {
      final bytes = Uint8List.fromList(await api.download(url));
      final saved = await const MethodChannel('jctv/save').invokeMethod<bool>('save', {'name': 'transactions.csv', 'bytes': bytes});
      if (saved == true) messenger.showSnackBar(SnackBar(content: Text(t('mgmt_saved'))));
    } catch (_) {
      messenger.showSnackBar(SnackBar(content: Text(t('mgmt_error'))));
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.watch<AppState>().lang);
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        final nav = Navigator.of(context);
        if (await _web.canGoBack()) {
          await _web.goBack();
        } else {
          nav.pop();
        }
      },
      child: Scaffold(
        appBar: AppBar(
          title: Text(t('mgmt')),
          leading: IconButton(icon: const Icon(Icons.close), onPressed: () => Navigator.of(context).pop()),
          actions: [
            if (canBroadcast(context.watch<AppState>().me))
              IconButton(icon: const Icon(Icons.videocam), tooltip: t('bc_button'), onPressed: () => openBroadcast(context)),
            IconButton(
              icon: const Icon(Icons.refresh),
              tooltip: t('retry'),
              onPressed: () {
                setState(() => _failed = false);
                final api = context.read<AppState>().api;
                _web.loadRequest(api.dashboardEntry, headers: api.authHeaders);
              },
            ),
          ],
          bottom: _progress < 100 ? PreferredSize(preferredSize: const Size.fromHeight(2), child: LinearProgressIndicator(value: _progress / 100, minHeight: 2)) : null,
        ),
        body: _failed ? Center(child: Padding(padding: const EdgeInsets.all(24), child: Text(t('mgmt_error'), textAlign: TextAlign.center))) : WebViewWidget(controller: _web),
      ),
    );
  }
}
