# Sécurité

Principes (détail : MASTER_PROMPT §8) :
- Aucune donnée d'une église consultable par une autre ; autorisation côté serveur à chaque requête.
- Aucun secret dans le dépôt ; `pnpm check` détecte les cas évidents.
- Données pastorales et financières : accès restreint, audit, rétention limitée.
- Paiement confirmé uniquement après validation serveur.

## Authentification (Lot 3, implémenté et testé)
- Mots de passe : scrypt, 10 caractères minimum, comparaison à temps constant, temps de réponse similaire pour un compte inconnu.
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
