-- Lot 12 : boutique, dons, paiements MANUELS à vérifier, rapprochement.
-- Principe : rien n'est « payé » ou « confirmé » sans validation par une personne autorisée (permission payments.verify).
-- Aucun fournisseur de paiement en ligne n'est branché (voir docs/DECISIONS.md ADR-015) : pas de numéro de carte, pas de secret ici.
-- Les enregistrements financiers sont conservés (obligations comptables) mais détachés du compte à sa suppression (user_id SET NULL, coordonnées effacées).
INSERT INTO permissions VALUES
  ('shop.write', 'Gérer le catalogue, le stock et les commandes'),
  ('payments.verify', 'Vérifier, confirmer ou rejeter les paiements et dons, rapprochement')
ON CONFLICT DO NOTHING;

-- Attribution aux rôles existants (les nouvelles églises reçoivent ces droits par create-church.mjs).
INSERT INTO role_permissions(church_id, role_id, permission_code)
SELECT r.church_id, r.id, p.code FROM roles r
  JOIN (VALUES ('church_admin','shop.write'), ('treasurer','payments.verify'), ('treasurer','finance.read'), ('treasurer','shop.write')) AS p(role_code, code) ON p.role_code = r.code
ON CONFLICT DO NOTHING;

-- Moyens de paiement configurables par l'église : instructions affichées au fidèle (paiement hors application).
CREATE TABLE payment_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (code IN ('moncash','natcash','paypal','bank_transfer','zelle','cash','other')),
  label text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 80),
  instructions text NOT NULL DEFAULT '' CHECK (char_length(instructions) <= 2000),   -- ex. numéro à créditer : public par nature, jamais un secret
  enabled boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, church_id)
);
CREATE INDEX payment_methods_idx ON payment_methods(church_id, enabled, sort_order);

CREATE TABLE products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 150),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 3000),
  category text NOT NULL DEFAULT '' CHECK (char_length(category) <= 60),
  price_cents int NOT NULL CHECK (price_cents >= 0 AND price_cents <= 100000000),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  image_url text CHECK (image_url IS NULL OR image_url ~ '^https://[^[:space:]]+$'),
  stock int CHECK (stock IS NULL OR stock >= 0),            -- NULL = illimité
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, church_id)
);
CREATE INDEX products_idx ON products(church_id, status, category);

CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending_payment' CHECK (status IN ('pending_payment','payment_to_verify','paid','ready','completed','cancelled')),
  total_cents int NOT NULL CHECK (total_cents >= 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  fulfillment text NOT NULL CHECK (fulfillment IN ('pickup','delivery')),
  contact_name text NOT NULL DEFAULT '' CHECK (char_length(contact_name) <= 120),
  contact_phone text NOT NULL DEFAULT '' CHECK (char_length(contact_phone) <= 40),
  delivery_address text NOT NULL DEFAULT '' CHECK (char_length(delivery_address) <= 300),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, church_id)
);
CREATE INDEX orders_idx ON orders(church_id, status, created_at DESC);
CREATE INDEX orders_user_idx ON orders(church_id, user_id, created_at DESC);

CREATE TABLE order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  order_id uuid NOT NULL,
  product_id uuid,
  name text NOT NULL,                                       -- instantané : le prix et le nom au moment de la commande
  unit_price_cents int NOT NULL CHECK (unit_price_cents >= 0),
  quantity int NOT NULL CHECK (quantity BETWEEN 1 AND 100),
  FOREIGN KEY (order_id, church_id) REFERENCES orders(id, church_id) ON DELETE CASCADE,
  FOREIGN KEY (product_id, church_id) REFERENCES products(id, church_id) ON DELETE SET NULL (product_id)
);
CREATE INDEX order_items_idx ON order_items(church_id, order_id);

CREATE TABLE donations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  amount_cents int NOT NULL CHECK (amount_cents > 0 AND amount_cents <= 100000000),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  fund text NOT NULL DEFAULT 'general' CHECK (fund IN ('general','quete','denier','intention_messe','construction','charity','other')),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 300),
  status text NOT NULL DEFAULT 'to_verify' CHECK (status IN ('to_verify','confirmed','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, church_id)
);
CREATE INDEX donations_idx ON donations(church_id, status, created_at DESC);

-- Transaction = une tentative de paiement rattachée à une commande OU à un don. Le fidèle déclare (référence, date) ; la vérification est humaine.
CREATE TABLE payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  order_id uuid,
  donation_id uuid,
  method_id uuid,
  amount_cents int NOT NULL CHECK (amount_cents > 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  payer_reference text NOT NULL DEFAULT '' CHECK (char_length(payer_reference) <= 120),   -- référence/numéro de transaction déclaré par le fidèle
  status text NOT NULL DEFAULT 'to_verify' CHECK (status IN ('to_verify','confirmed','rejected','refunded')),
  verified_by uuid REFERENCES users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  reject_reason text NOT NULL DEFAULT '' CHECK (char_length(reject_reason) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, church_id),
  CHECK ((order_id IS NOT NULL)::int + (donation_id IS NOT NULL)::int = 1),
  FOREIGN KEY (order_id, church_id) REFERENCES orders(id, church_id) ON DELETE CASCADE,
  FOREIGN KEY (donation_id, church_id) REFERENCES donations(id, church_id) ON DELETE CASCADE,
  FOREIGN KEY (method_id, church_id) REFERENCES payment_methods(id, church_id) ON DELETE SET NULL (method_id)
);
CREATE INDEX payment_transactions_idx ON payment_transactions(church_id, status, created_at DESC);
-- Une même référence de paiement ne peut pas confirmer deux fois (anti-double-comptage), par moyen de paiement.
CREATE UNIQUE INDEX payment_transactions_ref_uq ON payment_transactions(church_id, method_id, lower(payer_reference))
  WHERE payer_reference <> '' AND status IN ('to_verify','confirmed');

-- Journal des changements d'état (jamais modifié ni supprimé par l'application).
CREATE TABLE payment_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  church_id uuid NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  transaction_id uuid NOT NULL,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  event text NOT NULL CHECK (event IN ('declared','confirmed','rejected','refunded','cancelled')),
  detail text NOT NULL DEFAULT '' CHECK (char_length(detail) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (transaction_id, church_id) REFERENCES payment_transactions(id, church_id) ON DELETE CASCADE
);
CREATE INDEX payment_events_idx ON payment_events(church_id, transaction_id, created_at);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['payment_methods','products','orders','order_items','donations','payment_transactions','payment_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (church_id = app_current_church()) WITH CHECK (church_id = app_current_church())', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON payment_methods, products TO app_user;
GRANT SELECT, INSERT, UPDATE ON orders, order_items, donations, payment_transactions TO app_user;
GRANT SELECT, INSERT ON payment_events TO app_user;
GRANT DELETE ON orders, order_items TO app_user;   -- jamais de DELETE sur donations / payment_transactions / payment_events
