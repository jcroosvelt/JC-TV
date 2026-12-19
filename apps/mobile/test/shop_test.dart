import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';
import 'package:jc_church_app/features/shop/shop_pages.dart';
import 'package:jc_church_app/main.dart';
import 'helpers.dart';

void main() {
  test('montants : formatage et saisie en centimes', () {
    expect(money(150000, 'HTG'), '1500,00 HTG');
    expect(money(1505, 'USD'), '15,05 USD');
    expect(parseCents('12,5'), 1250);
    expect(parseCents('12.50'), 1250);
    expect(parseCents('7'), 700);
    expect(parseCents('abc'), isNull);
    expect(parseCents('1,234'), isNull);
    expect(parseCents('-5'), isNull);
  });

  testWidgets('boutique : panier, commande, puis déclaration de paiement (jamais « payé » côté application)', (t) async {
    t.view.physicalSize = const Size(800, 2400);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final calls = <String>[];
    final server = fakeServer(config: cfgJson(modules: ['home', 'shop', 'donations']), extra: (r) async {
      final path = r.url.path;
      if (path == '/api/shop/products') {
        return http.Response(jsonEncode({'products': [
          {'id': 'p1', 'name': 'Cierge pascal', 'description': '', 'priceCents': 50000, 'currency': 'HTG', 'available': true},
          {'id': 'p2', 'name': 'Chapelet', 'description': '', 'priceCents': 2500, 'currency': 'HTG', 'available': false},
        ]}), 200, headers: {'content-type': 'application/json'});
      }
      if (path == '/api/shop/payment-methods') {
        return http.Response(jsonEncode({'methods': [{'id': 'm1', 'code': 'moncash', 'label': 'MonCash', 'instructions': 'Envoyer au 0000'}]}), 200, headers: {'content-type': 'application/json'});
      }
      if (path == '/api/orders' && r.method == 'POST') {
        calls.add('order:${r.body}');
        return http.Response(jsonEncode({'id': 'o1', 'status': 'pending_payment', 'totalCents': 100000, 'currency': 'HTG', 'items': [{'name': 'Cierge pascal', 'quantity': 2, 'unitPriceCents': 50000}]}), 201, headers: {'content-type': 'application/json'});
      }
      if (path == '/api/orders/o1/payment') {
        calls.add('pay:${r.body}');
        return http.Response(jsonEncode({'status': 'payment_to_verify'}), 201, headers: {'content-type': 'application/json'});
      }
      return null;
    });
    final s = makeState(server: server);
    await t.pumpWidget(ChurchApp(state: s));
    await t.pumpAndSettle();
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    await t.tap(find.text('Profil').last);
    await t.pumpAndSettle();
    await t.scrollUntilVisible(find.text('Boutique'), 300, scrollable: find.byType(Scrollable).first);
    await t.tap(find.text('Boutique'));
    await t.pumpAndSettle();
    expect(find.text('Cierge pascal'), findsOneWidget);
    expect(find.textContaining('Épuisé'), findsOneWidget);
    await t.tap(find.text('Ajouter').first);
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Ajouter'));
    await t.pumpAndSettle();
    expect(find.textContaining('1000,00 HTG'), findsOneWidget);
    await t.tap(find.textContaining('Voir le panier'));
    await t.pumpAndSettle();
    await t.tap(find.text('Commander').last);   // contact manquant : refus local
    await t.pumpAndSettle();
    expect(find.text('Nom et téléphone requis.'), findsOneWidget);
    expect(calls, isEmpty);
    await t.enterText(find.widgetWithText(TextField, 'Nom'), 'Marie');
    await t.enterText(find.widgetWithText(TextField, 'Téléphone'), '+50900000000');
    await t.tap(find.text('Commander').last);
    await t.pumpAndSettle();
    expect(calls.single, contains('"productId":"p1"'));
    expect(find.text('En attente de paiement'), findsOneWidget);
    expect(find.text('Envoyer au 0000'), findsOneWidget);
    await t.tap(find.text('J\'ai payé'));   // référence obligatoire hors espèces : le serveur refuserait, le bouton envoie tout de même
    await t.pumpAndSettle();
    expect(calls.last, startsWith('pay:'));
    expect(find.text('Paiement déclaré. Il sera confirmé après vérification.'), findsOneWidget);
    expect(find.text('Paiement à vérifier'), findsOneWidget);
    expect(find.text('Payée'), findsNothing);
  });

  testWidgets('don en ligne : ouvre la page du fournisseur, sans jamais afficher « confirmé » côté application', (t) async {
    t.view.physicalSize = const Size(800, 2400);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final opened = <Uri>[];
    final saved = openExternalLink;
    openExternalLink = (u) async { opened.add(u); return true; };
    addTearDown(() => openExternalLink = saved);
    String? body;
    final server = fakeServer(config: cfgJson(modules: ['home', 'shop', 'donations']), extra: (r) async {
      if (r.url.path == '/api/shop/payment-methods') {
        return http.Response(jsonEncode({'methods': [{'id': 'm9', 'code': 'other', 'kind': 'online', 'label': 'Carte (en ligne)', 'instructions': ''}]}), 200, headers: {'content-type': 'application/json'});
      }
      if (r.url.path == '/api/payments/checkout') {
        body = r.body;
        return http.Response(jsonEncode({'redirectUrl': 'https://pay.example/session/abc'}), 201, headers: {'content-type': 'application/json'});
      }
      return null;
    });
    final s = makeState(server: server);
    await t.pumpWidget(ChurchApp(state: s));
    await t.pumpAndSettle();
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    await t.tap(find.text('Profil').last);
    await t.pumpAndSettle();
    await t.scrollUntilVisible(find.text('Faire un don'), 300, scrollable: find.byType(Scrollable).first);
    await t.tap(find.text('Faire un don'));
    await t.pumpAndSettle();
    expect(find.text('Payer en ligne'), findsOneWidget);
    expect(find.text('J\'ai effectué mon don'), findsNothing);
    expect(find.widgetWithText(TextField, 'Référence de votre paiement'), findsNothing);
    await t.tap(find.text('Payer en ligne'));   // montant manquant : refus local
    await t.pumpAndSettle();
    expect(opened, isEmpty);
    await t.enterText(find.widgetWithText(TextField, 'Montant'), '10');
    await t.tap(find.text('Payer en ligne'));
    await t.pumpAndSettle();
    expect(body, contains('"amountCents":1000'));
    expect(opened.single.toString(), 'https://pay.example/session/abc');
    expect(find.textContaining('confirmé après réponse'), findsWidgets);
  });

  testWidgets('accueil : raccourcis « Faire un don » et « Intention de messe » (destination présélectionnée)', (t) async {
    t.view.physicalSize = const Size(800, 2400);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final server = fakeServer(config: cfgJson(modules: ['home', 'donations']), extra: (r) async {
      if (r.url.path == '/api/shop/payment-methods') return http.Response(jsonEncode({'methods': []}), 200, headers: {'content-type': 'application/json'});
      return null;
    });
    final s = makeState(server: server);
    await t.pumpWidget(ChurchApp(state: s));
    await t.pumpAndSettle();
    await s.signIn('a@b.c', 'bon-mot-de-passe');
    await t.pumpAndSettle();
    expect(find.text('Faire un don'), findsOneWidget);
    await t.tap(find.text('Intention de messe'));
    await t.pumpAndSettle();
    expect(find.text('Intention de messe'), findsWidgets); // destination présélectionnée dans le formulaire
    expect(find.text('Destination du don'), findsOneWidget);
  });
}
