import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'core/api_client.dart';
import 'core/app_state.dart';
import 'core/build_config.dart';
import 'core/church_config.dart';
import 'core/push_port.dart';
import 'core/radio_player.dart';
import 'core/session_store.dart';
import 'core/web_media_session.dart';
import 'core/strings.dart';
import 'features/auth/login_page.dart';
import 'features/home/home_shell.dart';
import 'ui/palette.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  try {
    await JustAudioBackend.init(channelName: 'Radio');
  } catch (_) {/* sans service audio, la radio ne jouera pas en arrière-plan mais l'application démarre */}
  await AndroidPushPort.init();
  final state = AppState(
    api: ApiClient(baseUrl: kIsWeb && BuildConfig.apiBaseUrl.isEmpty ? Uri.base.origin : BuildConfig.apiBaseUrl),
    store: SecureSessionStore(),
    radio: RadioController(backend: JustAudioBackend()),
  );
  bindWebMediaSession(state.radio, album: () => state.config.shortName ?? state.config.name);
  runApp(ChurchApp(state: state));
}

ThemeData buildTheme(ChurchConfig c, Brightness b) {
  final seeded = ColorScheme.fromSeed(seedColor: c.primary, secondary: c.secondary, brightness: b);
  // En thème clair, la couleur de l'église est utilisée telle quelle (la teinte « tonale » de Material l'éteindrait).
  final scheme = b == Brightness.light
      ? seeded.copyWith(primary: c.primary, onPrimary: ThemeData.estimateBrightnessForColor(c.primary) == Brightness.dark ? const Color(0xFFFFFFFF) : const Color(0xFF000000), secondary: c.secondary)
      : seeded;
  final p = Palette(scheme.primary, scheme.secondary, dark: b == Brightness.dark);
  final round = RoundedRectangleBorder(borderRadius: BorderRadius.circular(14));
  OutlineInputBorder border() => OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: p.line));
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: p.background,
    appBarTheme: AppBarTheme(
      backgroundColor: p.background, elevation: 0, scrolledUnderElevation: 0, centerTitle: false,
      titleTextStyle: TextStyle(fontSize: 22, fontWeight: FontWeight.w700, color: scheme.onSurface),
    ),
    cardTheme: CardThemeData(
      elevation: 0, margin: const EdgeInsets.only(bottom: 12), color: p.card,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22), side: BorderSide(color: p.line)),
    ),
    filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52), shape: round, textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))),
    outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(minimumSize: const Size(0, 48), shape: round, side: BorderSide(color: p.line))),
    inputDecorationTheme: InputDecorationTheme(filled: true, fillColor: p.card, border: border(), enabledBorder: border()),
    dividerTheme: DividerThemeData(color: p.line),
  );
}

class ChurchApp extends StatefulWidget {
  final AppState state;
  const ChurchApp({super.key, required this.state});
  @override
  State<ChurchApp> createState() => _ChurchAppState();
}

class _ChurchAppState extends State<ChurchApp> {
  @override
  void initState() {
    super.initState();
    widget.state.start();
  }

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        ChangeNotifierProvider<AppState>.value(value: widget.state),
        ChangeNotifierProvider<RadioController>.value(value: widget.state.radio),
      ],
      child: Consumer<AppState>(builder: (context, s, _) {
        return MaterialApp(
          title: s.config.name,
          debugShowCheckedModeBanner: false,
          theme: buildTheme(s.config, Brightness.light),
          darkTheme: buildTheme(s.config, Brightness.dark),
          themeMode: s.config.themeMode,
          home: switch (s.auth) {
            AuthStatus.unknown => Scaffold(body: Center(child: Semantics(label: Strings(s.lang)('loading'), child: const CircularProgressIndicator()))),
            AuthStatus.signedOut => const LoginPage(),
            AuthStatus.signedIn => const HomeShell(),
          },
        );
      }),
    );
  }
}
