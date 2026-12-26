import 'dart:async';

import 'package:apivideo_live_stream/apivideo_live_stream.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:provider/provider.dart';

import '../../core/api_client.dart';
import '../../core/app_state.dart';
import '../../core/strings.dart';
import 'broadcast_session.dart';

const _device = MethodChannel('jctv/save');

/// Format de l'image envoyée : la caméra suit l'orientation du téléphone, qu'on verrouille pendant toute la diffusion.
enum BroadcastFormat { landscape, portrait }

/// Direct vidéo depuis le téléphone : caméra → RTMPS (Cloudflare Stream) → les fidèles regardent dans l'app.
class BroadcastPage extends StatefulWidget {
  const BroadcastPage({super.key});
  @override
  State<BroadcastPage> createState() => _BroadcastPageState();
}

enum _Step { loading, unavailable, setup, camera }

class _BroadcastPageState extends State<BroadcastPage> with WidgetsBindingObserver {
  late final BroadcastSession _session = BroadcastSession(context.read<AppState>().api);
  final _title = TextEditingController();
  ApiVideoLiveStreamController? _camera;
  _Step _step = _Step.loading;
  BroadcastFormat _format = BroadcastFormat.landscape;
  bool _busy = false, _onAir = false, _muted = false;
  // Vrai quand c'est nous qui arrêtons l'envoi : la « déconnexion » signalée ensuite n'est pas une coupure.
  bool _stopping = false;
  String? _message;

  Strings get _t => Strings(context.read<AppState>().lang);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _check();
  }

  Future<void> _check() async {
    try {
      final ok = await _session.configured();
      if (!mounted) return;
      _title.text = _t('bc_default_title');
      setState(() => _step = ok ? _Step.setup : _Step.unavailable);
    } catch (e) {
      if (mounted) setState(() { _step = _Step.unavailable; _message = _describe(e); });
    }
  }

  String _describe(Object e) => e is ApiException && e.status != null ? e.message : _t('bc_error');

  Future<void> _openCamera() async {
    setState(() { _busy = true; _message = null; });
    try {
      // La radio de l'app ne doit pas repasser dans le micro.
      await context.read<AppState>().radio.stop();
      final grants = await [Permission.camera, Permission.microphone].request();
      if (grants.values.any((g) => !g.isGranted)) {
        setState(() => _message = _t('bc_permissions'));
        return;
      }
      await SystemChrome.setPreferredOrientations(_format == BroadcastFormat.portrait
          ? [DeviceOrientation.portraitUp]
          : [DeviceOrientation.landscapeLeft]);
      await SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
      // Laisse le téléphone tourner avant d'ouvrir la caméra : la taille de l'image en dépend.
      await Future<void>.delayed(const Duration(milliseconds: 600));
      final camera = ApiVideoLiveStreamController(
        initialVideoConfig: VideoConfig(bitrate: 2000000, resolution: Resolution.RESOLUTION_720, fps: 30),
        initialAudioConfig: AudioConfig(),
        onConnectionSuccess: _connected,
        onConnectionFailed: (_) => _lost(),
        onDisconnection: _lost,
        onError: (_) => _lost(),
      );
      await camera.initialize();
      if (!mounted) {
        await camera.dispose();
        return;
      }
      setState(() { _camera = camera; _step = _Step.camera; });
    } catch (_) {
      if (mounted) setState(() => _message = _t('bc_camera_error'));
      await _releaseScreen();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _start() async {
    setState(() { _busy = true; _message = null; _stopping = false; });
    try {
      final ingest = await _session.prepare(_title.text.trim().isEmpty ? _t('bc_default_title') : _title.text.trim(), _t('bc_rights'));
      await _camera!.startStreaming(streamKey: ingest.streamKey, url: ingest.url);
      // La suite arrive par _connected (ou _lost).
    } catch (e) {
      await _session.abandon();
      if (mounted) setState(() { _busy = false; _message = _describe(e); });
    }
  }

  /// Connexion établie : c'est seulement maintenant que les fidèles sont prévenus.
  Future<void> _connected() async {
    try {
      await _session.goLive();
      await _device.invokeMethod<void>('keepScreenOn', {'on': true});
      if (mounted) setState(() { _onAir = true; _busy = false; _message = null; });
    } catch (e) {
      _stopping = true;
      await _camera?.stopStreaming();
      await _session.abandon();
      if (mounted) setState(() { _busy = false; _message = _describe(e); });
    }
  }

  Future<void> _lost() async {
    if (_stopping || !mounted) return;
    // Coupure : on ne clôture pas le direct tout seul, la personne peut reprendre.
    if (!_session.live) await _session.abandon();
    if (mounted) setState(() { _onAir = false; _busy = false; _message = _t(_session.live ? 'bc_interrupted' : 'bc_refused'); });
  }

  Future<void> _resume() async {
    setState(() { _busy = true; _message = null; _stopping = false; });
    try {
      final ingest = _session.ingest!;
      await _camera!.startStreaming(streamKey: ingest.streamKey, url: ingest.url);
    } catch (e) {
      if (mounted) setState(() { _busy = false; _message = _describe(e); });
    }
  }

  Future<void> _end() async {
    setState(() { _busy = true; _stopping = true; });
    try {
      await _camera?.stopStreaming();
    } catch (_) {/* déjà arrêté */}
    try {
      await _session.end();
      await _device.invokeMethod<void>('keepScreenOn', {'on': false});
      if (mounted) setState(() { _onAir = false; _busy = false; _message = _t('bc_ended'); });
    } catch (e) {
      if (mounted) setState(() { _onAir = false; _busy = false; _message = _t('bc_end_failed'); });
    }
  }

  Future<bool> _confirmLeave() async {
    if (!_session.live) return true;
    final leave = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        content: Text(_t('bc_leave')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: Text(_t('cancel'))),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(_t('bc_stop'))),
        ],
      ),
    );
    if (leave != true) return false;
    await _end();
    return true;
  }

  Future<void> _close() async {
    if (_busy) return;
    final nav = Navigator.of(context);
    if (await _confirmLeave()) nav.pop();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Android coupe la caméra dès que l'app passe à l'arrière-plan : on arrête proprement l'envoi.
    if (state == AppLifecycleState.paused && _onAir) {
      _stopping = true;
      _camera?.stopStreaming();
      setState(() { _onAir = false; _message = _t('bc_interrupted'); });
    } else if (state == AppLifecycleState.resumed && _step == _Step.camera) {
      _camera?.startPreview();
    }
  }

  Future<void> _releaseScreen() async {
    await SystemChrome.setPreferredOrientations(DeviceOrientation.values);
    await SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    unawaited(_camera?.dispose() ?? Future<void>.value());
    unawaited(_device.invokeMethod<void>('keepScreenOn', {'on': false}).catchError((Object _) {}));
    unawaited(_releaseScreen());
    _title.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.watch<AppState>().lang);
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) { if (!didPop) _close(); },
      child: _step == _Step.camera ? _cameraView(t) : Scaffold(
        appBar: AppBar(title: Text(t('bc_title'))),
        body: switch (_step) {
          _Step.loading => const Center(child: CircularProgressIndicator()),
          _Step.unavailable => Padding(padding: const EdgeInsets.all(24), child: Text(_message ?? t('bc_unavailable'))),
          _ => _setupView(t),
        },
      ),
    );
  }

  Widget _setupView(Strings t) => ListView(padding: const EdgeInsets.all(20), children: [
        TextField(controller: _title, maxLength: 200, decoration: InputDecoration(labelText: t('bc_name'), border: const OutlineInputBorder())),
        const SizedBox(height: 12),
        Text(t('bc_format'), style: Theme.of(context).textTheme.titleSmall),
        const SizedBox(height: 8),
        SegmentedButton<BroadcastFormat>(
          segments: [
            ButtonSegment(value: BroadcastFormat.landscape, icon: const Icon(Icons.stay_current_landscape), label: Text(t('bc_landscape'))),
            ButtonSegment(value: BroadcastFormat.portrait, icon: const Icon(Icons.stay_current_portrait), label: Text(t('bc_portrait'))),
          ],
          selected: {_format},
          onSelectionChanged: (s) => setState(() => _format = s.first),
        ),
        const SizedBox(height: 16),
        Text(t('bc_note')),
        if (_message != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_message!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
        const SizedBox(height: 20),
        FilledButton.icon(onPressed: _busy ? null : _openCamera, icon: const Icon(Icons.videocam), label: Text(t('bc_open'))),
      ]);

  Widget _cameraView(Strings t) => Scaffold(
        backgroundColor: Colors.black,
        body: Stack(children: [
          Positioned.fill(child: ApiVideoCameraPreview(controller: _camera!, fit: BoxFit.contain)),
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(children: [
                Row(children: [
                  IconButton.filledTonal(onPressed: _close, icon: const Icon(Icons.close), tooltip: t('close')),
                  const Spacer(),
                  if (_onAir) Chip(backgroundColor: Colors.red, label: Text(t('bc_on_air'), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold))),
                ]),
                const Spacer(),
                if (_message != null)
                  Container(
                    padding: const EdgeInsets.all(10),
                    margin: const EdgeInsets.only(bottom: 10),
                    decoration: BoxDecoration(color: Colors.black87, borderRadius: BorderRadius.circular(10)),
                    child: Text(_message!, style: const TextStyle(color: Colors.white)),
                  ),
                Row(mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: [
                  IconButton.filledTonal(onPressed: () => _camera!.switchCamera(), icon: const Icon(Icons.cameraswitch), tooltip: t('bc_flip')),
                  if (!_session.live)
                    FilledButton.icon(onPressed: _busy ? null : _start, icon: const Icon(Icons.sensors), label: Text(t('bc_start')))
                  else ...[
                    if (!_onAir) FilledButton.icon(onPressed: _busy ? null : _resume, icon: const Icon(Icons.refresh), label: Text(t('bc_resume'))),
                    FilledButton.icon(
                        style: FilledButton.styleFrom(backgroundColor: Colors.red, foregroundColor: Colors.white),
                        onPressed: _busy ? null : _end,
                        icon: const Icon(Icons.stop),
                        label: Text(t('bc_stop'))),
                  ],
                  IconButton.filledTonal(
                    onPressed: () async {
                      await _camera!.setIsMuted(!_muted);
                      if (mounted) setState(() => _muted = !_muted);
                    },
                    icon: Icon(_muted ? Icons.mic_off : Icons.mic),
                    tooltip: t('bc_mute'),
                  ),
                ]),
              ]),
            ),
          ),
        ]),
      );
}
