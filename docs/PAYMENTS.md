# Paiements en ligne — architecture et marche à suivre

**État : l'architecture est prête, AUCUN fournisseur n'est activé.** Aujourd'hui seuls les paiements manuels (déclaration du fidèle puis vérification par le trésorier, Lot 12) sont en service. Le code de test utilise un faux fournisseur qui n'existe que dans `apps/admin/tests/`.

## Pourquoi pas encore un vrai fournisseur
Le cahier des charges impose de vérifier, fournisseur par fournisseur, l'existence, les conditions d'éligibilité, l'API et les capacités dans le pays visé. Cette vérification n'est pas faite : on ne code donc pas d'appel à une API qu'on n'a pas lue ni testée.

## Contrat d'un fournisseur (`apps/admin/src/lib/payment-providers.ts`)
Un fournisseur implémente `PaymentProvider` : `createCheckout` (page de paiement https + référence fournisseur), `verifyWebhook` (authenticité sur le corps BRUT), `fetchStatus` (état, montant, devise, interrogés directement chez le fournisseur). Il s'enregistre dans `initPaymentProvidersFromEnv`, uniquement si ses variables d'environnement sont présentes.

## Flux
1. Le fidèle choisit un moyen « en ligne » → `POST /api/payments/checkout` (commande ou don). Une transaction `pending` est créée, le fournisseur renvoie une page de paiement https.
2. Le fidèle paie chez le fournisseur. Son retour dans l'app n'est qu'un affichage : il ne confirme rien.
3. Le fournisseur appelle `POST /api/payments/webhook/<fournisseur>`. Le serveur : vérifie la signature → ignore un événement déjà vu (idempotence, table `provider_webhook_events`) → **re-vérifie l'état directement chez le fournisseur** → compare montant et devise → seulement alors confirme. Un écart de montant ou de devise place la transaction « à vérifier » avec `needs_review`, jamais « payée ».
4. Échec → `failed` (la commande reste payable). Remboursement confirmé par le fournisseur → commande annulée, stock restitué. Paiement resté `pending` plus de 2 h → `expired` (tâche planifiée).

## Ce qui est déjà garanti (testé : `tests/online-payments.test.ts`, 18 tests)
Signature invalide → 400 sans détail ; notification authentique mais non confirmée par le fournisseur → rien n'est payé ; rejeu → aucun double effet ; montant différent → examen humain ; fournisseur injoignable → 502 et l'événement n'est pas marqué traité (il sera rejoué) ; erreurs du fournisseur jamais renvoyées au client ni journalisées en détail ; contenu brut des notifications non conservé (empreinte SHA-256 seulement) ; journal en ajout seul.

## Pour brancher un fournisseur (MonCash, NatCash, PayPal, carte…)
1. **Vérifier** (à documenter ici, avec la date) : le fournisseur est-il disponible pour votre pays et votre type d'organisation ? conditions et frais ; API de création de paiement, de consultation d'un paiement, notifications (signature : algorithme et en-tête exacts), remboursement ; environnement de test (sandbox) ; devises ; délais.
2. Créer le compte marchand au nom de la paroisse (action du responsable, jamais de Claude). Placer les identifiants **uniquement** dans les variables d'environnement Vercel de l'instance (convention : `PAYMENT_<FOURNISSEUR>_*`), jamais dans le dépôt, la base, les journaux ni l'app.
3. Écrire `apps/admin/src/lib/providers/<fournisseur>.ts` (implémente `PaymentProvider`), l'enregistrer dans `initPaymentProvidersFromEnv`, écrire ses tests contre des réponses simulées **puis** contre le bac à sable du fournisseur.
4. Déclarer l'adresse de notification chez le fournisseur : `https://<instance>/api/payments/webhook/<fournisseur>`.
5. Créer le moyen de paiement « en ligne » dans le tableau de bord (la création est refusée si le fournisseur n'est pas activé sur le serveur).
6. Essai réel à petit montant, rapprochement avec le relevé du fournisseur, puis ouverture aux fidèles.

## Écran « Payer en ligne » (app)
Pour un moyen `kind='online'`, l'app n'affiche ni référence ni « J'ai payé » : un bouton « Payer en ligne » appelle `POST /api/payments/checkout`, puis ouvre l'adresse renvoyée dans le navigateur du téléphone (dépendance `url_launcher`, requête `<queries>` https dans le manifeste Android). Aucune carte n'est saisie dans l'app. Au retour, le message dit que le paiement sera confirmé après réponse du fournisseur ; « Actualiser le statut » relit la commande auprès du serveur, seule source de vérité.

## Limitation de débit des notifications
`POST /api/payments/webhook/[provider]` refuse au-delà de 120 notifications par minute et par fournisseur (429 + `Retry-After`), avant toute lecture de base ou vérification cryptographique (`src/lib/rate-limit.ts`). Limite honnête : le compteur est en mémoire, donc par instance serverless ; pour une limite globale, ajouter une règle de limitation dans le pare-feu Vercel sur ce chemin.

## Non fait (reporté)
Retour automatique dans l'app après paiement (lien profond), aucun fournisseur réel, rapprochement avec un relevé fournisseur importé, remboursement initié depuis l'app (aujourd'hui : manuel et tracé).
