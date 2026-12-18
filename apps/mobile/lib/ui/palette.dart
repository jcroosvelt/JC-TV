import 'package:material_ui/material_ui.dart';

/// Couleurs dérivées de la couleur de l'église (réglable depuis le tableau de bord) : surfaces teintées, pastilles pastel
/// et dégradé de l'accent. Rien n'est figé : une autre couleur principale donne une autre ambiance, avec la même cohérence.
class Palette {
  final Color primary, secondary;
  final bool dark;
  const Palette(this.primary, this.secondary, {this.dark = false});

  factory Palette.of(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Palette(
      cs.primary,
      cs.secondary,
      dark: cs.brightness == Brightness.dark,
    );
  }

  static Color _hsl(Color c, {double? h, double? s, double? l}) {
    final x = HSLColor.fromColor(c);
    return x
        .withHue(((h ?? x.hue) % 360 + 360) % 360)
        .withSaturation((s ?? x.saturation).clamp(0, 1))
        .withLightness((l ?? x.lightness).clamp(0, 1))
        .toColor();
  }

  /// Fond de l'écran : blanc légèrement teinté de la couleur de l'église.
  Color get background => dark
      ? const Color(0xFF14131A)
      : Color.alphaBlend(
          primary.withValues(alpha: 0.06),
          const Color(0xFFFFFFFF),
        );
  Color get card => dark ? const Color(0xFF1E1C27) : const Color(0xFFFFFFFF);
  Color get line =>
      dark ? const Color(0x22FFFFFF) : primary.withValues(alpha: 0.10);
  Color get muted => dark ? const Color(0xFFB9B6C8) : const Color(0xFF5E5B6E);

  /// Dégradé du « héros » et de la bulle de navigation.
  List<Color> get gradient => [
    _hsl(
      primary,
      l: (HSLColor.fromColor(primary).lightness + 0.10).clamp(0.0, 0.7),
    ),
    _hsl(
      primary,
      h: HSLColor.fromColor(primary).hue + 24,
      l: (HSLColor.fromColor(primary).lightness - 0.08).clamp(0.12, 0.6),
    ),
  ];

  /// Quatre teintes d'accueil : (fond pastel, icône). Décalées en teinte autour de la couleur de l'église, plus l'accent.
  List<(Color, Color)> get tiles {
    final h = HSLColor.fromColor(primary).hue;
    (Color, Color) tone(Color base, double hue) => dark
        ? (
            _hsl(base, h: hue, s: 0.35, l: 0.22),
            _hsl(base, h: hue, s: 0.8, l: 0.78),
          )
        : (
            _hsl(base, h: hue, s: 0.75, l: 0.93),
            _hsl(base, h: hue, s: 0.65, l: 0.38),
          );
    return [
      tone(primary, h),
      tone(secondary, HSLColor.fromColor(secondary).hue),
      tone(primary, h + 150),
      tone(primary, h - 60),
    ];
  }
}
