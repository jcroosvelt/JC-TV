import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../../core/api_client.dart';
import '../../core/app_state.dart';
import '../../core/strings.dart';
import '../member/member_pages.dart' show LegalLinks;

/// Inscription libre d'un fidèle. Le rôle est toujours « membre » (décidé par le serveur).
class RegisterPage extends StatefulWidget {
  const RegisterPage({super.key});
  @override
  State<RegisterPage> createState() => _RegisterPageState();
}

class _RegisterPageState extends State<RegisterPage> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _pw = TextEditingController();
  final _pw2 = TextEditingController();
  bool _terms = false, _busy = false, _termsError = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [_name, _email, _pw, _pw2]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    final s = context.read<AppState>();
    final t = Strings(s.lang);
    final ok = _form.currentState!.validate();
    setState(() => _termsError = !_terms);
    if (!ok || !_terms) return;
    setState(() { _busy = true; _error = null; });
    try {
      await s.register(_email.text, _name.text, _pw.text);
      if (mounted) Navigator.of(context).popUntil((r) => r.isFirst);   // la session est ouverte : l'app affiche l'accueil
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.isNetwork ? t('networkError') : e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.read<AppState>().lang);
    String? req(String? v) => (v == null || v.trim().isEmpty) ? t('required') : null;
    return Scaffold(
      appBar: AppBar(title: Text(t('createAccount'))),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Form(
                key: _form,
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  TextFormField(controller: _name, maxLength: 100, autofillHints: const [AutofillHints.name], decoration: InputDecoration(labelText: t('yourName'), border: const OutlineInputBorder(), counterText: ''), validator: req),
                  const SizedBox(height: 16),
                  TextFormField(controller: _email, keyboardType: TextInputType.emailAddress, autofillHints: const [AutofillHints.email], decoration: InputDecoration(labelText: t('email'), border: const OutlineInputBorder()), validator: req),
                  const SizedBox(height: 16),
                  TextFormField(controller: _pw, obscureText: true, autofillHints: const [AutofillHints.newPassword], decoration: InputDecoration(labelText: t('password'), border: const OutlineInputBorder()), validator: (v) => (v ?? '').length < 8 ? t('passwordShort') : null),
                  const SizedBox(height: 16),
                  TextFormField(controller: _pw2, obscureText: true, decoration: InputDecoration(labelText: t('confirmPassword'), border: const OutlineInputBorder()), validator: (v) => v != _pw.text ? t('passwordsDiffer') : null),
                  const SizedBox(height: 8),
                  CheckboxListTile(contentPadding: EdgeInsets.zero, controlAffinity: ListTileControlAffinity.leading, value: _terms, onChanged: (v) => setState(() => _terms = v ?? false), title: Text(t('acceptTerms'))),
                  const Align(alignment: Alignment.centerLeft, child: LegalLinks()),
                  if (_termsError && !_terms) Text(t('termsRequired'), style: TextStyle(color: Theme.of(context).colorScheme.error)),
                  if (_error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
                  const SizedBox(height: 24),
                  FilledButton(onPressed: _busy ? null : _submit, child: Text(t('createAccount'))),
                ]),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
