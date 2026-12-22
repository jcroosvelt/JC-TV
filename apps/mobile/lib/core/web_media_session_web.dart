import 'dart:js_interop';
import 'radio_player.dart';

@JS('jcApp.setMedia')
external void _setMedia(JSString title, JSString artist, JSString state);
@JS('jcApp.mediaHandlers')
external void _handlers(JSFunction play, JSFunction pause, JSFunction stop);

/// Relie la radio à l'API Media Session : titre, état lecture/pause et boutons de l'écran de verrouillage. Au mieux : iOS peut suspendre
/// l'audio d'une application web installée dès que l'écran se verrouille (limite du système, pas de l'application).
void bindWebMediaSession(RadioController radio, {required String Function() album}) {
  try {
    _handlers(
      (() {
        final c = radio.current;
        if (c != null && !radio.isPlaying) radio.toggle(c);
      }).toJS,
      (() {
        final c = radio.current;
        if (c != null && radio.isPlaying) radio.toggle(c);
      }).toJS,
      (() => radio.stop()).toJS,
    );
    String last = '';
    radio.addListener(() {
      final c = radio.current;
      final state = c == null ? 'none' : (radio.isPlaying ? 'playing' : 'paused');
      final title = (c?['title'] as String?) ?? '';
      if ('$state|$title' == last) return;
      last = '$state|$title';
      _setMedia(title.toJS, album().toJS, state.toJS);
    });
  } catch (_) {/* navigateur sans Media Session : la radio joue quand même */}
}
