import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'core/api_client.dart';
import 'core/app_state.dart';
import 'core/build_config.dart';
import 'core/church_config.dart';
import 'core/session_store.dart';
import 'core/strings.dart';
import 'features/auth/login_page.dart';
import 'features/home/home_shell.dart';

void main() {
  final state = AppState(api: ApiClient(baseUrl: BuildConfig.apiBaseUrl), store: SecureSessionStore());
  runApp(ChurchApp(state: state));
}

ThemeData buildTheme(ChurchConfig c, Brightness b) => ThemeData(
      useMaterial3: true,
      colorScheme: ColorScheme.fromSeed(seedColor: c.primary, secondary: c.secondary, brightness: b),
    );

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
    return ChangeNotifierProvider.value(
      value: widget.state,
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
