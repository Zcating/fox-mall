import { NodeServices } from "@effect/platform-node"
import { PgliteClient } from "@effect/sql-pglite"
import { assert, it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { runPgliteMigrations } from "../src/infra/db/Migrations.ts"

const PgliteLive = Layer.mergeAll(PgliteClient.layer(), NodeServices.layer)

const globalTables: ReadonlyArray<string> = [
  "activity_section_products",
  "activity_sections",
  "app_meta",
  "banners",
  "categories",
  "effect_sql_migrations",
  "platform_settings",
  "recommendation_items",
  "recommendation_slots",
  "tenants"
]

const tenantTables: ReadonlyArray<string> = [
  "audit_logs",
  "cart_items",
  "carts",
  "channel_transactions",
  "customer_addresses",
  "customer_favorites",
  "customer_reviews",
  "inventory",
  "inventory_movements",
  "inventory_reservations",
  "ledger_entries",
  "ledger_transactions",
  "merchant_applications",
  "merchant_campaign_templates",
  "merchant_campaigns",
  "merchant_chat_conversations",
  "merchant_chat_messages",
  "merchant_collab_items",
  "merchant_completeness_items",
  "merchant_completeness_records",
  "merchant_contract_events",
  "merchant_contract_quota",
  "merchant_contract_templates",
  "merchant_contracts",
  "merchant_coupon_grants",
  "merchant_crm_followups",
  "merchant_crm_profiles",
  "merchant_dashboard_hot_products",
  "merchant_dashboard_trend",
  "merchant_distribution_stats",
  "merchant_doc_template_versions",
  "merchant_doc_templates",
  "merchant_group_buy_members",
  "merchant_group_buys",
  "merchant_kpi_cards",
  "merchant_ledger_accounts",
  "merchant_ledger_books",
  "merchant_ledger_docs",
  "merchant_ledger_periods",
  "merchant_notification_settings",
  "merchant_offline_devices",
  "merchant_offline_records",
  "merchant_offline_rules",
  "merchant_payslips",
  "merchant_purchases",
  "merchant_qualifications",
  "merchant_review_replies",
  "merchant_review_settings",
  "merchant_review_tags",
  "merchant_settings_qualifications",
  "merchant_shop_settings",
  "merchant_staff_expenses",
  "merchant_staff_profiles",
  "merchant_staff_requests",
  "merchant_subaccounts",
  "merchant_suppliers",
  "merchant_todos",
  "mock_idp_identities",
  "order_events",
  "order_items",
  "orders",
  "outbox_events",
  "payment_callbacks",
  "payment_transitions",
  "payments",
  "processed_events",
  "product_reviews",
  "products",
  "reconciliation_exceptions",
  "reconciliation_runs",
  "refund_requests",
  "refunds",
  "settlement_statements",
  "shipments",
  "shop_profiles",
  "skus",
  "tenant_settings",
  "users",
  "warehouses",
  "withdrawals"
]

interface TableRow {
  readonly table_name: string
}

interface RelRow {
  readonly relname: string
  readonly relrowsecurity: boolean
  readonly relforcerowsecurity: boolean
}

interface PolicyRow {
  readonly tablename: string
  readonly policyname: string
  readonly qual: string
  readonly with_check: string
}

interface IndexRow {
  readonly tablename: string
  readonly indexdef: string
}

interface RoleRow {
  readonly rolname: string
  readonly rolsuper: boolean
  readonly rolbypassrls: boolean
  readonly rolcanlogin: boolean
}

it.effect("schema guard: tenant tables have tenant_id, tenant index, forced RLS and policy", () =>
  Effect.gen(function*() {
    yield* runPgliteMigrations
    const sql = yield* SqlClient.SqlClient

    const tables = yield* sql<TableRow>`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `
    const actualTables = tables.map((row) => row.table_name)
    const expectedTables = [...globalTables, ...tenantTables].sort()
    assert.deepStrictEqual(actualTables, expectedTables)
    assert.strictEqual(tenantTables.length, 80)

    const tenantColumns = yield* sql<TableRow>`
      SELECT table_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND column_name = 'tenant_id'
    `
    const tablesWithTenantId = new Set(tenantColumns.map((row) => row.table_name))
    for (const table of tenantTables) {
      assert.isTrue(tablesWithTenantId.has(table), `${table} must have tenant_id column`)
    }
    for (const table of globalTables) {
      if (table === "effect_sql_migrations") continue
      assert.isFalse(tablesWithTenantId.has(table), `${table} must be global without tenant_id`)
    }

    const rels = yield* sql<RelRow>`
      SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
    `
    const relByName = new Map(rels.map((row) => [row.relname, row]))
    for (const table of tenantTables) {
      const rel = relByName.get(table)
      assert.isDefined(rel, `${table} relation must exist`)
      if (rel !== undefined) {
        assert.isTrue(rel.relrowsecurity, `${table} must ENABLE ROW LEVEL SECURITY`)
        assert.isTrue(rel.relforcerowsecurity, `${table} must FORCE ROW LEVEL SECURITY`)
      }
    }
    for (const table of globalTables) {
      const rel = relByName.get(table)
      if (rel !== undefined) {
        assert.isFalse(rel.relrowsecurity, `${table} global table must not enable RLS`)
      }
    }

    const policies = yield* sql<PolicyRow>`
      SELECT tablename, policyname, qual, with_check
      FROM pg_policies
      WHERE schemaname = 'public'
    `
    const policyByTable = new Map(policies.map((row) => [row.tablename, row]))
    assert.strictEqual(policies.length, tenantTables.length)
    for (const table of tenantTables) {
      const policy = policyByTable.get(table)
      assert.isDefined(policy, `${table} must have an RLS policy`)
      if (policy !== undefined) {
        assert.strictEqual(policy.policyname, `${table}_tenant_isolation`)
        assert.include(policy.qual, "current_setting('app.tenant_id'")
        assert.include(policy.with_check, "current_setting('app.tenant_id'")
      }
    }

    const indexes = yield* sql<IndexRow>`
      SELECT tablename, indexdef FROM pg_indexes WHERE schemaname = 'public'
    `
    const indexesByTable = new Map<string, Array<string>>()
    for (const row of indexes) {
      const existing = indexesByTable.get(row.tablename) ?? []
      existing.push(row.indexdef)
      indexesByTable.set(row.tablename, existing)
    }
    for (const table of tenantTables) {
      const defs = indexesByTable.get(table) ?? []
      const hasTenantIndex = defs.some((def) => def.includes("(tenant_id"))
      assert.isTrue(hasTenantIndex, `${table} must have an index starting with tenant_id`)
      assert.isTrue(
        defs.some((def) => def.includes(`${table}_tenant_idx`)),
        `${table} must have index ${table}_tenant_idx`
      )
    }

    const roles = yield* sql<RoleRow>`
      SELECT rolname, rolsuper, rolbypassrls, rolcanlogin
      FROM pg_roles
      WHERE rolname = 'app_user'
    `
    assert.strictEqual(roles.length, 1)
    const role = roles[0]
    assert.isDefined(role)
    if (role !== undefined) {
      assert.isTrue(role.rolcanlogin)
      assert.isFalse(role.rolsuper)
      assert.isFalse(role.rolbypassrls)
    }
  }).pipe(Effect.provide(PgliteLive))
)
