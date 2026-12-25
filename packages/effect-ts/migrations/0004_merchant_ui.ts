import { Effect } from "effect"
import { SqlClient } from "effect/sql"

const tenantTables: ReadonlyArray<string> = [
  "merchant_subaccounts",
  "merchant_todos",
  "merchant_staff_profiles",
  "merchant_staff_requests",
  "merchant_staff_expenses",
  "merchant_payslips",
  "merchant_completeness_records",
  "merchant_completeness_items",
  "merchant_ledger_books",
  "merchant_ledger_accounts",
  "merchant_ledger_docs",
  "merchant_ledger_periods",
  "merchant_doc_templates",
  "merchant_doc_template_versions",
  "merchant_collab_items",
  "merchant_chat_conversations",
  "merchant_chat_messages",
  "merchant_offline_devices",
  "merchant_offline_rules",
  "merchant_offline_records",
  "merchant_campaigns",
  "merchant_campaign_templates",
  "merchant_group_buys",
  "merchant_group_buy_members",
  "merchant_coupon_grants",
  "merchant_suppliers",
  "merchant_purchases",
  "merchant_contracts",
  "merchant_contract_events",
  "merchant_contract_templates",
  "merchant_crm_profiles",
  "merchant_crm_followups",
  "merchant_review_replies",
  "merchant_review_tags",
  "merchant_kpi_cards",
  "merchant_distribution_stats",
  "merchant_dashboard_trend",
  "merchant_dashboard_hot_products",
  "merchant_settings_qualifications"
]

const keyedTables: ReadonlyArray<string> = [
  "merchant_contract_quota",
  "merchant_shop_settings",
  "merchant_notification_settings",
  "merchant_review_settings"
]

const statements: ReadonlyArray<string> = [
  `ALTER TABLE mock_idp_identities ADD COLUMN disabled boolean NOT NULL DEFAULT false`,
  `CREATE TABLE merchant_subaccounts (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    user_id text NOT NULL,
    name text NOT NULL,
    username text NOT NULL,
    role text NOT NULL,
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, user_id),
    UNIQUE (tenant_id, username)
  )`,
  `CREATE TABLE merchant_todos (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    icon text NOT NULL,
    title text NOT NULL,
    detail text NOT NULL,
    time_label text NOT NULL,
    done boolean NOT NULL DEFAULT false,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_staff_profiles (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    user_id text NOT NULL,
    name text NOT NULL,
    employee_no text NOT NULL,
    dept text NOT NULL,
    position text NOT NULL,
    joined_at text NOT NULL,
    employment_type text NOT NULL,
    completeness_pct integer NOT NULL DEFAULT 0,
    phone text NOT NULL,
    emergency_contact text NOT NULL DEFAULT '',
    bank_card text NOT NULL DEFAULT '',
    id_docs text NOT NULL DEFAULT '',
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, user_id)
  )`,
  `CREATE TABLE merchant_staff_requests (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    user_id text NOT NULL,
    type text NOT NULL,
    period text NOT NULL,
    duration text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT '待审核',
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_staff_expenses (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    user_id text NOT NULL,
    doc_no text NOT NULL,
    reason text NOT NULL,
    amount_cents integer NOT NULL CHECK (amount_cents > 0),
    status text NOT NULL DEFAULT '待审核',
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_payslips (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    user_id text NOT NULL,
    month text NOT NULL,
    base_cents integer NOT NULL,
    piece_cents integer NOT NULL,
    overtime_cents integer NOT NULL,
    allowance_cents integer NOT NULL,
    deduction_cents integer NOT NULL,
    gross_cents integer NOT NULL,
    net_cents integer NOT NULL,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_completeness_records (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    dept text NOT NULL,
    owner text NOT NULL,
    metric_pct integer NOT NULL,
    total_count integer NOT NULL,
    pending_count integer NOT NULL,
    items jsonb NOT NULL DEFAULT '[]'::jsonb,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_completeness_items (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    dept text NOT NULL,
    item text NOT NULL,
    owner text NOT NULL,
    status text NOT NULL DEFAULT '待补充',
    last_reminded_at_ms bigint,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_ledger_books (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    book_key text NOT NULL,
    book_name text NOT NULL,
    note text NOT NULL,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, book_key)
  )`,
  `CREATE TABLE merchant_ledger_accounts (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    book_key text NOT NULL,
    name text NOT NULL,
    record_count integer NOT NULL DEFAULT 0,
    columns jsonb NOT NULL DEFAULT '[]'::jsonb,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_ledger_docs (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    doc_no text NOT NULL,
    account_id text NOT NULL,
    account_type text NOT NULL,
    book_key text NOT NULL,
    book_name text NOT NULL,
    dept text NOT NULL,
    summary text NOT NULL,
    status text NOT NULL DEFAULT '待审核',
    period text NOT NULL,
    amount_cents integer NOT NULL DEFAULT 0,
    row_data jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_ledger_periods (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    period text NOT NULL,
    status text NOT NULL DEFAULT '进行中',
    note text NOT NULL DEFAULT '',
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, period)
  )`,
  `CREATE TABLE merchant_doc_templates (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    name text NOT NULL,
    category text NOT NULL,
    applies_to text NOT NULL,
    fields jsonb NOT NULL DEFAULT '[]'::jsonb,
    enabled boolean NOT NULL DEFAULT true,
    edit_lock boolean NOT NULL DEFAULT true,
    version_log boolean NOT NULL DEFAULT true,
    auto_archive boolean NOT NULL DEFAULT true,
    allow_export boolean NOT NULL DEFAULT true,
    version integer NOT NULL DEFAULT 1,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_doc_template_versions (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    template_id text NOT NULL,
    version integer NOT NULL,
    note text NOT NULL DEFAULT '',
    changed_by text NOT NULL,
    snapshot jsonb NOT NULL,
    created_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_collab_items (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    doc_no text NOT NULL,
    type text NOT NULL,
    chain text NOT NULL,
    current_node text NOT NULL,
    next_node text NOT NULL,
    owner text NOT NULL,
    stay_label text NOT NULL DEFAULT '30 分',
    status text NOT NULL DEFAULT '进行中',
    overdue boolean NOT NULL DEFAULT false,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_chat_conversations (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    kind text NOT NULL,
    title text NOT NULL,
    preview text NOT NULL DEFAULT '',
    time_label text NOT NULL DEFAULT '',
    unread integer NOT NULL DEFAULT 0,
    member_count integer NOT NULL DEFAULT 0,
    meta text NOT NULL DEFAULT '',
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_chat_messages (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    conversation_id text NOT NULL,
    sender_name text NOT NULL,
    sender_role text NOT NULL DEFAULT '',
    content text NOT NULL,
    time_label text NOT NULL DEFAULT '',
    created_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_offline_devices (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    name text NOT NULL,
    detail text NOT NULL,
    status text NOT NULL,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_offline_rules (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    dept text NOT NULL,
    dept_label text NOT NULL,
    manual_action text NOT NULL,
    entry text NOT NULL,
    reviewer text NOT NULL,
    required_proof text NOT NULL,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_offline_records (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    doc_no text NOT NULL,
    dept text NOT NULL,
    subject text NOT NULL,
    occurred_label text NOT NULL,
    reason text NOT NULL,
    proof text NOT NULL DEFAULT '',
    owner text NOT NULL,
    status text NOT NULL DEFAULT '待补录',
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_campaigns (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    name text NOT NULL,
    type text NOT NULL CHECK (type IN ('coupon', 'seckill', 'groupbuy', 'fullreduce')),
    status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'active', 'ended')),
    description text NOT NULL DEFAULT '',
    start_at_ms bigint NOT NULL,
    end_at_ms bigint NOT NULL,
    rule jsonb NOT NULL DEFAULT '{}'::jsonb,
    participants integer NOT NULL DEFAULT 0,
    gmv_cents integer NOT NULL DEFAULT 0,
    created_by text NOT NULL,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_campaign_templates (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    name text NOT NULL,
    type text NOT NULL CHECK (type IN ('coupon', 'seckill', 'groupbuy', 'fullreduce')),
    description text NOT NULL,
    rule jsonb NOT NULL DEFAULT '{}'::jsonb,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_group_buys (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    campaign_id text NOT NULL,
    product_id text NOT NULL,
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'formed', 'expired')),
    member_count integer NOT NULL DEFAULT 0,
    required_count integer NOT NULL,
    price_cents integer NOT NULL,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_group_buy_members (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    group_buy_id text NOT NULL,
    customer_id text NOT NULL,
    joined_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_coupon_grants (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    campaign_id text NOT NULL,
    campaign_name text NOT NULL,
    customer_id text NOT NULL,
    code text NOT NULL,
    status text NOT NULL DEFAULT 'claimed' CHECK (status IN ('claimed', 'used', 'expired')),
    order_id text,
    claimed_at_ms bigint NOT NULL,
    used_at_ms bigint
  )`,
  `CREATE TABLE merchant_suppliers (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    name text NOT NULL,
    category text NOT NULL,
    terms text NOT NULL,
    rating text NOT NULL DEFAULT '4.8',
    status text NOT NULL DEFAULT '正常',
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_purchases (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    purchase_no text NOT NULL,
    material text NOT NULL,
    quantity_label text NOT NULL,
    supplier_id text NOT NULL,
    supplier_name text NOT NULL,
    contract_id text,
    contract_no text,
    status text NOT NULL DEFAULT '待审核',
    tracking text NOT NULL DEFAULT '',
    inbound_note text NOT NULL DEFAULT '',
    amount_cents integer NOT NULL DEFAULT 0,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_contracts (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    contract_no text NOT NULL,
    counterparty text NOT NULL,
    contract_type text NOT NULL,
    amount_cents integer NOT NULL DEFAULT 0,
    sign_method text NOT NULL DEFAULT '电子签',
    status text NOT NULL DEFAULT 'draft',
    quota_reserved boolean NOT NULL DEFAULT false,
    effective_at_ms bigint,
    expires_at_ms bigint,
    signed_at_ms bigint,
    created_by text NOT NULL,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_contract_events (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    contract_id text NOT NULL,
    action text NOT NULL,
    detail text NOT NULL,
    actor_name text NOT NULL,
    created_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_contract_templates (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    name text NOT NULL,
    contract_type text NOT NULL,
    description text NOT NULL,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_contract_quota (
    tenant_id text PRIMARY KEY REFERENCES tenants(id),
    total integer NOT NULL DEFAULT 300,
    used integer NOT NULL DEFAULT 114,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_shop_settings (
    tenant_id text PRIMARY KEY REFERENCES tenants(id),
    main_category text NOT NULL DEFAULT '母婴用品',
    intro text NOT NULL DEFAULT '',
    business_status text NOT NULL DEFAULT '营业中',
    delivery_scope text NOT NULL DEFAULT '火炬开发区周边 5 公里',
    theme text NOT NULL DEFAULT '母婴暖色',
    updated_by text NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_notification_settings (
    tenant_id text PRIMARY KEY REFERENCES tenants(id),
    new_order boolean NOT NULL DEFAULT true,
    after_sale boolean NOT NULL DEFAULT true,
    contract_expiry boolean NOT NULL DEFAULT true,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_crm_profiles (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    customer_id text NOT NULL,
    phone text NOT NULL DEFAULT '',
    level text NOT NULL DEFAULT '',
    tag text NOT NULL DEFAULT '',
    points integer NOT NULL DEFAULT 0,
    note text NOT NULL DEFAULT '',
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, customer_id)
  )`,
  `CREATE TABLE merchant_crm_followups (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    customer_id text NOT NULL,
    kind text NOT NULL,
    content text NOT NULL,
    created_by text NOT NULL,
    created_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_review_settings (
    tenant_id text PRIMARY KEY REFERENCES tenants(id),
    auto_reply boolean NOT NULL DEFAULT false,
    auto_reply_template text NOT NULL DEFAULT '',
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_review_replies (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    review_id text NOT NULL,
    content text NOT NULL,
    replied_by text NOT NULL,
    created_at_ms bigint NOT NULL,
    UNIQUE (tenant_id, review_id)
  )`,
  `CREATE TABLE merchant_review_tags (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    review_id text NOT NULL,
    reason text NOT NULL,
    created_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_kpi_cards (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    scope text NOT NULL,
    key text NOT NULL,
    label text NOT NULL,
    value text NOT NULL,
    "desc" text NOT NULL DEFAULT '',
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_distribution_stats (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    scope text NOT NULL,
    label text NOT NULL,
    pct integer NOT NULL DEFAULT 0,
    count integer NOT NULL DEFAULT 0,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_dashboard_trend (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    date_label text NOT NULL,
    amount_cents integer NOT NULL DEFAULT 0,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_dashboard_hot_products (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    product_id text NOT NULL,
    name text NOT NULL,
    sku_label text NOT NULL,
    category text NOT NULL,
    today_sales text NOT NULL,
    stock_label text NOT NULL,
    status text NOT NULL,
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL
  )`,
  `CREATE TABLE merchant_settings_qualifications (
    id text PRIMARY KEY,
    tenant_id text NOT NULL,
    name text NOT NULL,
    status_label text NOT NULL,
    note text NOT NULL DEFAULT '',
    tone text NOT NULL DEFAULT 'ok' CHECK (tone IN ('ok', 'warn')),
    sort integer NOT NULL DEFAULT 0,
    created_at_ms bigint NOT NULL,
    updated_at_ms bigint NOT NULL
  )`
]

const rlsStatements: ReadonlyArray<string> = tenantTables.flatMap((table) => [
  `ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`,
  `CREATE POLICY ${table}_tenant_isolation ON ${table} FOR ALL TO app_user USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true))`
])

const keyedRlsStatements: ReadonlyArray<string> = keyedTables.flatMap((table) => [
  `ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`,
  `CREATE POLICY ${table}_tenant_isolation ON ${table} FOR ALL TO app_user USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true))`
])

const indexStatements: ReadonlyArray<string> = [
  ...tenantTables.map((table) => `CREATE INDEX ${table}_tenant_idx ON ${table} (tenant_id)`),
  ...keyedTables.map((table) => `CREATE INDEX ${table}_tenant_idx ON ${table} (tenant_id)`),
  `CREATE INDEX merchant_ledger_docs_tenant_updated_idx ON merchant_ledger_docs (tenant_id, updated_at_ms DESC)`,
  `CREATE INDEX merchant_chat_messages_conversation_idx ON merchant_chat_messages (tenant_id, conversation_id, created_at_ms)`,
  `CREATE INDEX merchant_campaigns_tenant_status_idx ON merchant_campaigns (tenant_id, status, start_at_ms, end_at_ms)`,
  `CREATE INDEX merchant_contract_events_contract_idx ON merchant_contract_events (tenant_id, contract_id, created_at_ms)`,
  `CREATE UNIQUE INDEX merchant_group_buy_members_unique ON merchant_group_buy_members (tenant_id, group_buy_id, customer_id)`
]

const grantStatements: ReadonlyArray<string> = [
  `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user`
]

export default Effect.gen(function*() {
  const sql = yield* SqlClient.SqlClient

  for (const statement of statements) {
    yield* sql.unsafe(statement)
  }

  for (const statement of indexStatements) {
    yield* sql.unsafe(statement)
  }

  for (const statement of rlsStatements) {
    yield* sql.unsafe(statement)
  }

  for (const statement of keyedRlsStatements) {
    yield* sql.unsafe(statement)
  }

  for (const statement of grantStatements) {
    yield* sql.unsafe(statement)
  }
})
