import { Effect } from "effect"
import { SqlClient } from "effect/sql"

const tenantTables: ReadonlyArray<string> = [
  "users",
  "mock_idp_identities",
  "audit_logs",
  "tenant_settings",
  "products",
  "skus",
  "warehouses",
  "inventory",
  "inventory_reservations",
  "inventory_movements",
  "product_reviews",
  "carts",
  "cart_items",
  "orders",
  "order_items",
  "order_events",
  "payments",
  "payment_callbacks",
  "payment_transitions",
  "refunds",
  "shipments",
  "ledger_transactions",
  "ledger_entries",
  "channel_transactions",
  "outbox_events",
  "processed_events",
  "reconciliation_runs",
  "reconciliation_exceptions",
  "merchant_applications",
  "merchant_qualifications"
]

const statements: ReadonlyArray<string> = [
  `DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
      CREATE ROLE app_user LOGIN PASSWORD 'app_user' NOSUPERUSER NOBYPASSRLS NOINHERIT;
    END IF;
  END $$`,
  `CREATE TABLE tenants (
    id text PRIMARY KEY,
    slug text NOT NULL UNIQUE,
    name text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('platform', 'merchant')),
    status text NOT NULL CHECK (status IN ('pending', 'active', 'suspended', 'rejected')),
    provision_key text UNIQUE,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE platform_settings (
    key text PRIMARY KEY,
    value jsonb NOT NULL,
    updated_at_ms bigint NOT NULL,
    updated_by text NOT NULL
  )`,
  `CREATE TABLE users (
    id text PRIMARY KEY,
    tenant_id text NOT NULL REFERENCES tenants(id),
    subject text NOT NULL UNIQUE,
    email text NOT NULL,
    name text NOT NULL,
    roles jsonb NOT NULL,
    created_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, email)
  )`,
  `CREATE TABLE mock_idp_identities (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    username text NOT NULL UNIQUE,
    password_hash text NOT NULL,
    subject text NOT NULL UNIQUE,
    email text NOT NULL,
    name text NOT NULL,
    roles jsonb NOT NULL,
    created_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE audit_logs (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    actor_id text NOT NULL,
    actor_tenant_id text NOT NULL,
    action text NOT NULL,
    object_type text NOT NULL,
    object_id text NOT NULL,
    result text NOT NULL CHECK (result IN ('success', 'failure')),
    request_id text NOT NULL,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at_ms bigint NOT NULL
  )`,
  `CREATE INDEX audit_logs_tenant_created_idx ON audit_logs (tenant_id, created_at_ms DESC)`,
  `CREATE TABLE tenant_settings (
    tenant_id text NOT NULL,
    key text NOT NULL,
    value jsonb NOT NULL,
    updated_at_ms bigint NOT NULL,
    updated_by text NOT NULL,
    PRIMARY KEY (tenant_id, key)
  )`,
  `CREATE TABLE products (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    title text NOT NULL,
    description text NOT NULL,
    status text NOT NULL CHECK (status IN ('draft', 'pending_review', 'approved', 'rejected')),
    review_note text,
    idempotency_key text NOT NULL,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, idempotency_key)
  )`,
  `CREATE TABLE skus (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    product_id text NOT NULL REFERENCES products(id),
    code text NOT NULL,
    name text NOT NULL,
    price_cents integer NOT NULL CHECK (price_cents >= 0),
    currency text NOT NULL,
    status text NOT NULL CHECK (status IN ('active', 'inactive')),
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, code)
  )`,
  `CREATE INDEX skus_tenant_product_idx ON skus (tenant_id, product_id)`,
  `CREATE TABLE warehouses (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    created_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, code)
  )`,
  `CREATE TABLE inventory (
    tenant_id text NOT NULL,
    sku_id text NOT NULL REFERENCES skus(id),
    warehouse_id text NOT NULL REFERENCES warehouses(id),
    on_hand integer NOT NULL CHECK (on_hand >= 0),
    reserved integer NOT NULL CHECK (reserved >= 0),
    available integer NOT NULL CHECK (available >= 0),
    PRIMARY KEY (tenant_id, sku_id, warehouse_id),
    CHECK (on_hand = reserved + available)
  )`,
  `CREATE TABLE inventory_reservations (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    order_id text NOT NULL,
    sku_id text NOT NULL,
    warehouse_id text NOT NULL,
    qty integer NOT NULL CHECK (qty > 0),
    status text NOT NULL CHECK (status IN ('active', 'confirmed', 'released')),
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, order_id, sku_id, warehouse_id)
  )`,
  `CREATE INDEX inventory_reservations_tenant_order_idx ON inventory_reservations (tenant_id, order_id)`,
  `CREATE TABLE inventory_movements (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    sku_id text NOT NULL,
    warehouse_id text NOT NULL,
    order_id text,
    type text NOT NULL CHECK (type IN ('reserve', 'confirm', 'release', 'restock', 'receive')),
    qty integer NOT NULL CHECK (qty > 0),
    on_hand_after integer NOT NULL,
    reserved_after integer NOT NULL,
    available_after integer NOT NULL,
    idempotency_key text,
    created_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, idempotency_key)
  )`,
  `CREATE INDEX inventory_movements_tenant_sku_idx ON inventory_movements (tenant_id, sku_id, created_at_ms DESC)`,
  `CREATE TABLE product_reviews (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    product_id text NOT NULL,
    decision text NOT NULL CHECK (decision IN ('approved', 'rejected')),
    note text NOT NULL,
    reviewer_id text NOT NULL,
    created_at_ms bigint NOT NULL
  )`,
  `CREATE INDEX product_reviews_tenant_product_idx ON product_reviews (tenant_id, product_id)`,
  `CREATE TABLE carts (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    customer_id text NOT NULL,
    status text NOT NULL CHECK (status IN ('open', 'checked_out')),
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE UNIQUE INDEX carts_one_open_per_customer ON carts (tenant_id, customer_id) WHERE status = 'open'`,
  `CREATE TABLE cart_items (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    cart_id text NOT NULL REFERENCES carts(id),
    sku_id text NOT NULL REFERENCES skus(id),
    qty integer NOT NULL CHECK (qty > 0),
    unit_price_cents integer NOT NULL CHECK (unit_price_cents >= 0),
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, cart_id, sku_id)
  )`,
  `CREATE TABLE orders (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    order_no text NOT NULL,
    customer_id text NOT NULL,
    cart_id text,
    status text NOT NULL CHECK (status IN ('created', 'pending_payment', 'paid', 'fulfilling', 'completed', 'cancelled', 'refunding', 'refunded')),
    currency text NOT NULL,
    subtotal_cents integer NOT NULL CHECK (subtotal_cents >= 0),
    discount_cents integer NOT NULL CHECK (discount_cents >= 0),
    payable_cents integer NOT NULL CHECK (payable_cents >= 0),
    paid_cents integer NOT NULL DEFAULT 0 CHECK (paid_cents >= 0),
    commission_cents integer NOT NULL DEFAULT 0 CHECK (commission_cents >= 0),
    refunded_cents integer NOT NULL DEFAULT 0 CHECK (refunded_cents >= 0),
    refunded_commission_cents integer NOT NULL DEFAULT 0 CHECK (refunded_commission_cents >= 0),
    refunded_receivable_cents integer NOT NULL DEFAULT 0 CHECK (refunded_receivable_cents >= 0),
    coupon_code text,
    pre_refund_status text,
    cancel_reason text,
    idempotency_key text NOT NULL,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL,
    paid_at_ms bigint,
    UNIQUE (tenant_id, idempotency_key),
    UNIQUE (tenant_id, order_no),
    CHECK (refunded_cents <= paid_cents),
    CHECK (refunded_commission_cents <= commission_cents),
    CHECK (refunded_cents = refunded_commission_cents + refunded_receivable_cents)
  )`,
  `CREATE INDEX orders_tenant_created_idx ON orders (tenant_id, created_at_ms DESC)`,
  `CREATE INDEX orders_tenant_customer_idx ON orders (tenant_id, customer_id, created_at_ms DESC)`,
  `CREATE INDEX orders_tenant_status_idx ON orders (tenant_id, status)`,
  `CREATE TABLE order_items (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    order_id text NOT NULL REFERENCES orders(id),
    sku_id text NOT NULL,
    warehouse_id text NOT NULL,
    qty integer NOT NULL CHECK (qty > 0),
    unit_price_cents integer NOT NULL CHECK (unit_price_cents >= 0),
    product_title text NOT NULL,
    sku_name text NOT NULL,
    restocked boolean NOT NULL DEFAULT false,
    created_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, order_id, sku_id, warehouse_id)
  )`,
  `CREATE INDEX order_items_tenant_order_idx ON order_items (tenant_id, order_id)`,
  `CREATE TABLE order_events (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    order_id text NOT NULL REFERENCES orders(id),
    event_type text NOT NULL,
    from_status text NOT NULL,
    to_status text NOT NULL,
    payload jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at_ms bigint NOT NULL
  )`,
  `CREATE INDEX order_events_tenant_order_idx ON order_events (tenant_id, order_id, created_at_ms)`,
  `CREATE TABLE payments (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    order_id text NOT NULL REFERENCES orders(id),
    provider text NOT NULL,
    provider_payment_id text NOT NULL,
    amount_cents integer NOT NULL CHECK (amount_cents > 0),
    currency text NOT NULL,
    status text NOT NULL CHECK (status IN ('initiated', 'created', 'paid', 'captured', 'refunded')),
    idempotency_key text NOT NULL,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL,
    captured_at_ms bigint,
    UNIQUE (tenant_id, order_id),
    UNIQUE (tenant_id, idempotency_key)
  )`,
  `CREATE TABLE payment_callbacks (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    provider text NOT NULL,
    event_id text NOT NULL,
    idempotency_key text NOT NULL,
    payment_id text NOT NULL REFERENCES payments(id),
    event_type text NOT NULL CHECK (event_type IN ('payment.created', 'payment.paid', 'payment.captured')),
    payload jsonb NOT NULL,
    status text NOT NULL CHECK (status IN ('buffered', 'applied', 'stale_ignored')),
    received_at_ms bigint NOT NULL,
    applied_at_ms bigint,
    UNIQUE (tenant_id, provider, event_id),
    UNIQUE (tenant_id, provider, idempotency_key)
  )`,
  `CREATE INDEX payment_callbacks_tenant_payment_idx ON payment_callbacks (tenant_id, payment_id, received_at_ms)`,
  `CREATE TABLE payment_transitions (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    payment_id text NOT NULL REFERENCES payments(id),
    event_id text NOT NULL,
    from_status text NOT NULL,
    to_status text NOT NULL,
    created_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, payment_id, to_status)
  )`,
  `CREATE TABLE refunds (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    order_id text NOT NULL REFERENCES orders(id),
    payment_id text NOT NULL REFERENCES payments(id),
    amount_cents integer NOT NULL CHECK (amount_cents > 0),
    reason text NOT NULL CHECK (reason IN ('full', 'partial', 'timeout')),
    status text NOT NULL CHECK (status IN ('requested', 'succeeded', 'failed')),
    provider_refund_id text,
    commission_reversal_cents integer NOT NULL CHECK (commission_reversal_cents >= 0),
    receivable_reversal_cents integer NOT NULL CHECK (receivable_reversal_cents >= 0),
    idempotency_key text NOT NULL,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, idempotency_key),
    CHECK (amount_cents = commission_reversal_cents + receivable_reversal_cents)
  )`,
  `CREATE INDEX refunds_tenant_order_idx ON refunds (tenant_id, order_id, created_at_ms)`,
  `CREATE TABLE shipments (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    order_id text NOT NULL REFERENCES orders(id),
    payment_id text NOT NULL,
    status text NOT NULL CHECK (status IN ('pending', 'delivered')),
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, order_id)
  )`,
  `CREATE TABLE ledger_transactions (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('payment', 'refund')),
    order_id text NOT NULL,
    payment_id text NOT NULL,
    refund_id text,
    amount_cents integer NOT NULL CHECK (amount_cents > 0),
    idempotency_key text NOT NULL,
    created_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, idempotency_key)
  )`,
  `CREATE INDEX ledger_transactions_tenant_created_idx ON ledger_transactions (tenant_id, created_at_ms)`,
  `CREATE INDEX ledger_transactions_tenant_order_idx ON ledger_transactions (tenant_id, order_id)`,
  `CREATE TABLE ledger_entries (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    transaction_id text NOT NULL REFERENCES ledger_transactions(id),
    account text NOT NULL CHECK (account IN ('user_payment', 'platform_commission', 'merchant_receivable', 'refund')),
    direction text NOT NULL CHECK (direction IN ('debit', 'credit')),
    amount_cents integer NOT NULL CHECK (amount_cents > 0),
    created_at_ms bigint NOT NULL
  )`,
  `CREATE INDEX ledger_entries_tenant_transaction_idx ON ledger_entries (tenant_id, transaction_id)`,
  `CREATE OR REPLACE FUNCTION fox_ledger_balance_check() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE
      debit_total bigint;
      credit_total bigint;
      entry_count bigint;
    BEGIN
      SELECT
        COALESCE(SUM(CASE WHEN direction = 'debit' THEN amount_cents ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount_cents ELSE 0 END), 0),
        COUNT(*)
      INTO debit_total, credit_total, entry_count
      FROM ledger_entries
      WHERE transaction_id = NEW.transaction_id AND tenant_id = NEW.tenant_id;
      IF entry_count < 2 OR debit_total <> credit_total OR debit_total = 0 THEN
        RAISE EXCEPTION 'unbalanced ledger transaction % (debit=%, credit=%, entries=%)', NEW.transaction_id, debit_total, credit_total, entry_count;
      END IF;
      RETURN NULL;
    END $$`,
  `CREATE CONSTRAINT TRIGGER ledger_entries_balance_trg
    AFTER INSERT ON ledger_entries
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION fox_ledger_balance_check()`,
  `CREATE TABLE channel_transactions (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    provider text NOT NULL,
    provider_txn_id text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('payment', 'refund')),
    order_id text NOT NULL,
    payment_id text NOT NULL,
    refund_id text,
    amount_cents integer NOT NULL CHECK (amount_cents <> 0),
    created_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, provider, provider_txn_id)
  )`,
  `CREATE INDEX channel_transactions_tenant_order_idx ON channel_transactions (tenant_id, order_id)`,
  `CREATE INDEX channel_transactions_tenant_created_idx ON channel_transactions (tenant_id, created_at_ms)`,
  `CREATE TABLE outbox_events (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    event_id text NOT NULL,
    event_type text NOT NULL,
    aggregate_type text NOT NULL,
    aggregate_id text NOT NULL,
    payload jsonb NOT NULL,
    status text NOT NULL CHECK (status IN ('pending', 'processing', 'delivered', 'dead_letter')),
    attempts integer NOT NULL DEFAULT 0,
    max_attempts integer NOT NULL DEFAULT 5,
    next_attempt_at_ms bigint NOT NULL,
    locked_at_ms bigint,
    last_error text,
    created_at_ms bigint NOT NULL,
    delivered_at_ms bigint,
    UNIQUE (tenant_id, event_id)
  )`,
  `CREATE INDEX outbox_events_tenant_status_next_idx ON outbox_events (tenant_id, status, next_attempt_at_ms)`,
  `CREATE TABLE processed_events (
    tenant_id text NOT NULL,
    consumer text NOT NULL,
    event_id text NOT NULL,
    processed_at_ms bigint NOT NULL,
    PRIMARY KEY (tenant_id, consumer, event_id)
  )`,
  `CREATE TABLE reconciliation_runs (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    business_date text NOT NULL,
    channel_net_cents integer NOT NULL,
    ledger_net_cents integer NOT NULL,
    orders_net_cents integer NOT NULL,
    exception_count integer NOT NULL,
    status text NOT NULL CHECK (status IN ('matched', 'exceptions')),
    created_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, business_date)
  )`,
  `CREATE TABLE reconciliation_exceptions (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    run_id text NOT NULL REFERENCES reconciliation_runs(id),
    order_id text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('missing_in_channel', 'missing_in_ledger', 'missing_in_orders', 'net_mismatch')),
    channel_net_cents integer,
    ledger_net_cents integer,
    orders_net_cents integer,
    detail text NOT NULL,
    created_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, run_id, order_id, kind)
  )`,
  `CREATE INDEX reconciliation_exceptions_tenant_run_idx ON reconciliation_exceptions (tenant_id, run_id)`,
  `CREATE TABLE merchant_applications (
    id text PRIMARY KEY,
    tenant_id text NOT NULL UNIQUE REFERENCES tenants(id),
    company_name text NOT NULL,
    contact_email text NOT NULL,
    qualification jsonb NOT NULL,
    status text NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
    review_note text,
    reviewed_by text,
    idempotency_key text NOT NULL,
    submitted_at_ms bigint NOT NULL,
    reviewed_at_ms bigint,
    UNIQUE (tenant_id, idempotency_key)
  )`,
  `CREATE TABLE merchant_qualifications (
    tenant_id text PRIMARY KEY REFERENCES tenants(id),
    license_no text NOT NULL,
    license_type text NOT NULL,
    status text NOT NULL CHECK (status IN ('pending', 'verified', 'rejected')),
    note text,
    updated_at_ms bigint NOT NULL
  )`
]

const rlsStatements: ReadonlyArray<string> = tenantTables.flatMap((table) => [
  `ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`,
  `CREATE POLICY ${table}_tenant_isolation ON ${table} FOR ALL TO app_user USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true))`
])

const grantStatements: ReadonlyArray<string> = [
  `GRANT USAGE ON SCHEMA public TO app_user`,
  `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user`
]

export default Effect.gen(function*() {
  const sql = yield* SqlClient.SqlClient

  for (const statement of statements) {
    yield* sql.unsafe(statement)
  }

  for (const table of tenantTables) {
    yield* sql.unsafe(`CREATE INDEX ${table}_tenant_idx ON ${table} (tenant_id)`)
  }

  for (const statement of rlsStatements) {
    yield* sql.unsafe(statement)
  }

  for (const statement of grantStatements) {
    yield* sql.unsafe(statement)
  }
})
