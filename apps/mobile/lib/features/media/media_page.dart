import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:video_player/video_player.dart';
import 'package:youtube_player_iframe/youtube_player_iframe.dart';
import 'live_chat.dart';
import '../../ui/offline_notice.dart';
import '../../core/app_state.dart';
import '../../core/radio_player.dart';
import '../../core/strings.dart';
import '../activities/activities_page.dart' show formatWhen;
import 'radio_widgets.dart';

/// Surface de lecture (remplaçable dans les tests : le lecteur natif n'existe pas hors appareil).
typedef MediaSurfaceBuilder = Widget Function(BuildContext context, Map<String, dynamic> item);
MediaSurfaceBuilder mediaSurfaceBuilder = (context, item) => item['kind'] == 'radio'
    ? RadioSurface(item: item)
    : youtubeVideoId(item['playbackUrl'] as String? ?? '') != null ? YoutubeSurface(item: item) : _NativeSurface(item: item);

/// Identifiant d'une vidéo YouTube dans l'adresse enregistrée par le serveur (watch?v=ID), sinon null.
String? youtubeVideoId(String url) {
  final u = Uri.tryParse(url);
  if (u == null || u.scheme != 'https' || !(u.host == 'www.youtube.com' || u.host == 'youtube.com')) return null;
  final id = u.queryParameters['v'];
  return id != null && RegExp(r'^[A-Za-z0-9_-]{11}$').hasMatch(id) ? id : null;
}

/// Lecteur intégré (direct ou replay) : commandes de la source masquées, commandes propres à l'app (lecture/pause, plein écran paysage).
class YoutubeSurface extends StatefulWidget {
  final Map<String, dynamic> item;
  const YoutubeSurface({super.key, required this.item});
  @override
  State<YoutubeSurface> createState() => _YoutubeSurfaceState();
}

YoutubePlayerController _newController(String id, {double start = 0, bool autoPlay = false}) => YoutubePlayerController.fromVideoId(
    videoId: id, autoPlay: autoPlay, startSeconds: start,
    params: const YoutubePlayerParams(showControls: false, showFullscreenButton: false, strictRelatedVideos: true, enableKeyboard: false));

/// Zone de lecture + commandes de l'app (toucher = lecture/pause ; bouton en bas à droite = plein écran / quitter le plein écran).
class _PlayerView extends StatelessWidget {
  final YoutubePlayerController controller;
  final bool fullscreen;
  final VoidCallback onFullscreen;
  const _PlayerView({required this.controller, required this.fullscreen, required this.onFullscreen});

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<YoutubePlayerValue>(
      stream: controller.stream,
      initialData: controller.value,
      builder: (_, snap) {
        final st = snap.data?.playerState;
        final playing = st == PlayerState.playing || st == PlayerState.buffering;
        return Stack(alignment: Alignment.center, children: [
          IgnorePointer(child: YoutubePlayer(controller: controller, aspectRatio: 16 / 9)),
          Positioned.fill(
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: () => playing ? controller.pauseVideo() : controller.playVideo(),
              child: AnimatedOpacity(
                opacity: playing ? 0 : 1,
                duration: const Duration(milliseconds: 200),
                child: const Center(child: CircleAvatar(radius: 32, backgroundColor: Colors.black54, child: Icon(Icons.play_arrow, size: 40, color: Colors.white))),
              ),
            ),
          ),
          Positioned(
            right: 4,
            bottom: 4,
            child: IconButton(
              tooltip: fullscreen ? 'Quitter le plein écran' : 'Plein écran',
              onPressed: onFullscreen,
              icon: Icon(fullscreen ? Icons.fullscreen_exit : Icons.fullscreen, color: Colors.white, size: 30, shadows: const [Shadow(blurRadius: 6, color: Colors.black87)]),
            ),
          ),
        ]);
      },
    );
  }
}

class _YoutubeSurfaceState extends State<YoutubeSurface> {
  late final YoutubePlayerController _c;
  late final String _id;
  @override
  void initState() {
    super.initState();
    _id = youtubeVideoId(widget.item['playbackUrl'] as String)!;
    _c = _newController(_id);
  }

  @override
  void dispose() {
    _c.close();
    super.dispose();
  }

  Future<void> _fullscreen() async {
    final playing = _c.value.playerState == PlayerState.playing;
    final start = await _c.currentTime;
    await _c.pauseVideo();
    if (!mounted) return;
    final back = await Navigator.of(context).push<double>(MaterialPageRoute(fullscreenDialog: true, builder: (_) => _FullscreenPlayer(id: _id, start: start, autoPlay: playing)));
    if (back != null) await _c.seekTo(seconds: back, allowSeekAhead: true);   // pour un replay : reprend où le plein écran s'est arrêté
  }

  @override
  Widget build(BuildContext context) => AspectRatio(aspectRatio: 16 / 9, child: _PlayerView(controller: _c, fullscreen: false, onFullscreen: _fullscreen));
}

/// Plein écran : paysage, barres système masquées ; à la sortie, retour à l'orientation libre.
class _FullscreenPlayer extends StatefulWidget {
  final String id;
  final double start;
  final bool autoPlay;
  const _FullscreenPlayer({required this.id, required this.start, required this.autoPlay});
  @override
  State<_FullscreenPlayer> createState() => _FullscreenPlayerState();
}

class _FullscreenPlayerState extends State<_FullscreenPlayer> {
  late final YoutubePlayerController _c = _newController(widget.id, start: widget.start, autoPlay: widget.autoPlay);
  @override
  void initState() {
    super.initState();
    SystemChrome.setPreferredOrientations([DeviceOrientation.landscapeLeft, DeviceOrientation.landscapeRight]);
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
  }

  Future<void> _close() async {
    final t = await _c.currentTime;
    if (mounted) Navigator.of(context).pop(t);
  }

  @override
  void dispose() {
    SystemChrome.setPreferredOrientations(DeviceOrientation.values);
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
    _c.close();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: false,
        onPopInvokedWithResult: (didPop, _) { if (!didPop) _close(); },
        child: Scaffold(backgroundColor: Colors.black, body: Center(child: AspectRatio(aspectRatio: 16 / 9, child: _PlayerView(controller: _c, fullscreen: true, onFullscreen: _close)))),
      );
}

class MediaPage extends StatefulWidget {
  const MediaPage({super.key});
  @override
  State<MediaPage> createState() => _MediaPageState();
}

class _MediaPageState extends State<MediaPage> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => context.read<AppState>().loadMedia());
  }

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final t = Strings(s.lang);
    final m = s.config.modules;
    List<Map<String, dynamic>> of(String kind) => [for (final x in s.media) if (x['kind'] == kind) x];
    final lives = m.contains('live') ? of('live') : <Map<String, dynamic>>[];
    final now = [for (final x in lives) if (x['liveStatus'] == 'live') x];
    final soon = [for (final x in lives) if (x['liveStatus'] == 'scheduled') x];
    final ended = [for (final x in lives) if (x['liveStatus'] == 'ended') x];
    final head = Theme.of(context).textTheme.headlineSmall;
    Widget section(String title, List<Map<String, dynamic>> items) => items.isEmpty
        ? const SizedBox.shrink()
        : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: head),
            const SizedBox(height: 8),
            for (final i in items) _MediaTile(item: i),
            const SizedBox(height: 16),
          ]);
    final nothing = s.media.isEmpty && !s.mediaOffline;
    return RefreshIndicator(
      onRefresh: s.loadMedia,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        if (s.mediaOffline) const OfflineNotice(section: 'media'),
        if (m.contains('live')) _LiveHero(item: now.isEmpty ? null : now.first, next: soon.isEmpty ? null : soon.first),
        if (nothing) Text(t('noMedia')),
        section(t('liveNow'), now.length > 1 ? now.sublist(1) : const []),
        section(t('upcoming'), soon),
        if (m.contains('radio')) section(t('radio'), of('radio')),
        if (m.contains('teachings')) section(t('teachings'), [...of('teaching'), ...ended]),
        if (!m.contains('teachings')) section(t('ended'), ended),
      ]),
    );
  }
}

/// En-tête de l'onglet Direct : le lecteur s'ouvre directement sur la célébration en cours.
class _LiveHero extends StatelessWidget {
  final Map<String, dynamic>? item;
  final Map<String, dynamic>? next;
  const _LiveHero({required this.item, required this.next});

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.read<AppState>().lang);
    final it = item;
    if (it == null) {
      final n = next;
      final when = n?['scheduledAt'] as String?;
      return Card(
        margin: const EdgeInsets.only(bottom: 16),
        child: AspectRatio(
          aspectRatio: 16 / 9,
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
              const Icon(Icons.live_tv_rounded, size: 40),
              const SizedBox(height: 8),
              Text(t('noLiveNow'), textAlign: TextAlign.center, style: Theme.of(context).textTheme.titleMedium),
              if (n != null) ...[
                const SizedBox(height: 4),
                Text([n['title'] as String, if (when != null) formatWhen(when)].join(' — '), textAlign: TextAlign.center),
              ],
            ]),
          ),
        ),
      );
    }
    final speaker = it['speaker'] as String? ?? '';
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        KeyedSubtree(key: ValueKey(it['id']), child: mediaSurfaceBuilder(context, it)),
        const SizedBox(height: 8),
        Text(it['title'] as String, style: Theme.of(context).textTheme.titleLarge),
        if (speaker.isNotEmpty) Text(speaker),
        const Divider(height: 32),
        LiveChat(mediaId: it['id'] as String),
      ]),
    );
  }
}

class _MediaTile extends StatelessWidget {
  final Map<String, dynamic> item;
  const _MediaTile({required this.item});

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.read<AppState>().lang);
    final live = item['liveStatus'] == 'live';
    final scheduled = item['scheduledAt'] as String?;
    final speaker = item['speaker'] as String? ?? '';
    final sub = [
      if (speaker.isNotEmpty) speaker,
      if (item['liveStatus'] == 'scheduled' && scheduled != null) formatWhen(scheduled),
    ].join(' — ');
    return Card(
      child: ListTile(
        leading: Icon(item['mediaType'] == 'audio' ? Icons.headphones_outlined : (live ? Icons.sensors : Icons.play_circle_outline),
            color: live ? Theme.of(context).colorScheme.error : null),
        title: Text(item['title'] as String),
        subtitle: sub.isEmpty ? null : Text(sub),
        trailing: item['kind'] == 'radio'
            ? Consumer<RadioController>(
                builder: (_, r, _) => IconButton(
                  tooltip: r.isCurrent(item) && r.isPlaying ? t('radioPause') : t('radioListen'),
                  icon: Icon(r.isCurrent(item) && r.isPlaying ? Icons.pause_circle_filled_rounded : Icons.play_circle_filled_rounded),
                  onPressed: () => r.toggle(item),
                ),
              )
            : live ? Text(t('liveNow'), style: TextStyle(color: Theme.of(context).colorScheme.error, fontWeight: FontWeight.bold)) : null,
        onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => PlayerPage(item: item))),
      ),
    );
  }
}

class PlayerPage extends StatelessWidget {
  final Map<String, dynamic> item;
  const PlayerPage({super.key, required this.item});

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.read<AppState>().lang);
    String v(String k) => item[k] as String? ?? '';
    return Scaffold(
      appBar: AppBar(title: Text(v('title'))),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        mediaSurfaceBuilder(context, item),
        const SizedBox(height: 16),
        if (v('speaker').isNotEmpty) Text('${t('speakerLabel')} : ${v('speaker')}'),
        if (v('description').isNotEmpty) ...[const SizedBox(height: 8), Text(v('description'))],
        const SizedBox(height: 16),
        Text('${t('rightsLabel')} : ${v('rights')}', style: Theme.of(context).textTheme.bodySmall),
        if (item['kind'] == 'live' && item['liveStatus'] == 'live') ...[const Divider(height: 32), LiveChat(mediaId: item['id'] as String)],
      ]),
    );
  }
}

class _NativeSurface extends StatefulWidget {
  final Map<String, dynamic> item;
  const _NativeSurface({required this.item});
  @override
  State<_NativeSurface> createState() => _NativeSurfaceState();
}

class _NativeSurfaceState extends State<_NativeSurface> {
  late final VideoPlayerController _c;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    _c = VideoPlayerController.networkUrl(Uri.parse(widget.item['playbackUrl'] as String));
    _c.initialize().then((_) {
      if (mounted) {
        setState(() {});
        _c.play();
      }
    }).catchError((Object _) {
      if (mounted) setState(() => _failed = true);
    });
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.read<AppState>().lang);
    if (_failed) return Padding(padding: const EdgeInsets.all(24), child: Text(t('playbackError')));
    if (!_c.value.isInitialized) return const AspectRatio(aspectRatio: 16 / 9, child: Center(child: CircularProgressIndicator()));
    final audio = widget.item['mediaType'] == 'audio';
    return Column(children: [
      if (audio) const Icon(Icons.headphones_outlined, size: 72) else AspectRatio(aspectRatio: _c.value.aspectRatio, child: VideoPlayer(_c)),
      VideoProgressIndicator(_c, allowScrubbing: true),
      ValueListenableBuilder<VideoPlayerValue>(
        valueListenable: _c,
        builder: (_, v, _) => IconButton(
          iconSize: 40,
          tooltip: t('play'),
          icon: Icon(v.isPlaying ? Icons.pause_circle_outline : Icons.play_circle_outline),
          onPressed: () => v.isPlaying ? _c.pause() : _c.play(),
        ),
      ),
    ]);
  }
}
