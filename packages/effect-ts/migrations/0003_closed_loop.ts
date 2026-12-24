import { Effect } from "effect"
import { SqlClient } from "effect/sql"

const tenantTables: ReadonlyArray<string> = [
  "shop_profiles",
  "customer_addresses",
  "customer_favorites",
  "customer_reviews",
  "refund_requests",
  "settlement_statements",
  "withdrawals"
]

const defaultRootId = "cat-general"
const defaultLeafId = "cat-general-default"

const statements: ReadonlyArray<string> = [
  `CREATE TABLE categories (
    id text PRIMARY KEY,
    parent_id text REFERENCES categories(id),
    slug text NOT NULL UNIQUE,
    name text NOT NULL,
    sort integer NOT NULL DEFAULT 0,
    active boolean NOT NULL DEFAULT true,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL,
    CHECK (parent_id IS NULL OR parent_id <> id)
  )`,
  `CREATE INDEX categories_parent_sort_idx ON categories (parent_id, sort, id)`,
  `CREATE TABLE banners (
    id text PRIMARY KEY,
    title text NOT NULL,
    image_url text NOT NULL,
    link_type text NOT NULL CHECK (link_type IN ('none', 'category', 'product', 'shop', 'search')),
    link_target text,
    sort integer NOT NULL DEFAULT 0,
    active boolean NOT NULL DEFAULT true,
    start_at_ms bigint,
    end_at_ms bigint,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL,
    CHECK (start_at_ms IS NULL OR end_at_ms IS NULL OR end_at_ms > start_at_ms)
  )`,
  `CREATE TABLE recommendation_slots (
    id text PRIMARY KEY,
    key text NOT NULL UNIQUE,
    title text NOT NULL,
    sort integer NOT NULL DEFAULT 0,
    active boolean NOT NULL DEFAULT true,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE recommendation_items (
    slot_id text NOT NULL REFERENCES recommendation_slots(id) ON DELETE CASCADE,
    product_id text NOT NULL,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    PRIMARY KEY (slot_id, product_id)
  )`,
  `CREATE TABLE activity_sections (
    id text PRIMARY KEY,
    title text NOT NULL,
    tag text NOT NULL,
    description text NOT NULL,
    sort integer NOT NULL DEFAULT 0,
    active boolean NOT NULL DEFAULT true,
    start_at_ms bigint,
    end_at_ms bigint,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL,
    CHECK (start_at_ms IS NULL OR end_at_ms IS NULL OR end_at_ms > start_at_ms)
  )`,
  `CREATE TABLE activity_section_products (
    section_id text NOT NULL REFERENCES activity_sections(id) ON DELETE CASCADE,
    product_id text NOT NULL,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    PRIMARY KEY (section_id, product_id)
  )`,
  `CREATE TABLE shop_profiles (
    tenant_id text PRIMARY KEY REFERENCES tenants(id),
    display_name text NOT NULL,
    logo_url text,
    announcement text,
    updated_by text NOT NULL,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE customer_addresses (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    customer_id text NOT NULL,
    recipient_name text NOT NULL,
    phone text NOT NULL,
    province text NOT NULL,
    city text NOT NULL,
    district text NOT NULL,
    detail text NOT NULL,
    is_default boolean NOT NULL DEFAULT false,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE UNIQUE INDEX customer_addresses_one_default ON customer_addresses (tenant_id, customer_id) WHERE is_default`,
  `CREATE INDEX customer_addresses_customer_idx ON customer_addresses (tenant_id, customer_id, created_at_ms)`,
  `CREATE TABLE customer_favorites (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    customer_id text NOT NULL,
    product_id text NOT NULL,
    created_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, customer_id, product_id)
  )`,
  `CREATE TABLE customer_reviews (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    customer_id text NOT NULL,
    order_id text NOT NULL,
    order_item_id text NOT NULL,
    product_id text NOT NULL,
    merchant_tenant_id text NOT NULL,
    rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
    content text NOT NULL CHECK (length(btrim(content)) > 0),
    created_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, order_item_id)
  )`,
  `CREATE INDEX customer_reviews_product_idx ON customer_reviews (merchant_tenant_id, product_id, created_at_ms DESC)`,
  `CREATE INDEX customer_reviews_customer_idx ON customer_reviews (tenant_id, customer_id, created_at_ms DESC)`,
  `CREATE TABLE refund_requests (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    order_id text NOT NULL REFERENCES orders(id),
    customer_id text NOT NULL,
    amount_cents integer NOT NULL CHECK (amount_cents > 0),
    reason text NOT NULL,
    status text NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
    decision_note text,
    decided_by text,
    decided_at_ms bigint,
    refund_id text,
    idempotency_key text NOT NULL,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, idempotency_key)
  )`,
  `CREATE INDEX refund_requests_order_idx ON refund_requests (tenant_id, order_id, created_at_ms)`,
  `CREATE INDEX refund_requests_status_idx ON refund_requests (tenant_id, status, created_at_ms)`,
  `CREATE TABLE settlement_statements (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    reconciliation_run_id text NOT NULL REFERENCES reconciliation_runs(id),
    business_date text NOT NULL,
    amount_cents integer NOT NULL CHECK (amount_cents > 0),
    status text NOT NULL CHECK (status IN ('pending', 'confirmed')),
    confirmed_by text,
    confirmed_at_ms bigint,
    ledger_transaction_id text,
    created_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, reconciliation_run_id),
    UNIQUE (tenant_id, business_date)
  )`,
  `CREATE INDEX settlement_statements_status_idx ON settlement_statements (tenant_id, status, created_at_ms)`,
  `CREATE TABLE withdrawals (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    amount_cents integer NOT NULL CHECK (amount_cents > 0),
    status text NOT NULL CHECK (status IN ('requested', 'paid', 'rejected')),
    payout_ref text,
    decision_note text,
    decided_by text,
    decided_at_ms bigint,
    ledger_transaction_id text,
    idempotency_key text NOT NULL,
    requested_by text NOT NULL,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, idempotency_key)
  )`,
  `CREATE INDEX withdrawals_status_idx ON withdrawals (tenant_id, status, created_at_ms)`,
  `INSERT INTO categories (id, parent_id, slug, name, sort, active, created_at_ms, updated_at_ms)
   VALUES ('${defaultRootId}', NULL, 'general', '默认分类', 0, true, 0, 0)
   ON CONFLICT (id) DO NOTHING`,
  `INSERT INTO categories (id, parent_id, slug, name, sort, active, created_at_ms, updated_at_ms)
   VALUES ('${defaultLeafId}', '${defaultRootId}', 'general-default', '默认二级分类', 0, true, 0, 0)
   ON CONFLICT (id) DO NOTHING`,
  `ALTER TABLE products ADD COLUMN category_id text REFERENCES categories(id)`,
  `UPDATE products SET category_id = '${defaultLeafId}' WHERE category_id IS NULL`,
  `ALTER TABLE shipments ADD COLUMN carrier text`,
  `ALTER TABLE shipments ADD COLUMN tracking_no text`,
  `ALTER TABLE shipments DROP CONSTRAINT shipments_status_check`,
  `ALTER TABLE shipments ADD CONSTRAINT shipments_status_check CHECK (status IN ('pending', 'shipped', 'delivered'))`,
  `ALTER TABLE orders ADD COLUMN address_recipient text`,
  `ALTER TABLE orders ADD COLUMN address_phone text`,
  `ALTER TABLE orders ADD COLUMN address_province text`,
  `ALTER TABLE orders ADD COLUMN address_city text`,
  `ALTER TABLE orders ADD COLUMN address_district text`,
  `ALTER TABLE orders ADD COLUMN address_detail text`,
  `ALTER TABLE orders DROP CONSTRAINT orders_status_check`,
  `ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (status IN ('created', 'pending_payment', 'paid', 'fulfilling', 'shipped', 'completed', 'cancelled', 'refunding', 'refunded'))`,
  `ALTER TABLE ledger_transactions DROP CONSTRAINT ledger_transactions_kind_check`,
  `ALTER TABLE ledger_transactions ADD CONSTRAINT ledger_transactions_kind_check CHECK (kind IN ('payment', 'refund', 'settlement', 'withdrawal'))`,
  `ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_account_check`,
  `ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_account_check CHECK (account IN ('user_payment', 'platform_commission', 'merchant_receivable', 'refund', 'merchant_balance', 'merchant_payout'))`,
  `INSERT INTO shop_profiles (tenant_id, display_name, logo_url, announcement, updated_by, created_at_ms, updated_at_ms)
   SELECT id, name, NULL, NULL, 'migration', created_at_ms, updated_at_ms
   FROM tenants WHERE kind = 'merchant'
   ON CONFLICT (tenant_id) DO NOTHING`
]

const rlsStatements: ReadonlyArray<string> = tenantTables.flatMap((table) => [
  `ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`,
  `CREATE POLICY ${table}_tenant_isolation ON ${table} FOR ALL TO app_user USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true))`
])

const globalTables: ReadonlyArray<string> = [
  "categories",
  "banners",
  "recommendation_slots",
  "recommendation_items",
  "activity_sections",
  "activity_section_products"
]

const grantStatements: ReadonlyArray<string> = [
  `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user`,
  ...globalTables.map(
    (table) => `GRANT SELECT ON ${table} TO app_user`
  )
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
