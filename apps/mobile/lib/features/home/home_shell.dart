import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../core/app_state.dart';
import '../../core/strings.dart';
import '../activities/activities_page.dart';
import '../bible/bible_page.dart';
import '../daily/prayer_page.dart';
import '../media/media_page.dart';
import '../member/member_pages.dart';
import '../../ui/curved_nav_bar.dart';
import 'home_page.dart';

class _Tab {
  final String key;
  final IconData icon;
  const _Tab(this.key, this.icon);
}

/// Navigation principale : 5 entrées maximum, filtrées selon les modules activés par l'église.
class HomeShell extends StatefulWidget {
  const HomeShell({super.key});
  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _index = 0;

  static const _all = <_Tab>[
    _Tab('home', Icons.home_rounded),
    _Tab('live', Icons.live_tv_rounded),
    _Tab('prayer', Icons.volunteer_activism_rounded),
    _Tab('activities', Icons.event_rounded),
    _Tab('profile', Icons.person_rounded),
  ];

  bool _enabled(_Tab t, Set<String> m) => switch (t.key) {
    'home' || 'profile' => true,
    'activities' => m.contains('events') || m.contains('groups'),
    'live' =>
      m.contains('live') || m.contains('radio') || m.contains('teachings'),
    _ => m.contains(t.key),
  };

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final t = Strings(s.lang);
    final tabs = _all.where((x) => _enabled(x, s.config.modules)).toList();
    final i = _index.clamp(0, tabs.length - 1);
    final current = tabs[i];
    void go(String key) {
      final k = tabs.indexWhere((x) => x.key == key);
      if (k >= 0) setState(() => _index = k);
    }

    return Scaffold(
      // L'accueil porte sa propre en-tête ; les autres onglets ont un titre simple.
      appBar: current.key == 'home'
          ? null
          : AppBar(
              title: Text(t(current.key)),
              actions: [
                if (s.config.modules.contains('bible'))
                  IconButton(
                    tooltip: t('bible'),
                    icon: const Icon(Icons.menu_book_outlined),
                    onPressed: () => Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => const BiblePage(),
                      ),
                    ),
                  ),
                if (s.config.languages.length > 1)
                  PopupMenuButton<String>(
                    tooltip: 'Langue',
                    icon: const Icon(Icons.language),
                    onSelected: s.setLang,
                    itemBuilder: (_) => [
                      for (final l in s.config.languages)
                        PopupMenuItem(value: l, child: Text(l.toUpperCase())),
                    ],
                  ),
              ],
            ),
      body: switch (current.key) {
        'home' => HomePage(onGoTab: go),
        'prayer' => const PrayerPage(),
        'activities' => const ActivitiesPage(),
        'live' => const MediaPage(),
        'profile' => const ProfilePage(),
        _ => Center(child: Text(t('comingSoon'))),
      },
      bottomNavigationBar: tabs.length < 2
          ? null
          : CurvedNavBar(
              items: [for (final x in tabs) NavEntry(t(x.key), x.icon)],
              index: i,
              onChanged: (v) => setState(() => _index = v),
            ),
    );
  }
}
