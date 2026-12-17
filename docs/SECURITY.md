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
