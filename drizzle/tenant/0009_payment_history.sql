CREATE TYPE payment_history_action AS ENUM ('initial_close', 'payment_update', 'credit_collected');

CREATE TABLE order_payment_history (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id    UUID NOT NULL,
  action      payment_history_action NOT NULL,
  payments_before JSONB,
  payments_after  JSONB NOT NULL,
  payment_notes   TEXT,
  changed_by  UUID,
  changed_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_oph_order_id ON order_payment_history(order_id);
