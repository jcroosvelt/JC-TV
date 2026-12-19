import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../../core/app_state.dart';
import '../../core/radio_player.dart';
import '../../core/strings.dart';

String _stateLabel(Strings t, RadioController r, Map<String, dynamic> item) {
  if (!r.isCurrent(item)) return t('radioListen');
  return switch (r.phase) {
    RadioPhase.loading => r.reconnecting ? t('radioReconnecting') : t('radioLoading'),
    RadioPhase.playing => t('radioPlaying'),
    RadioPhase.error => t('radioError'),
    _ => t('radioPaused'),
  };
}

/// Surface de lecture d'une radio : le son continue en arrière-plan (notification, écran verrouillé).
class RadioSurface extends StatelessWidget {
  final Map<String, dynamic> item;
  const RadioSurface({super.key, required this.item});
  @override
  Widget build(BuildContext context) {
    final t = Strings(context.read<AppState>().lang);
    final r = context.watch<RadioController>();
    final on = r.isCurrent(item) && r.isPlaying;
    return Column(children: [
      const Icon(Icons.radio_rounded, size: 72),
      const SizedBox(height: 8),
      Text(_stateLabel(t, r, item), style: Theme.of(context).textTheme.titleMedium),
      IconButton(
        iconSize: 56,
        tooltip: on ? t('radioPause') : t('radioListen'),
        icon: Icon(on ? Icons.pause_circle_filled_rounded : Icons.play_circle_filled_rounded),
        onPressed: () => r.toggle(item),
      ),
      if (r.isCurrent(item) && r.phase == RadioPhase.error && r.diagnostic != null) Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: SelectableText(r.diagnostic!, style: Theme.of(context).textTheme.bodySmall)),
      Text(t('radioBackgroundNote'), style: Theme.of(context).textTheme.bodySmall, textAlign: TextAlign.center),
    ]);
  }
}

/// Bouton radio de l'accueil : lance directement le premier flux publié.
class RadioCard extends StatelessWidget {
  const RadioCard({super.key});
  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final r = context.watch<RadioController>();
    final t = Strings(s.lang);
    final items = [for (final x in s.media) if (x['kind'] == 'radio') x];
    if (items.isEmpty) {
      // Le bouton radio est toujours visible ; tant qu'aucun flux n'est publié par l'église, il annonce « bientôt disponible ».
      final c = Theme.of(context).colorScheme;
      return Padding(
        padding: const EdgeInsets.only(bottom: 22),
        child: Card(
          child: ListTile(
            leading: Container(width: 44, height: 44, decoration: BoxDecoration(color: c.primaryContainer, borderRadius: BorderRadius.circular(14)), child: Icon(Icons.radio_rounded, color: c.onPrimaryContainer)),
            title: Text(t('radioSoon'), style: const TextStyle(fontWeight: FontWeight.w700)),
            subtitle: Text(t('radioSoonSub')),
            onTap: () => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(t('comingSoon')))),
          ),
        ),
      );
    }
    final item = r.current != null && items.any(r.isCurrent) ? r.current! : items.first;
    final on = r.isCurrent(item) && r.isPlaying;
    final c = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: 22),
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(children: [
            Container(
              width: 44, height: 44,
              decoration: BoxDecoration(color: c.primaryContainer, borderRadius: BorderRadius.circular(14)),
              child: Icon(Icons.radio_rounded, color: c.onPrimaryContainer),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(item['title'] as String, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700)),
                Text(_stateLabel(t, r, item), style: Theme.of(context).textTheme.bodySmall),
              ]),
            ),
            IconButton.filled(
              tooltip: on ? t('radioPause') : t('radioListen'),
              icon: Icon(on ? Icons.pause_rounded : Icons.play_arrow_rounded),
              onPressed: () => r.toggle(item),
            ),
          ]),
        ),
      ),
    );
  }
}

/// Barre de lecture visible sur tous les onglets tant qu'une radio est en cours ou en pause.
class RadioBar extends StatelessWidget {
  const RadioBar({super.key});
  @override
  Widget build(BuildContext context) {
    final r = context.watch<RadioController>();
    final item = r.current;
    if (item == null) return const SizedBox.shrink();
    final t = Strings(context.read<AppState>().lang);
    final c = Theme.of(context).colorScheme;
    return Material(
      color: c.primaryContainer,
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          child: Row(children: [
            Icon(Icons.radio_rounded, color: c.onPrimaryContainer),
            const SizedBox(width: 10),
            Expanded(child: Text('${item['title']} — ${_stateLabel(t, r, item)}', maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: c.onPrimaryContainer, fontWeight: FontWeight.w600))),
            IconButton(
              tooltip: r.isPlaying ? t('radioPause') : t('radioListen'),
              icon: Icon(r.isPlaying ? Icons.pause_rounded : Icons.play_arrow_rounded),
              onPressed: () => r.toggle(item),
            ),
            IconButton(tooltip: t('radioStop'), icon: const Icon(Icons.close_rounded), onPressed: r.stop),
          ]),
        ),
      ),
    );
  }
}
