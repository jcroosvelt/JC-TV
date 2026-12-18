import 'package:material_ui/material_ui.dart';

/// Configuration publique d'une église, lue depuis GET /api/config.
class ChurchConfig {
  final String name;
  final String? shortName;
  final Color primary;
  final Color secondary;
  final ThemeMode themeMode;
  final List<String> languages;
  final Set<String> modules;
  final Map<String, dynamic> contact;
  final bool registrationOpen;

  const ChurchConfig({
    required this.name,
    this.shortName,
    required this.primary,
    required this.secondary,
    required this.themeMode,
    required this.languages,
    required this.modules,
    required this.contact,
    this.registrationOpen = true,
  });

  /// Valeurs sûres affichées avant le premier chargement réussi.
  static const fallback = ChurchConfig(
    name: 'Église',
    primary: Color(0xFF4338CA),
    secondary: Color(0xFFD9A441),
    themeMode: ThemeMode.system,
    languages: ['fr'],
    modules: {'home'},
    contact: {},
  );

  static Color _color(Object? v, Color fallback) {
    if (v is String && RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(v)) {
      return Color(0xFF000000 | int.parse(v.substring(1), radix: 16));
    }
    return fallback;
  }

  factory ChurchConfig.fromJson(Map<String, dynamic> j) {
    final theme = (j['theme'] as Map?)?.cast<String, dynamic>() ?? const {};
    final mode = switch (theme['mode']) {
      'light' => ThemeMode.light,
      'dark' => ThemeMode.dark,
      _ => ThemeMode.system,
    };
    return ChurchConfig(
      name: (j['name'] as String?) ?? fallback.name,
      shortName: j['shortName'] as String?,
      primary: _color(theme['primary'], fallback.primary),
      secondary: _color(theme['secondary'], fallback.secondary),
      themeMode: mode,
      languages: ((j['languages'] as List?)?.cast<String>() ?? const ['fr']),
      modules: ((j['enabledModules'] as List?)?.cast<String>() ?? const ['home']).toSet(),
      contact: (j['contact'] as Map?)?.cast<String, dynamic>() ?? const {},
      registrationOpen: j['registrationOpen'] != false,
    );
  }

  Map<String, dynamic> toJson() => {
        'name': name,
        'shortName': shortName,
        'theme': {
          'primary': '#${(primary.toARGB32() & 0xFFFFFF).toRadixString(16).padLeft(6, '0')}',
          'secondary': '#${(secondary.toARGB32() & 0xFFFFFF).toRadixString(16).padLeft(6, '0')}',
          'mode': themeMode.name,
        },
        'languages': languages,
        'enabledModules': modules.toList(),
        'contact': contact,
        'registrationOpen': registrationOpen,
      };
}
