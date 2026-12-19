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
  /// Dernière erreur technique du lecteur (code et message), pour le diagnostic affiché à l'utilisateur.
  String? get diagnostic => null;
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
  @override
  String? get diagnostic => null;
}

/// Lecture avec service de premier plan Android : continue écran éteint ou application fermée, commandes dans la notification.
class JustAudioBackend implements RadioBackend {
  AudioPlayer? _p;
  final _out = StreamController<RadioPhase>.broadcast();
  String? _diag;
  @override
  String? get diagnostic => _diag;

  /// À appeler une fois au démarrage (canal de notification). Sans effet utile hors Android/iOS.
  static Future<void> init({required String channelName}) => JustAudioBackground.init(
        androidNotificationChannelId: 'online.jcmultimedia.radio',
        androidNotificationChannelName: channelName,
        androidNotificationOngoing: true,
      );

  AudioPlayer _player() {
    // Plus de réserve audio que la valeur par défaut : un direct qui accuse un retard réseau passager ne saccade plus.
    final p = _p ??= AudioPlayer(
      audioLoadConfiguration: const AudioLoadConfiguration(
        androidLoadControl: AndroidLoadControl(
          minBufferDuration: Duration(seconds: 30),
          maxBufferDuration: Duration(seconds: 60),
          bufferForPlaybackDuration: Duration(seconds: 4),
          bufferForPlaybackAfterRebufferDuration: Duration(seconds: 10),
          prioritizeTimeOverSizeThresholds: true,
        ),
        darwinLoadControl: DarwinLoadControl(preferredForwardBufferDuration: Duration(seconds: 30)),
      ),
    );
    _errSub ??= p.errorStream.listen((e) => _diag = 'Erreur ${e.code} : ${e.message ?? ''}');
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
  StreamSubscription<PlayerException>? _errSub;

  @override
  Stream<RadioPhase> get phases => _out.stream;

  @override
  Future<void> start(Uri url, {required String id, required String title, required String album}) async {
    final p = _player();
    _diag = null;
    try {
      await p.setAudioSource(AudioSource.uri(url, tag: MediaItem(id: id, title: title, album: album)));
      unawaited(p.play());
    } catch (e) {
      _diag = 'Chargement impossible : $e';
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

  /// Reprise automatique : si le flux tombe (réseau, coupure du direct, erreur du lecteur) alors que l'utilisateur voulait écouter,
  /// on relance avec un délai croissant ; au bout de [maxRetries] échecs on s'arrête et on affiche l'erreur.
  static const maxRetries = 6;
  static const stallLimit = Duration(seconds: 25);
  bool reconnecting = false;
  int retries = 0;
  bool _want = false;
  Uri? _url;
  String _id = '', _title = '';
  Timer? _retryTimer, _stallTimer, _okTimer;
  String? get diagnostic => backend.diagnostic;

  RadioController({required this.backend, this.album = ''}) {
    _sub = backend.phases.listen(_onPhase);
  }

  void _onPhase(RadioPhase p) {
    if (p == RadioPhase.playing) {
      _stallTimer?.cancel(); _stallTimer = null;
      reconnecting = false;
      _okTimer ??= Timer(const Duration(seconds: 30), () { retries = 0; _okTimer = null; });   // flux stable : on repart de zéro
    } else {
      _okTimer?.cancel(); _okTimer = null;
    }
    if (_want && (p == RadioPhase.error || p == RadioPhase.idle)) {
      _recover();
      return;
    }
    if (_want && p == RadioPhase.loading) {
      _stallTimer ??= Timer(stallLimit, () { _stallTimer = null; if (_want) _recover(); });   // chargement qui n'aboutit pas
    }
    phase = p;
    if (p == RadioPhase.idle && !_want) current = null;
    notifyListeners();
  }

  void _recover() {
    _stallTimer?.cancel(); _stallTimer = null;
    if (_retryTimer != null) return;
    if (retries >= maxRetries) {
      _want = false; reconnecting = false; phase = RadioPhase.error; notifyListeners();
      return;
    }
    final delay = Duration(seconds: [1, 2, 4, 8, 15, 30][retries]);
    retries++;
    reconnecting = true; phase = RadioPhase.loading; notifyListeners();
    _retryTimer = Timer(delay, () async {
      _retryTimer = null;
      if (!_want || _url == null) return;
      await backend.start(_url!, id: _id, title: _title, album: album);
    });
  }

  void _cancelSupervision() {
    _retryTimer?.cancel(); _retryTimer = null;
    _stallTimer?.cancel(); _stallTimer = null;
    _okTimer?.cancel(); _okTimer = null;
    reconnecting = false;
  }

  bool isCurrent(Map<String, dynamic> item) => current?['id'] == item['id'];
  bool get isPlaying => phase == RadioPhase.playing || phase == RadioPhase.loading;

  /// Lance l'élément, ou met en pause / reprend s'il est déjà le flux courant.
  Future<void> toggle(Map<String, dynamic> item) async {
    if (isCurrent(item) && phase != RadioPhase.error) {
      if (isPlaying) {
        _want = false; _cancelSupervision();
        await backend.pause();
      } else {
        _want = true;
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
    _cancelSupervision(); retries = 0;
    _want = true; _url = url; _id = item['id'] as String; _title = item['title'] as String;
    notifyListeners();
    await backend.start(url, id: _id, title: _title, album: album);
  }

  Future<void> stop() async {
    _want = false; _cancelSupervision();
    await backend.stop();
    current = null;
    phase = RadioPhase.idle;
    notifyListeners();
  }

  @override
  void dispose() {
    _cancelSupervision();
    _sub?.cancel();
    super.dispose();
  }
}
