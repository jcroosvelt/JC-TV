# Sécurité

Principes (détail : MASTER_PROMPT §8) :
- Aucune donnée d'une église consultable par une autre ; autorisation côté serveur à chaque requête.
- Aucun secret dans le dépôt ; `pnpm check` détecte les cas évidents.
- Données pastorales et financières : accès restreint, audit, rétention limitée.
- Paiement confirmé uniquement après validation serveur.

## Authentification (Lot 3, implémenté et testé)
- Mots de passe : scrypt, 8 caractères minimum, comparaison à temps constant, temps de réponse similaire pour un compte inconnu.
- Message d'échec unique (« Identifiants invalides ») : pas d'énumération de comptes.
- Verrouillage : 5 échecs en 15 minutes pour un e-mail => 429, même avec le bon mot de passe.
- Sessions : jeton non stocké en clair, expiration 30 jours, révocation à la déconnexion, valides pour une seule église.
- CSRF : JSON obligatoire + contrôle de l'en-tête Origin pour les requêtes à cookie.
- Permissions vérifiées côté serveur ; anti-élévation : seul `church.manage` peut créer un administrateur.
- Audit : connexion, création et acceptation d'invitation (sans secret).
- **Limites connues :** pas de limitation par IP (à ajouter derrière Vercel), pas de 2FA, pas de récupération de mot de passe.

## Données personnelles et demandes confidentielles (Lot 10)
- **Accès :** intentions de prière et demandes pastorales visibles uniquement par leur auteur et par la permission `requests.read`. Le rôle administrateur ne la reçoit PAS par défaut (script `create-church`) ; elle est donnée au pasteur/prêtre. Chaque consultation de la boîte de réception est écrite dans `audit_logs` (jamais le contenu).
- **Publication :** une intention n'apparaît sur le mur de prière que si l'auteur a coché le consentement (enregistré dans `consent_records`) ET qu'un responsable l'a approuvée ; le mur est anonyme (aucun auteur). Une contrainte en base interdit toute approbation sans consentement.
- **Conservation :** 365 jours (intentions) et 180 jours (demandes pastorales) par défaut, `purgeExpiredRequests` supprime les demandes dépassées. **La purge n'est pas encore planifiée automatiquement** (tâches asynchrones, Lot 11) : à lancer manuellement d'ici là.
- **Droits :** modification du profil, export JSON de ses données (journalisé), demande de suppression. Le traitement efface les demandes, inscriptions, consentements et l'appartenance, ferme les sessions et anonymise l'identité seulement si la personne n'appartient à aucune autre église. Le journal d'audit est conservé (identifiants seulement).
- **Limites :** un compte est global (e-mail unique) : un changement de mot de passe vaut pour toutes les églises où il est membre ; aucune collecte de date de naissance ; l'application n'est pas un service d'urgence (avertissement affiché) ; aucune revue juridique (RGPD ou autre loi locale) n'a été faite : à valider avec un juriste avant publication.

## Notifications, chat et modération (Lot 11)
- Le texte d'une notification est public par conception (≤ 240 caractères, saisi par `content.write`) ; aucune donnée issue des demandes confidentielles n'y est injectée. La charge utile envoyée au fournisseur est vérifiée par test.
- Les identifiants du fournisseur de push (compte de service FCM) vivent uniquement dans les variables d'environnement du serveur ; jamais dans le dépôt ni en base.
- Tâches planifiées : `CRON_SECRET` obligatoire (sans lui, la route répond 503), comparaison en temps constant.
- Isolation : toutes les nouvelles tables sont sous RLS forcé par `church_id` ; un appareil, une campagne ou un message d'une autre église est introuvable (testé). Une campagne ne cible que les membres actifs de l'église.
- Chat : texte brut (jamais interprété comme HTML), limitation de débit par membre, sanctions vérifiées côté serveur à chaque lecture et écriture, messages masqués invisibles pour tous, blocage entre membres. Un modérateur ne peut pas se sanctionner lui-même. Toutes les actions de modération sont dans le journal d'audit.
- Conservation : chat 30 jours (sauf signalement ouvert), journal d'envoi 90 jours. L'effacement de compte supprime appareils, préférences, messages, sanctions et blocages du membre.
- Limite connue : pas encore de limitation par adresse IP ; un membre sanctionné peut contourner une sanction en créant un autre compte si l'église ouvre ses inscriptions (les comptes se créent sur invitation).

## Inscription libre (ADR-013)
Rôle « membre » imposé par le serveur ; consentement aux conditions journalisé ; compte existant jamais écrasé ni révélé ; 30 inscriptions/heure/église ; fermeture possible par l'administrateur. Absence de vérification d'e-mail et de limitation par IP : voir limites de l'ADR-013.

## Boutique, dons et paiements (Lot 12, ADR-015)
- **Rien n'est « payé » sans validation humaine :** le fidèle déclare, `payments.verify` confirme. L'application n'affiche jamais un paiement comme réussi avant la confirmation serveur.
- **Séparation des tâches :** on ne valide pas son propre paiement ; l'administrateur sans `payments.verify` ne peut ni confirmer ni rembourser.
- **Intégrité :** prix et total calculés côté serveur, stock sous verrou, références de paiement uniques, journal `payment_events` en ajout seul, pas de DELETE sur dons et transactions (droits SQL de `app_user`).
- **Données :** aucun numéro de carte, CVV ou secret ; instructions de paiement publiques par nature. Isolation par `church_id` (RLS forcée) testée entre deux églises. Suppression de compte : enregistrements financiers conservés mais anonymisés.
- **Export CSV** réservé à `finance.read`/`payments.verify`, formules neutralisées, jamais mis en cache.
- **Non vérifié :** aucun fournisseur de paiement réel ; conformité fiscale et obligations comptables locales à faire valider par la paroisse.

## Paiements en ligne (architecture, ADR-016)
- Aucun fournisseur actif. Quand il y en aura un : signature vérifiée sur le corps brut, **re-vérification directe chez le fournisseur**, comparaison montant/devise, idempotence par identifiant d'événement, journal en ajout seul sans contenu brut, erreurs du fournisseur jamais exposées.
- L'adresse de notification n'a ni session ni contrôle d'origine (appel serveur à serveur) : elle ne modifie que des transactions dont la référence fournisseur est connue et dont l'état est confirmé par le fournisseur lui-même.
- Identifiants du fournisseur : variables d'environnement du serveur uniquement. Non vérifié : tout comportement réel d'un fournisseur.

## Lot 14 — durcissement (2026-12-18)
- **Isolation** : un test (`tests/tenancy-audit.test.ts`) vérifie sur TOUT le schéma, y compris les futures tables : RLS activée et forcée, au moins une politique par table, `church_id` non nul, politiques filtrées sur `church_id`, rôle applicatif sans contournement ni propriété de table, index commençant par `church_id`, et aucune lecture croisée d'une église à l'autre. Il a trouvé 7 tables sans index adapté (migration 0012).
- **En-têtes** : CSP fermée (pas de cadre, d'objet ni de connexion externe), HSTS, anti-cadre, anti-sniffing, politique de permissions. Limite : `script-src` garde `'unsafe-inline'` (Next.js) ; une CSP à nonce est possible mais rend toutes les pages dynamiques. Le tableau de bord a été chargé sous cette CSP sans violation.
- **Dépendances** : `pnpm audit --prod` : 5 alertes (postcss via Next, zod) corrigées (postcss forcé ≥ 8.5.23, zod 3 → 4.6) ; aujourd'hui « aucune vulnérabilité connue ». À relancer avant chaque publication.
- **Accessibilité (app)** : tests de cibles tactiles, libellés, contraste (connexion) et texte à 200 % ; ils ont révélé deux débordements (bandeau du direct, barre de navigation), corrigés.
- **Sauvegarde** : voir docs/BACKUP.md.
- **Non fait** : limitation de débit par adresse IP sur la connexion et l'inscription (seules des limites par compte et globales existent), test de charge, audit de sécurité externe, revue d'accessibilité avec un lecteur d'écran réel (TalkBack), essai de restauration sur Neon.

- **Notifications web (Web Push)** : le serveur n'envoie qu'à des adresses https des services de push des navigateurs (Google, Mozilla, Apple, Microsoft ; liste fermée, pas de port ni d'identifiants dans l'adresse) — un abonné ne peut pas faire appeler une adresse interne par le serveur (test `isAllowedPushEndpoint`) ; l'abonnement est validé et mis sous forme canonique avant stockage ; la clé privée VAPID n'existe que dans les variables Vercel ; le contenu envoyé est le texte public de la campagne.
- **Fin des directs YouTube** : la lecture de la page YouTube est faite par le serveur vers une adresse fixe (`www.youtube.com/watch?v=<identifiant validé>`), avec délai de 4 s, et ne peut fermer un direct qu'après trois constats de fin.
