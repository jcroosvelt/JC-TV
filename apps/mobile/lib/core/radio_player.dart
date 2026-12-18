import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:just_audio/just_audio.dart';
import 'package:just_audio_background/just_audio_background.dart';

enum RadioPhase { idle, loading, playing, paused, error }

/// Moteur audio (remplaçable dans les tests : le lecteur natif n'existe pas hors appareil).
abstract class RadioBackend {
  Stream<RadioPhase> get phases;
  Future<void> start(Uri url, {required String id, required String title, required String album});
  Future<void> pause();
  Future<void> resume();
  Future<void> stop();
}

/// Moteur muet (par défaut, tests) : ne joue rien.
class NoopRadioBackend implements RadioBackend {
  @override
  Stream<RadioPhase> get phases => const Stream.empty();
  @override
  Future<void> start(Uri url, {required String id, required String title, required String album}) async {}
  @override
  Future<void> pause() async {}
  @override
  Future<void> resume() async {}
  @override
  Future<void> stop() async {}
}

/// Lecture avec service de premier plan Android : continue écran éteint ou application fermée, commandes dans la notification.
class JustAudioBackend implements RadioBackend {
  AudioPlayer? _p;
  final _out = StreamController<RadioPhase>.broadcast();

  /// À appeler une fois au démarrage (canal de notification). Sans effet utile hors Android/iOS.
  static Future<void> init({required String channelName}) => JustAudioBackground.init(
        androidNotificationChannelId: 'online.jcmultimedia.radio',
        androidNotificationChannelName: channelName,
        androidNotificationOngoing: true,
      );

  AudioPlayer _player() {
    final p = _p ??= AudioPlayer();
    _sub ??= p.playerStateStream.listen((s) {
        final ps = s.processingState;
        if (ps == ProcessingState.loading || ps == ProcessingState.buffering) {
          _out.add(RadioPhase.loading);
        } else if (ps == ProcessingState.idle) {
          _out.add(RadioPhase.idle);
        } else if (ps == ProcessingState.completed) {
          _out.add(RadioPhase.paused);
        } else {
          _out.add(s.playing ? RadioPhase.playing : RadioPhase.paused);
        }
    }, onError: (Object _) => _out.add(RadioPhase.error));
    return p;
  }

  StreamSubscription<PlayerState>? _sub;

  @override
  Stream<RadioPhase> get phases => _out.stream;

  @override
  Future<void> start(Uri url, {required String id, required String title, required String album}) async {
    final p = _player();
    try {
      await p.setAudioSource(AudioSource.uri(url, tag: MediaItem(id: id, title: title, album: album)));
      unawaited(p.play());
    } catch (_) {
      _out.add(RadioPhase.error);
    }
  }

  @override
  Future<void> pause() async => _p?.pause();
  @override
  Future<void> resume() async => _p?.play();
  @override
  Future<void> stop() async {
    await _p?.stop();
    _out.add(RadioPhase.idle);
  }
}

/// État de la radio pour l'interface : un seul flux à la fois, partagé par tout l'écran (accueil, onglet Direct, barre de lecture).
class RadioController extends ChangeNotifier {
  final RadioBackend backend;
  final String album; // nom de l'église, affiché dans la notification
  Map<String, dynamic>? current;
  RadioPhase phase = RadioPhase.idle;
  StreamSubscription<RadioPhase>? _sub;

  RadioController({required this.backend, this.album = ''}) {
    _sub = backend.phases.listen((p) {
      phase = p;
      if (p == RadioPhase.idle) current = null;
      notifyListeners();
    });
  }

  bool isCurrent(Map<String, dynamic> item) => current?['id'] == item['id'];
  bool get isPlaying => phase == RadioPhase.playing || phase == RadioPhase.loading;

  /// Lance l'élément, ou met en pause / reprend s'il est déjà le flux courant.
  Future<void> toggle(Map<String, dynamic> item) async {
    if (isCurrent(item) && phase != RadioPhase.error) {
      if (isPlaying) {
        await backend.pause();
      } else {
        await backend.resume();
      }
      return;
    }
    final url = Uri.tryParse(item['playbackUrl'] as String? ?? '');
    if (url == null || url.scheme != 'https') {
      current = item;
      phase = RadioPhase.error;
      notifyListeners();
      return;
    }
    current = item;
    phase = RadioPhase.loading;
    notifyListeners();
    await backend.start(url, id: item['id'] as String, title: item['title'] as String, album: album);
  }

  Future<void> stop() async {
    await backend.stop();
    current = null;
    phase = RadioPhase.idle;
    notifyListeners();
  }

  @override
  void dispose() {
    _sub?.cancel();
    super.dispose();
  }
}
