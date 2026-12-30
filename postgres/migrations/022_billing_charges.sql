-- Migration: Other charges in a billing period
-- Description: billing_charges holds them, and billing_lines gets the kind
--              "charge" for those of a closed period.

-- Other charges (hangar rent, rentals, fees…) added to a billing period. They
-- are billed with the period's flights, on the same invoice.
CREATE TABLE IF NOT EXISTS billing_charges (
  id SERIAL PRIMARY KEY,
  period_id INT NOT NULL REFERENCES billing_periods (id) ON DELETE CASCADE,
  payer_key TEXT NOT NULL, -- as in billing_payers
  payer_name TEXT NOT NULL,
  user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  line_date DATE,
  description TEXT NOT NULL,
  quantity NUMERIC(10, 2) NOT NULL,
  unit TEXT NOT NULL,
  unit_cents INT NOT NULL,
  amount_cents INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by TEXT REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_billing_charges_period ON billing_charges (period_id);

ALTER TABLE billing_lines DROP CONSTRAINT IF EXISTS billing_lines_kind_check;
ALTER TABLE billing_lines ADD CONSTRAINT billing_lines_kind_check
  CHECK (kind IN ('flight', 'minimum', 'credit', 'adjustment', 'unbilled', 'charge'));

GRANT SELECT, INSERT, UPDATE, DELETE ON billing_charges TO :app_user;
GRANT USAGE, SELECT ON SEQUENCE billing_charges_id_seq TO :app_user;
