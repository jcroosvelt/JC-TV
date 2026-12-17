# Sécurité

Principes (détail : MASTER_PROMPT §8) :
- Aucune donnée d'une église consultable par une autre ; autorisation côté serveur à chaque requête.
- Aucun secret dans le dépôt ; `pnpm check` détecte les cas évidents.
- Données pastorales et financières : accès restreint, audit, rétention limitée.
- Paiement confirmé uniquement après validation serveur.
