-- Préparation des paiements en ligne (ADR-016). AUCUN fournisseur n'est activé par cette migration :
-- elle ajoute seulement ce qu'il faut pour en brancher un sans refaire le modèle (type de moyen, référence fournisseur,
-- états d'un paiement en cours, journal des notifications reçues pour l'idempotence et le rejeu).

ALTER TABLE payment_methods
  ADD COLUMN kind text NOT NULL DEFAULT 'manual' CHECK (kind IN ('manual','online')),
  ADD COLUMN provider text CHECK (provider IS NULL OR provider ~ '^[a-z][a-z0-9_]{1,29}$'),
  ADD CONSTRAINT payment_methods_online_has_provider CHECK ((kind = 'online') = (provider IS NOT NULL));

ALTER TABLE payment_transactions
  ADD COLUMN provider text CHECK (provider IS NULL OR provider ~ '^[a-z][a-z0-9_]{1,29}$'),
  ADD COLUMN provider_ref text CHECK (provider_ref IS NULL OR char_length(provider_ref) BETWEEN 1 AND 200),
  ADD COLUMN needs_review boolean NOT NULL DEFAULT false;       -- écart constaté (montant, devise) : à examiner par une personne
ALTER TABLE payment_transactions DROP CONSTRAINT payment_transactions_status_check;
ALTER TABLE payment_transactions ADD CONSTRAINT payment_transactions_status_check
  CHECK (status IN ('pending','to_verify','confirmed','rejected','refunded','failed','expired'));
-- Une référence fournisseur correspond à une seule transaction.
CREATE UNIQUE INDEX payment_transactions_provider_ref_uq ON payment_transactions(church_id, provider, provider_ref) WHERE provider_ref IS NOT NULL;
CREATE INDEX payment_transactions_pending_idx ON payment_transactions(church_id, created_at) WHERE status = 'pending';

ALTER TABLE payment_events DROP CONSTRAINT payment_events_event_check;
ALTER TABLE payment_events ADD CONSTRAINT payment_events_event_check
  CHECK (event IN ('declared','confirmed','rejected','refunded','cancelled','checkout_started','provider_confirmed','provider_failed','provider_refunded','mismatch','expired'));

-- Notifications reçues du fournisseur : une ligne par identifiant d'événement => traitement unique (idempotence) et trace des rejeux.
-- On ne conserve PAS le contenu brut (données personnelles possibles) : seulement son empreinte.
CREATE TABLE provider_webhook_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider ~ '^[a-z][a-z0-9_]{1,29}$'),
  event_id text NOT NULL CHECK (char_length(event_id) BETWEEN 1 AND 200),
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  outcome text NOT NULL CHECK (outcome IN ('applied','ignored','mismatch','unknown_transaction')),
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (church_id, provider, event_id)
);
ALTER TABLE provider_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_webhook_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON provider_webhook_events USING (church_id = app_current_church()) WITH CHECK (church_id = app_current_church());
GRANT SELECT, INSERT ON provider_webhook_events TO app_user;   -- journal en ajout seul
