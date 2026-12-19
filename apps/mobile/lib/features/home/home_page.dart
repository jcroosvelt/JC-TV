import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../../ui/offline_notice.dart';
import '../../core/app_state.dart';
import '../../core/strings.dart';
import '../../ui/palette.dart';
import '../bible/bible_page.dart';
import '../daily/prayer_page.dart';
import '../member/member_pages.dart';
import '../shop/shop_pages.dart';
import '../media/radio_widgets.dart';
import '../daily/reading_section.dart';
import '../notifications/notifications_page.dart';

/// Accueil : salutation, direct en cours, accès rapides, prochain rendez-vous, lecture du jour et annonces.
class HomePage extends StatefulWidget {
  /// Demande au parent d'ouvrir un onglet (live, prayer, activities).
  final void Function(String tab) onGoTab;
  const HomePage({super.key, required this.onGoTab});
  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final s = context.read<AppState>();
      s.loadAnnouncements();
      final m = s.config.modules;
      if (m.contains('reading') && s.daily == null) {
        s.loadDaily();
      }
      if ((m.contains('live') || m.contains('radio')) && s.media.isEmpty) {
        s.loadMedia();
      }
      if ((m.contains('events') || m.contains('groups')) && s.events.isEmpty) {
        s.loadActivities();
      }
    });
  }

  Future<void> _refresh() async {
    final s = context.read<AppState>();
    final m = s.config.modules;
    await Future.wait([
      s.loadAnnouncements(),
      if (m.contains('live')) s.loadMedia(),
      if (m.contains('events') || m.contains('groups')) s.loadActivities(),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final t = Strings(s.lang);
    final p = Palette.of(context);
    final th = Theme.of(context).textTheme;
    final m = s.config.modules;
    final fullName = ((s.me?['user'] as Map?)?['displayName'] as String?) ?? '';
    final first = fullName.trim().split(RegExp(r'\s+')).first;
    final live = s.media
        .where((x) => x['kind'] == 'live' && x['liveStatus'] == 'live')
        .toList();
    final upcoming =
        (s.events
            .where(
              (e) =>
                  e['status'] == 'published' &&
                  DateTime.tryParse(e['startsAt'] as String? ?? '')
                          ?.isAfter(DateTime.now()) ==
                      true,
            )
            .toList()
          ..sort(
            (a, b) =>
                (a['startsAt'] as String).compareTo(b['startsAt'] as String),
          ));

    void open(Widget page) =>
        Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => page));
    // Raccourcis vers ce qui n'est PAS déjà dans la barre du bas (Accueil, Direct, Bible, Activités, Profil).
    // Tous les raccourcis convenus sont toujours visibles ; si le module n'est pas encore activé par l'église, un message « bientôt disponible » s'affiche.
    void soon() => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(t('comingSoon'))));
    VoidCallback go(String module, Widget Function() page) => m.contains(module) ? () => open(page()) : soon;
    final tiles = <(String, IconData, VoidCallback)>[
      (t('bible'), Icons.menu_book_rounded, go('bible', () => const BiblePage())),
      (t('prayer'), Icons.volunteer_activism_rounded, go('prayer', () => const PrayerPage())),
      (t('donate'), Icons.volunteer_activism_outlined, go('donations', () => const DonatePage())),
      (t('f_intention_messe'), Icons.church_rounded, go('donations', () => const DonatePage(fund: 'intention_messe'))),
      (t('tileIntentions'), Icons.favorite_rounded, go('requests', () => const PrayerRequestPage())),
      (t('tilePastoral'), Icons.support_agent_rounded, go('pastoral', () => const PastoralRequestPage())),
      (t('shop'), Icons.storefront_rounded, go('shop', () => const ShopPage())),
    ];

    return RefreshIndicator(
      onRefresh: _refresh,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
        children: [
          SafeArea(
            bottom: false,
            child: Row(
              children: [
                const _ChurchLogo(),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        s.config.shortName ?? s.config.name,
                        style: th.labelLarge?.copyWith(
                          color: p.muted,
                          letterSpacing: 0.4,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        first.isEmpty
                            ? t('greeting')
                            : '${t('greeting')}, $first',
                        style: th.headlineMedium?.copyWith(
                          fontWeight: FontWeight.w800,
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ],
                  ),
                ),
                if (s.config.languages.length > 1)
                  PopupMenuButton<String>(
                    tooltip: 'Langue',
                    icon: const Icon(Icons.language),
                    onSelected: s.setLang,
                    itemBuilder: (_) => [for (final l in s.config.languages) PopupMenuItem(value: l, child: Text(l.toUpperCase()))],
                  ),
                IconButton.filledTonal(
                  tooltip: t('notifications'),
                  icon: const Icon(Icons.notifications_none_rounded),
                  onPressed: () => Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => const NotificationsPage(),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                CircleAvatar(
                  radius: 22,
                  backgroundColor: p.primary,
                  child: Text(
                    first.isEmpty ? '·' : first.characters.first.toUpperCase(),
                    style: const TextStyle(
                      color: Colors.white,
                      fontWeight: FontWeight.w700,
                      fontSize: 18,
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 20),
          if (live.isNotEmpty) _LiveBanner(item: live.first, onWatch: () => widget.onGoTab('live')),
          if (tiles.isNotEmpty) ...[
            Text(
              t('quickAccess'),
              style: th.titleMedium?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 12),
            LayoutBuilder(builder: (context, c) {
              const gap = 10.0;
              final w = (c.maxWidth - gap * 3) / 4;
              return Wrap(spacing: gap, runSpacing: gap, children: [
                for (var i = 0; i < tiles.length; i++)
                  SizedBox(
                    width: w,
                    child: _Tile(label: tiles[i].$1, icon: tiles[i].$2, colors: p.tiles[i % 4], onTap: tiles[i].$3),
                  ),
              ]);
            }),
            const SizedBox(height: 22),
          ],
          if (m.contains('radio')) const RadioCard(),
          if (upcoming.isNotEmpty) ...[
            _SectionTitle(
              t('nextEvent'),
              (m.contains('events')) ? t('seeAll') : null,
              () => widget.onGoTab('activities'),
            ),
            _EventCard(event: upcoming.first),
            const SizedBox(height: 10),
          ],
          if (m.contains('reading')) ...[
            ReadingSection(compact: true, onOpen: () => widget.onGoTab('readings')),
            const SizedBox(height: 10),
          ],
          if (m.contains('prayer')) ...[
            const PrayerSection(),
            const SizedBox(height: 10),
          ],
          Text(
            t('announcements'),
            style: th.titleMedium?.copyWith(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 12),
          if (s.announcementsOffline) const OfflineNotice(section: 'announcements'),
          if (s.announcements.isEmpty && !s.announcementsOffline)
            Text(t('noAnnouncements'), style: TextStyle(color: p.muted)),
          for (final a in s.announcements) _AnnouncementCard(a: a),
        ],
      ),
    );
  }
}

class _SectionTitle extends StatelessWidget {
  final String title;
  final String? action;
  final VoidCallback onAction;
  const _SectionTitle(this.title, this.action, this.onAction);
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 10),
    child: Row(
      children: [
        Expanded(
          child: Text(
            title,
            style: Theme.of(context).textTheme.titleMedium
                ?.copyWith(fontWeight: FontWeight.w700),
          ),
        ),
        if (action != null)
          TextButton(onPressed: onAction, child: Text(action!)),
      ],
    ),
  );
}

class _Tile extends StatelessWidget {
  final String label;
  final IconData icon;
  final (Color, Color) colors;
  final VoidCallback onTap;
  const _Tile({
    required this.label,
    required this.icon,
    required this.colors,
    required this.onTap,
  });
  @override
  Widget build(BuildContext context) => Tooltip(
    message: label,
    child: InkWell(
      borderRadius: BorderRadius.circular(20),
      onTap: onTap,
      child: Ink(
        padding: const EdgeInsets.fromLTRB(4, 14, 4, 12),
        decoration: BoxDecoration(
          color: colors.$1,
          borderRadius: BorderRadius.circular(20),
        ),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 66),
          child: Column(
          children: [
            Icon(icon, color: colors.$2, size: 28),
            const SizedBox(height: 8),
            Text(
              label,
              maxLines: 2,
              textAlign: TextAlign.center,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: colors.$2,
                fontWeight: FontWeight.w700,
                fontSize: 12.5,
              ),
            ),
          ],
        ),
        ),
      ),
    ),
  );
}

class _LiveBanner extends StatelessWidget {
  final Map<String, dynamic> item;
  final VoidCallback onWatch;
  const _LiveBanner({required this.item, required this.onWatch});
  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final t = Strings(context.read<AppState>().lang);
    return Container(
      margin: const EdgeInsets.only(bottom: 22),
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(24),
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: p.gradient,
        ),
        boxShadow: [
          BoxShadow(
            color: p.primary.withValues(alpha: 0.28),
            blurRadius: 18,
            offset: const Offset(0, 8),
          ),
        ],
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      width: 9,
                      height: 9,
                      decoration: const BoxDecoration(
                        color: Color(0xFFFF5A5F),
                        shape: BoxShape.circle,
                      ),
                    ),
                    const SizedBox(width: 8),
                    Flexible(
                      child: Text(
                      t('liveBanner').toUpperCase(),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: Colors.white70,
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 0.8,
                      ),
                    ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  item['title'] as String,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 20,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 12),
          FilledButton(
            style: FilledButton.styleFrom(
              minimumSize: const Size(0, 44),
              backgroundColor: Colors.white,
              foregroundColor: p.primary,
              padding: const EdgeInsets.symmetric(horizontal: 18),
            ),
            onPressed: onWatch,
            child: Text(t('watchLive')),
          ),
        ],
      ),
    );
  }
}

class _EventCard extends StatelessWidget {
  final Map<String, dynamic> event;
  const _EventCard({required this.event});
  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final t = Strings(context.read<AppState>().lang);
    final d = DateTime.parse(event['startsAt'] as String).toLocal();
    final months = t('months').split(',');
    final hh =
        '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
    final place = (event['location'] as String?) ?? '';
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            Container(
              width: 58,
              padding: const EdgeInsets.symmetric(vertical: 8),
              decoration: BoxDecoration(
                color: p.tiles[0].$1,
                borderRadius: BorderRadius.circular(16),
              ),
              child: Column(
                children: [
                  Text(
                    '${d.day}',
                    style: TextStyle(
                      fontSize: 24,
                      fontWeight: FontWeight.w800,
                      color: p.tiles[0].$2,
                      height: 1.1,
                    ),
                  ),
                  Text(
                    months[(d.month - 1).clamp(0, months.length - 1)],
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: p.tiles[0].$2,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    event['title'] as String,
                    style: Theme.of(context).textTheme.titleMedium
                        ?.copyWith(fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    place.isEmpty ? hh : '$hh · $place',
                    style: TextStyle(color: p.muted),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _AnnouncementCard extends StatelessWidget {
  final Map<String, dynamic> a;
  const _AnnouncementCard({required this.a});
  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final t = Strings(context.read<AppState>().lang);
    final urgent = a['urgent'] == true;
    final accent = urgent ? Theme.of(context).colorScheme.error : p.primary;
    final body = (a['body'] as String?) ?? '';
    return Card(
      clipBehavior: Clip.antiAlias,
      child: IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(width: 5, color: accent),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (urgent)
                      Container(
                        margin: const EdgeInsets.only(bottom: 8),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 3,
                        ),
                        decoration: BoxDecoration(
                          color: accent.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(20),
                        ),
                        child: Text(
                          t('urgent'),
                          style: TextStyle(
                            color: accent,
                            fontWeight: FontWeight.w700,
                            fontSize: 12,
                          ),
                        ),
                      ),
                    Text(
                      a['title'] as String,
                      style: Theme.of(context).textTheme.titleMedium
                          ?.copyWith(fontWeight: FontWeight.w700),
                    ),
                    if (body.isNotEmpty) ...[
                      const SizedBox(height: 6),
                      Text(body, style: TextStyle(color: p.muted, height: 1.4)),
                    ],
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Logo de l'église (assets/church/logo.jpg) ; rien n'est affiché s'il est absent.
class _ChurchLogo extends StatelessWidget {
  const _ChurchLogo();
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(right: 12),
    child: ClipOval(
      child: Image.asset(
        'assets/church/logo.jpg',
        width: 48,
        height: 48,
        fit: BoxFit.cover,
        alignment: const Alignment(0, -0.6),
        excludeFromSemantics: true,
        errorBuilder: (_, _, _) => const SizedBox.shrink(),
      ),
    ),
  );
}
