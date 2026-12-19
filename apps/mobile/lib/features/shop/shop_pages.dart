import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/app_state.dart';
import '../../core/strings.dart';
import '../member/member_pages.dart' show guarded;

/// Ouverture d'une page externe (remplaçable dans les tests). Navigateur du téléphone : jamais de saisie de carte dans l'app.
typedef LinkOpener = Future<bool> Function(Uri url);
LinkOpener openExternalLink = (u) => launchUrl(u, mode: LaunchMode.externalApplication);

/// Montant en unités affichables (les montants voyagent en centimes, jamais en nombres à virgule).
String money(int cents, String cur) {
  final v = cents.abs();
  final s = '${v ~/ 100},${(v % 100).toString().padLeft(2, '0')}';
  return '${cents < 0 ? '-' : ''}$s $cur';
}

/// Convertit « 12,50 » ou « 12.5 » en centimes ; null si invalide.
int? parseCents(String raw) {
  final m = RegExp(r'^(\d{1,7})(?:[.,](\d{1,2}))?$').firstMatch(raw.trim());
  if (m == null) return null;
  final frac = (m.group(2) ?? '').padRight(2, '0');
  return int.parse(m.group(1)!) * 100 + (frac.isEmpty ? 0 : int.parse(frac));
}

Widget _err(BuildContext c, String? e) => e == null ? const SizedBox.shrink() : Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Text(e, style: TextStyle(color: Theme.of(c).colorScheme.error)));

/* ---------- Boutique ---------- */
class ShopPage extends StatefulWidget {
  const ShopPage({super.key});
  @override
  State<ShopPage> createState() => _ShopPageState();
}

class _ShopPageState extends State<ShopPage> {
  List<Map<String, dynamic>>? _products;
  final Map<String, int> _cart = {};
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final api = context.read<AppState>().api;
    List<Map<String, dynamic>>? p;
    final e = await guarded(context, () async => p = (((await api.call('GET', '/api/shop/products')) as Map)['products'] as List).cast<Map<String, dynamic>>());
    if (!mounted) return;
    setState(() { _error = e; _products = p ?? _products ?? []; });
  }

  Map<String, dynamic>? _prod(String id) => _products?.where((x) => x['id'] == id).firstOrNull;
  int get _count => _cart.values.fold(0, (a, b) => a + b);
  String? get _cur => _cart.isEmpty ? null : _prod(_cart.keys.first)?['currency'] as String?;
  int get _total => _cart.entries.fold(0, (a, e) => a + (((_prod(e.key)?['priceCents']) as int? ?? 0) * e.value));

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.watch<AppState>().lang);
    final items = _products;
    return Scaffold(
      appBar: AppBar(title: Text(t('shop')), actions: [IconButton(tooltip: t('myOrders'), icon: const Icon(Icons.receipt_long_outlined), onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const MyOrdersPage())))]),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(padding: const EdgeInsets.all(16), children: [
          _err(context, _error),
          if (items == null) const Center(child: CircularProgressIndicator()),
          if (items != null && items.isEmpty && _error == null) Text(t('noProducts')),
          for (final p in items ?? const <Map<String, dynamic>>[])
            Card(child: Padding(
              padding: const EdgeInsets.all(14),
              child: Row(children: [
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(p['name'] as String, style: Theme.of(context).textTheme.titleMedium),
                  Text([money(p['priceCents'] as int, p['currency'] as String), if (p['available'] != true) t('soldOut')].join(' · ')),
                  if ((p['description'] as String).isNotEmpty) Text(p['description'] as String, style: Theme.of(context).textTheme.bodySmall),
                ])),
                const SizedBox(width: 8),
                if ((_cart[p['id']] ?? 0) > 0)
                  Row(mainAxisSize: MainAxisSize.min, children: [
                    IconButton(tooltip: t('remove'), icon: const Icon(Icons.remove_circle_outline), onPressed: () => setState(() { final q = _cart[p['id']]! - 1; q <= 0 ? _cart.remove(p['id']) : _cart[p['id'] as String] = q; })),
                    Text('${_cart[p['id']]}'),
                    IconButton(tooltip: t('add'), icon: const Icon(Icons.add_circle_outline), onPressed: () => setState(() => _cart[p['id'] as String] = (_cart[p['id']] ?? 0) + 1)),
                  ])
                else
                  FilledButton.tonal(style: FilledButton.styleFrom(minimumSize: const Size(0, 40)), onPressed: p['available'] == true && (_cart.isEmpty || _cur == p['currency']) ? () => setState(() => _cart[p['id'] as String] = 1) : null, child: Text(t('add'))),
              ]),
            )),
          const SizedBox(height: 80),
        ]),
      ),
      bottomNavigationBar: _cart.isEmpty ? null : SafeArea(child: Padding(padding: const EdgeInsets.all(12), child: FilledButton(
        onPressed: () async {
          final done = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => CheckoutPage(cart: Map.of(_cart), total: _total, currency: _cur ?? '')));
          if (done == true) { setState(_cart.clear); _load(); }
        },
        child: Text('${t('viewCart')} ($_count) — ${money(_total, _cur ?? '')}'),
      ))),
    );
  }
}

class CheckoutPage extends StatefulWidget {
  final Map<String, int> cart;
  final int total;
  final String currency;
  const CheckoutPage({super.key, required this.cart, required this.total, required this.currency});
  @override
  State<CheckoutPage> createState() => _CheckoutPageState();
}

class _CheckoutPageState extends State<CheckoutPage> {
  late final _name = TextEditingController(text: ((context.read<AppState>().me?['user'] as Map?)?['displayName'] as String?) ?? '');
  final _phone = TextEditingController(), _addr = TextEditingController(), _note = TextEditingController();
  String _mode = 'pickup';
  bool _busy = false;
  String? _error;

  Future<void> _submit() async {
    final t = Strings(context.read<AppState>().lang);
    if (_name.text.trim().isEmpty || _phone.text.trim().isEmpty) { setState(() => _error = t('contactRequired')); return; }
    if (_mode == 'delivery' && _addr.text.trim().isEmpty) { setState(() => _error = t('addressRequired')); return; }
    setState(() { _busy = true; _error = null; });
    final api = context.read<AppState>().api;
    Map<String, dynamic>? order;
    final e = await guarded(context, () async => order = (await api.call('POST', '/api/orders', {
      'items': [for (final x in widget.cart.entries) {'productId': x.key, 'quantity': x.value}],
      'fulfillment': _mode, 'contactName': _name.text.trim(), 'contactPhone': _phone.text.trim(),
      'deliveryAddress': _mode == 'delivery' ? _addr.text.trim() : '', 'note': _note.text.trim(),
    })) as Map<String, dynamic>);
    if (!mounted) return;
    setState(() { _busy = false; _error = e; });
    if (order != null) {
      await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => OrderPage(order: order!)));
      if (mounted) Navigator.of(context).pop(true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.watch<AppState>().lang);
    return Scaffold(
      appBar: AppBar(title: Text(t('checkout'))),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Text('${t('total')} : ${money(widget.total, widget.currency)}', style: Theme.of(context).textTheme.titleLarge),
        const SizedBox(height: 16),
        TextField(controller: _name, decoration: InputDecoration(labelText: t('contactName'))),
        const SizedBox(height: 12),
        TextField(controller: _phone, keyboardType: TextInputType.phone, decoration: InputDecoration(labelText: t('contactPhone'))),
        const SizedBox(height: 12),
        SegmentedButton<String>(
          segments: [ButtonSegment(value: 'pickup', label: Text(t('pickup'))), ButtonSegment(value: 'delivery', label: Text(t('delivery')))],
          selected: {_mode}, onSelectionChanged: (v) => setState(() => _mode = v.first)),
        if (_mode == 'delivery') ...[const SizedBox(height: 12), TextField(controller: _addr, decoration: InputDecoration(labelText: t('deliveryAddress')))],
        const SizedBox(height: 12),
        TextField(controller: _note, maxLength: 500, decoration: InputDecoration(labelText: t('orderNote'))),
        _err(context, _error),
        const SizedBox(height: 8),
        FilledButton(onPressed: _busy ? null : _submit, child: Text(t('placeOrder'))),
        const SizedBox(height: 8),
        Text(t('payAfterNote'), style: Theme.of(context).textTheme.bodySmall),
      ]),
    );
  }
}

/// Détail d'une commande : paiement à déclarer (instructions de la paroisse), puis vérification humaine.
class OrderPage extends StatefulWidget {
  final Map<String, dynamic> order;
  const OrderPage({super.key, required this.order});
  @override
  State<OrderPage> createState() => _OrderPageState();
}

class _OrderPageState extends State<OrderPage> {
  late Map<String, dynamic> _o = widget.order;
  List<Map<String, dynamic>> _methods = [];
  String? _method, _error, _info;
  final _ref = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      final api = context.read<AppState>().api;
      List<Map<String, dynamic>> m = [];
      final e = await guarded(context, () async => m = (((await api.call('GET', '/api/shop/payment-methods')) as Map)['methods'] as List).cast<Map<String, dynamic>>());
      if (mounted) setState(() { _methods = m; _error = e; _method = m.isEmpty ? null : m.first['id'] as String; });
    });
  }

  Future<void> _declare() async {
    final api = context.read<AppState>().api;
    final t = Strings(context.read<AppState>().lang);
    final e = await guarded(context, () => api.call('POST', '/api/orders/${_o['id']}/payment', {'methodId': _method, 'payerReference': _ref.text.trim()}));
    if (!mounted) return;
    setState(() { _error = e; if (e == null) { _o = {..._o, 'status': 'payment_to_verify'}; _info = t('paymentDeclared'); } });
  }

  /// Paiement en ligne : ouvre la page du fournisseur. La commande ne passe « payée » que sur confirmation serveur.
  Future<void> _payOnline() async {
    final api = context.read<AppState>().api;
    final t = Strings(context.read<AppState>().lang);
    Map<String, dynamic>? r;
    final e = await guarded(context, () async => r = (await api.call('POST', '/api/payments/checkout', {'target': 'order', 'orderId': _o['id'], 'methodId': _method})) as Map<String, dynamic>);
    if (!mounted) return;
    if (e != null || r == null) { setState(() { _error = e; _info = null; }); return; }
    final ok = await openExternalLink(Uri.parse(r!['redirectUrl'] as String));
    if (!mounted) return;
    setState(() { _error = ok ? null : t('openLinkFailed'); _info = ok ? t('onlinePayPending') : null; });
  }

  /// Relit la commande auprès du serveur (seule source de vérité du paiement).
  Future<void> _refresh() async {
    final api = context.read<AppState>().api;
    List<Map<String, dynamic>> list = [];
    final e = await guarded(context, () async => list = (((await api.call('GET', '/api/orders')) as Map)['orders'] as List).cast<Map<String, dynamic>>());
    if (!mounted) return;
    final fresh = list.where((x) => x['id'] == _o['id']).firstOrNull;
    setState(() { _error = e; if (fresh != null) _o = fresh; });
  }

  Future<void> _cancel() async {
    final api = context.read<AppState>().api;
    final e = await guarded(context, () => api.call('POST', '/api/orders/${_o['id']}/cancel'));
    if (!mounted) return;
    if (e == null) { Navigator.of(context).pop(); } else { setState(() => _error = e); }
  }

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.watch<AppState>().lang);
    final pending = _o['status'] == 'pending_payment';
    final sel = _methods.where((m) => m['id'] == _method).firstOrNull;
    return Scaffold(
      appBar: AppBar(title: Text(t('order'))),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Text(t('os_${_o['status']}'), style: Theme.of(context).textTheme.titleLarge),
        const SizedBox(height: 8),
        for (final i in (_o['items'] as List? ?? const []).cast<Map<String, dynamic>>()) Text('${i['quantity']} × ${i['name']} — ${money((i['unitPriceCents'] as int) * (i['quantity'] as int), _o['currency'] as String)}'),
        const Divider(height: 24),
        Text('${t('total')} : ${money(_o['totalCents'] as int, _o['currency'] as String)}', style: Theme.of(context).textTheme.titleMedium),
        _err(context, _error),
        if (_info != null) Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Text(_info!)),
        if (pending) ...[
          const Divider(height: 32),
          Text(t('howToPay'), style: Theme.of(context).textTheme.titleMedium),
          if (_methods.isEmpty) Text(t('noPaymentMethod')) else ...[
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(initialValue: _method, isExpanded: true, items: [for (final m in _methods) DropdownMenuItem(value: m['id'] as String, child: Text(m['label'] as String))], onChanged: (v) => setState(() => _method = v)),
            if (sel != null && (sel['instructions'] as String).isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text(sel['instructions'] as String)),
            const SizedBox(height: 12),
            if (sel?['kind'] == 'online') ...[
              FilledButton(onPressed: _payOnline, child: Text(t('payOnline'))),
              OutlinedButton(onPressed: _refresh, child: Text(t('refreshStatus'))),
              Text(t('onlineNote'), style: Theme.of(context).textTheme.bodySmall),
            ] else ...[
              TextField(controller: _ref, maxLength: 120, decoration: InputDecoration(labelText: t('payerReference'), helperText: sel?['code'] == 'cash' ? null : t('payerReferenceHelp'))),
              FilledButton(onPressed: _method == null ? null : _declare, child: Text(t('iHavePaid'))),
              Text(t('verifyNote'), style: Theme.of(context).textTheme.bodySmall),
            ],
          ],
          const SizedBox(height: 16),
          OutlinedButton(onPressed: _cancel, child: Text(t('cancelOrder'))),
        ],
      ]),
    );
  }
}

class MyOrdersPage extends StatefulWidget {
  const MyOrdersPage({super.key});
  @override
  State<MyOrdersPage> createState() => _MyOrdersPageState();
}

class _MyOrdersPageState extends State<MyOrdersPage> {
  List<Map<String, dynamic>>? _orders, _donations;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final api = context.read<AppState>().api;
    List<Map<String, dynamic>>? o, d;
    final e = await guarded(context, () async {
      o = (((await api.call('GET', '/api/orders')) as Map)['orders'] as List).cast<Map<String, dynamic>>();
      d = (((await api.call('GET', '/api/donations')) as Map)['donations'] as List).cast<Map<String, dynamic>>();
    });
    if (!mounted) return;
    setState(() { _error = e; _orders = o ?? _orders ?? []; _donations = d ?? _donations ?? []; });
  }

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.watch<AppState>().lang);
    return Scaffold(
      appBar: AppBar(title: Text(t('myOrders'))),
      body: RefreshIndicator(onRefresh: _load, child: ListView(padding: const EdgeInsets.all(16), children: [
        _err(context, _error),
        if (_orders == null) const Center(child: CircularProgressIndicator()),
        if (_orders != null && _orders!.isEmpty && _donations!.isEmpty && _error == null) Text(t('noOrders')),
        for (final o in _orders ?? const <Map<String, dynamic>>[])
          Card(child: ListTile(
            title: Text(money(o['totalCents'] as int, o['currency'] as String)),
            subtitle: Text('${t('os_${o['status']}')} · ${(o['items'] as List).length} ${t('articles')}'),
            trailing: const Icon(Icons.chevron_right),
            onTap: () async { await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => OrderPage(order: o))); _load(); },
          )),
        if ((_donations ?? const []).isNotEmpty) ...[
          const SizedBox(height: 16),
          Text(t('myDonations'), style: Theme.of(context).textTheme.titleMedium),
          for (final d in _donations!) Card(child: ListTile(title: Text(money(d['amountCents'] as int, d['currency'] as String)), subtitle: Text('${t('f_${d['fund']}')} · ${t('ds_${d['status']}')}'))),
        ],
      ])),
    );
  }
}

/* ---------- Dons ---------- */
class DonatePage extends StatefulWidget {
  /// Destination présélectionnée (ex. « intention_messe » depuis l'accueil).
  final String? fund;
  const DonatePage({super.key, this.fund});
  @override
  State<DonatePage> createState() => _DonatePageState();
}

const donationFunds = ['general', 'quete', 'denier', 'intention_messe', 'construction', 'charity', 'other'];

class _DonatePageState extends State<DonatePage> {
  final _amount = TextEditingController(), _ref = TextEditingController(), _note = TextEditingController();
  List<Map<String, dynamic>> _methods = [];
  String? _method, _error, _info;
  String _fund = 'general', _cur = 'HTG';

  @override
  void initState() {
    super.initState();
    if (donationFunds.contains(widget.fund)) _fund = widget.fund!;
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      final api = context.read<AppState>().api;
      List<Map<String, dynamic>> m = [];
      final e = await guarded(context, () async => m = (((await api.call('GET', '/api/shop/payment-methods')) as Map)['methods'] as List).cast<Map<String, dynamic>>());
      if (mounted) setState(() { _methods = m; _error = e; _method = m.isEmpty ? null : m.first['id'] as String; });
    });
  }

  Future<void> _payOnline() async {
    final t = Strings(context.read<AppState>().lang);
    final cents = parseCents(_amount.text);
    if (cents == null || cents <= 0) { setState(() { _error = t('amountInvalid'); _info = null; }); return; }
    final api = context.read<AppState>().api;
    Map<String, dynamic>? r;
    final e = await guarded(context, () async => r = (await api.call('POST', '/api/payments/checkout', {
      'target': 'donation', 'methodId': _method, 'donation': {'amountCents': cents, 'currency': _cur, 'fund': _fund, 'note': _note.text.trim()},
    })) as Map<String, dynamic>);
    if (!mounted) return;
    if (e != null || r == null) { setState(() { _error = e; _info = null; }); return; }
    final ok = await openExternalLink(Uri.parse(r!['redirectUrl'] as String));
    if (!mounted) return;
    setState(() { _error = ok ? null : t('openLinkFailed'); _info = ok ? t('onlineDonationPending') : null; if (ok) { _amount.clear(); _note.clear(); } });
  }

  Future<void> _send() async {
    final t = Strings(context.read<AppState>().lang);
    final cents = parseCents(_amount.text);
    if (cents == null || cents <= 0) { setState(() { _error = t('amountInvalid'); _info = null; }); return; }
    final api = context.read<AppState>().api;
    final e = await guarded(context, () => api.call('POST', '/api/donations', {'amountCents': cents, 'currency': _cur, 'fund': _fund, 'note': _note.text.trim(), 'methodId': _method, 'payerReference': _ref.text.trim()}));
    if (!mounted) return;
    setState(() { _error = e; _info = e == null ? t('donationDeclared') : null; if (e == null) { _amount.clear(); _ref.clear(); _note.clear(); } });
  }

  @override
  Widget build(BuildContext context) {
    final t = Strings(context.watch<AppState>().lang);
    final sel = _methods.where((m) => m['id'] == _method).firstOrNull;
    return Scaffold(
      appBar: AppBar(title: Text(t('donate')), actions: [IconButton(tooltip: t('myDonations'), icon: const Icon(Icons.history), onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const MyOrdersPage())))]),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Text(t('donateIntro')),
        const SizedBox(height: 16),
        DropdownButtonFormField<String>(initialValue: _fund, isExpanded: true, decoration: InputDecoration(labelText: t('fund')), items: [for (final f in donationFunds) DropdownMenuItem(value: f, child: Text(t('f_$f')))], onChanged: (v) => setState(() => _fund = v ?? 'general')),
        const SizedBox(height: 12),
        Row(children: [
          Expanded(child: TextField(controller: _amount, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: InputDecoration(labelText: t('amount')))),
          const SizedBox(width: 12),
          DropdownButton<String>(value: _cur, items: const [DropdownMenuItem(value: 'HTG', child: Text('HTG')), DropdownMenuItem(value: 'USD', child: Text('USD'))], onChanged: (v) => setState(() => _cur = v ?? 'HTG')),
        ]),
        const SizedBox(height: 12),
        if (_methods.isEmpty) Text(t('noPaymentMethod')) else ...[
          DropdownButtonFormField<String>(initialValue: _method, isExpanded: true, decoration: InputDecoration(labelText: t('paymentMethod')), items: [for (final m in _methods) DropdownMenuItem(value: m['id'] as String, child: Text(m['label'] as String))], onChanged: (v) => setState(() => _method = v)),
          if (sel != null && (sel['instructions'] as String).isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text(sel['instructions'] as String)),
          const SizedBox(height: 12),
          if (sel?['kind'] != 'online') TextField(controller: _ref, maxLength: 120, decoration: InputDecoration(labelText: t('payerReference'), helperText: sel?['code'] == 'cash' ? null : t('payerReferenceHelp'))),
          TextField(controller: _note, maxLength: 300, decoration: InputDecoration(labelText: t('orderNote'))),
          _err(context, _error),
          if (_info != null) Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Text(_info!)),
          if (sel?['kind'] == 'online')
            FilledButton(onPressed: _payOnline, child: Text(t('payOnline')))
          else
            FilledButton(onPressed: _method == null ? null : _send, child: Text(t('iHaveGiven'))),
          const SizedBox(height: 8),
          Text(sel?['kind'] == 'online' ? t('onlineNote') : t('verifyNote'), style: Theme.of(context).textTheme.bodySmall),
        ],
      ]),
    );
  }
}
