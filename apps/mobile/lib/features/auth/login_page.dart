import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../../core/api_client.dart';
import '../../core/app_state.dart';
import '../../core/strings.dart';
import 'register_page.dart';

class LoginPage extends StatefulWidget {
  const LoginPage({super.key});
  @override
  State<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<LoginPage> {
  final _form = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _password = TextEditingController();
  String? _error;
  bool _busy = false;

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    final s = context.read<AppState>();
    final t = Strings(s.lang);
    setState(() { _busy = true; _error = null; });
    try {
      await s.signIn(_email.text, _password.text);
    } on ApiException catch (e) {
      setState(() => _error = e.isNetwork ? t('networkError') : t('invalidCreds'));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  void dispose() { _email.dispose(); _password.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final t = Strings(s.lang);
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Form(
                key: _form,
                child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Center(
                    child: ClipOval(
                      child: Image.asset('assets/church/logo.jpg', width: 96, height: 96, fit: BoxFit.cover, alignment: const Alignment(0, -0.6), excludeFromSemantics: true, errorBuilder: (_, _, _) => const SizedBox.shrink()),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Text(s.config.name, textAlign: TextAlign.center, style: Theme.of(context).textTheme.headlineMedium),
                  const SizedBox(height: 32),
                  TextFormField(
                    controller: _email,
                    keyboardType: TextInputType.emailAddress,
                    autofillHints: const [AutofillHints.username],
                    decoration: InputDecoration(labelText: t('email'), border: const OutlineInputBorder()),
                    validator: (v) => (v == null || v.trim().isEmpty) ? t('required') : null,
                  ),
                  const SizedBox(height: 16),
                  TextFormField(
                    controller: _password,
                    obscureText: true,
                    autofillHints: const [AutofillHints.password],
                    decoration: InputDecoration(labelText: t('password'), border: const OutlineInputBorder()),
                    validator: (v) => (v == null || v.isEmpty) ? t('required') : null,
                    onFieldSubmitted: (_) => _submit(),
                  ),
                  if (_error != null) Padding(
                    padding: const EdgeInsets.only(top: 12),
                    child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
                  ),
                  const SizedBox(height: 24),
                  FilledButton(onPressed: _busy ? null : _submit, child: Text(t('signIn'))),
                  if (s.config.registrationOpen)
                    TextButton(
                      onPressed: _busy ? null : () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const RegisterPage())),
                      child: Text(t('createAccount')),
                    ),
                ]),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
