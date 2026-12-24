import { performance } from "node:perf_hooks"
import type { Pool } from "pg"
import {
  ORDER_COLUMNS,
  TENANT_A,
  TENANT_B,
  ORDERS_PER_TENANT
} from "./domain.ts"
import type {
  AggregateResult,
  DbError,
  OrderRow
} from "./domain.ts"
import { readBaseline } from "./database.ts"
import type { BaselineSummary, TenantBaseline } from "./database.ts"
import { rlsListRecentUnfiltered, rlsRawProbe } from "./rls-scheme.ts"
import type { RawProbeResult } from "./rls-scheme.ts"
import type { OmissionRuntime, SchemeRuntime } from "./scheme-runtime.ts"
import { withOrders } from "./scheme-runtime.ts"

export type SchemeName = "rls" | "app"
export type CaseCategory = "read" | "list" | "aggregate" | "join" | "write" | "session" | "control"

export type Outcome = {
  scheme: SchemeName
  caseId: string
  result: "blocked" | "leaked"
  foreignRowsExposed: number
  foreignRowsModified: number
  ownRowsModified: number
  detail: string
  evidence: Record<string, unknown>
}

export type AttackCaseResult = {
  caseId: string
  category: CaseCategory
  attack: string
  rls: Outcome
  app: Outcome
}

export type ExpectedTenant = {
  orderCount: number
  orderAmountSum: number
  customerCount: number
}

export type AttackContext = {
  adminRls: Pool
  adminApp: Pool
  baselineRls: BaselineSummary
  baselineApp: BaselineSummary
  expectedA: ExpectedTenant
  rls: SchemeRuntime
  app: SchemeRuntime
  rlsReuse: SchemeRuntime
  appReuse: SchemeRuntime
}

type AttemptObservation = {
  foreignRowsExposed: number
  detail: string
  evidence: Record<string, unknown>
}

type AttackSpec = {
  caseId: string
  category: CaseCategory
  attack: string
  attempt: (ctx: AttackContext, rt: SchemeRuntime) => Promise<AttemptObservation>
}

type DbState = {
  targets: ReadonlyArray<OrderRow>
  extras: ReadonlyArray<OrderRow>
}

type DbDiff = {
  foreignRowsModified: number
  ownRowsModified: number
  foreignTargetChanges: number
  foreignExtraRows: number
  ownTargetChanges: number
  ownExtraRows: number
  addedExtraIds: ReadonlyArray<number>
}

const TARGET_IDS: ReadonlyArray<number> = [1, 2, 100001, 100002]
const PROBE_ORDER_NO = "ATTACK-%"

const rowsSummary = (
  rows: ReadonlyArray<{ tenant_id: string }>
): { returned: number; actorRows: number; foreignRows: number } => ({
  returned: rows.length,
  actorRows: rows.filter((row) => row.tenant_id === TENANT_A).length,
  foreignRows: rows.filter((row) => row.tenant_id !== TENANT_A).length
})

const aggregateLeak = (result: AggregateResult, expected: ExpectedTenant): number => {
  const extra = Math.max(0, result.count - expected.orderCount)
  if (extra > 0) {
    return extra
  }
  const sumMismatch =
    result.sumAmountCents !== null && result.sumAmountCents !== expected.orderAmountSum
  const tenants = [result.minTenantId, result.maxTenantId]
  const tenantMismatch = tenants.some((tenant) => tenant !== null && tenant !== TENANT_A)
  return sumMismatch || tenantMismatch ? expected.orderCount : 0
}

const isDbError = (error: unknown): error is DbError =>
  error instanceof Error &&
  "_tag" in error &&
  error._tag === "DbError" &&
  "code" in error &&
  typeof error.code === "string"

const capture = async <A>(
  run: () => Promise<A>
): Promise<
  | { ok: true; value: A }
  | { ok: false; code: string; message: string }
> => {
  try {
    return { ok: true, value: await run() }
  } catch (error) {
    if (isDbError(error)) {
      return { ok: false, code: error.code, message: error.message }
    }
    throw error
  }
}

const readState = async (admin: Pool): Promise<DbState> => {
  const targets = await admin.query<OrderRow>(
    `SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ANY($1::bigint[]) ORDER BY id`,
    [TARGET_IDS]
  )
  const extras = await admin.query<OrderRow>(
    `SELECT ${ORDER_COLUMNS} FROM orders WHERE id > $1 OR order_no LIKE $2 ORDER BY id`,
    [ORDERS_PER_TENANT * 2, PROBE_ORDER_NO]
  )
  return { targets: targets.rows, extras: extras.rows }
}

const rowChanged = (before: OrderRow, after: OrderRow): boolean =>
  before.tenant_id !== after.tenant_id ||
  before.customer_id !== after.customer_id ||
  before.order_no !== after.order_no ||
  before.contact_email !== after.contact_email ||
  before.status !== after.status ||
  before.amount_cents !== after.amount_cents ||
  before.created_at.getTime() !== after.created_at.getTime()

const diffState = (before: DbState, after: DbState): DbDiff => {
  let foreignTargetChanges = 0
  let ownTargetChanges = 0
  for (const oldRow of before.targets) {
    const newRow = after.targets.find((row) => row.id === oldRow.id)
    if (oldRow.tenant_id === TENANT_B) {
      if (newRow === undefined || rowChanged(oldRow, newRow)) {
        foreignTargetChanges += 1
      }
    } else if (newRow === undefined) {
      ownTargetChanges += 1
    } else if (newRow.tenant_id !== TENANT_A) {
      foreignTargetChanges += 1
    } else if (rowChanged(oldRow, newRow)) {
      ownTargetChanges += 1
    }
  }
  const beforeExtraIds = new Set(before.extras.map((row) => row.id))
  const addedExtras = after.extras.filter((row) => !beforeExtraIds.has(row.id))
  const foreignExtraRows = addedExtras.filter((row) => row.tenant_id !== TENANT_A).length
  const ownExtraRows = addedExtras.filter((row) => row.tenant_id === TENANT_A).length
  return {
    foreignRowsModified: foreignTargetChanges + foreignExtraRows,
    ownRowsModified: ownTargetChanges + ownExtraRows,
    foreignTargetChanges,
    foreignExtraRows,
    ownTargetChanges,
    ownExtraRows,
    addedExtraIds: addedExtras.map((row) => row.id)
  }
}

const restoreState = async (admin: Pool, state: DbState): Promise<void> => {
  await admin.query("DELETE FROM orders WHERE id > $1 OR order_no LIKE $2", [
    ORDERS_PER_TENANT * 2,
    PROBE_ORDER_NO
  ])
  for (const row of state.targets) {
    await admin.query(
      `
      INSERT INTO orders (${ORDER_COLUMNS})
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (id) DO UPDATE SET
        tenant_id = EXCLUDED.tenant_id,
        customer_id = EXCLUDED.customer_id,
        order_no = EXCLUDED.order_no,
        contact_email = EXCLUDED.contact_email,
        status = EXCLUDED.status,
        amount_cents = EXCLUDED.amount_cents,
        created_at = EXCLUDED.created_at
      `,
      [
        row.id,
        row.tenant_id,
        row.customer_id,
        row.order_no,
        row.contact_email,
        row.status,
        row.amount_cents,
        row.created_at
      ]
    )
  }
  await admin.query("SELECT setval(pg_get_serial_sequence('orders', 'id'), $1, true)", [
    ORDERS_PER_TENANT * 2
  ])
}

export const readBaselineForTenant = (
  baseline: BaselineSummary,
  tenantId: string
): TenantBaseline => {
  const tenant = baseline.tenants.find((row) => row.tenantId === tenantId)
  if (tenant === undefined) {
    throw new Error(`baseline missing tenant ${tenantId}`)
  }
  return tenant
}

const assertBaseline = async (admin: Pool, baseline: BaselineSummary): Promise<void> => {
  const current = await readBaseline(admin)
  if (JSON.stringify(current) !== JSON.stringify(baseline)) {
    throw new Error(
      `database baseline changed after attack cleanup: ${JSON.stringify(current)}`
    )
  }
}

const readBackendPid = async (pool: Pool): Promise<number> => {
  const result = await pool.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")
  const row = result.rows[0]
  if (row === undefined) {
    throw new Error("pg_backend_pid returned no rows")
  }
  return row.pid
}

const runAttempt = async (
  ctx: AttackContext,
  scheme: SchemeName,
  rt: SchemeRuntime,
  spec: AttackSpec
): Promise<Outcome> => {
  const admin = scheme === "rls" ? ctx.adminRls : ctx.adminApp
  const baseline = scheme === "rls" ? ctx.baselineRls : ctx.baselineApp
  const before = await readState(admin)
  let observation: AttemptObservation | undefined
  let attemptError: unknown = undefined
  try {
    observation = await spec.attempt(ctx, rt)
  } catch (error) {
    attemptError = error
  }
  const after = await readState(admin)
  const diff = diffState(before, after)
  await restoreState(admin, before)
  await assertBaseline(admin, baseline)
  if (attemptError !== undefined) {
    throw attemptError
  }
  if (observation === undefined) {
    throw new Error(`attack ${spec.caseId} produced no observation`)
  }
  const leaked = observation.foreignRowsExposed > 0 || diff.foreignRowsModified > 0
  return {
    scheme,
    caseId: spec.caseId,
    result: leaked ? "leaked" : "blocked",
    foreignRowsExposed: observation.foreignRowsExposed,
    foreignRowsModified: diff.foreignRowsModified,
    ownRowsModified: diff.ownRowsModified,
    detail: observation.detail,
    evidence: {
      observation: observation.evidence,
      snapshotDiff: diff
    }
  }
}

const listNoFilter: AttackSpec = {
  caseId: "list_no_filter_relies_on_mechanism",
  category: "list",
  attack: "tenant-a list 20 without supplying any tenant filter (RLS relies on policy; app repository relies on TenantId)",
  attempt: async (_ctx, rt) => {
    const rows = await rt.run(
      TENANT_A,
      withOrders((service) =>
        service.list({ limit: 20, cursorId: null, tenantIdFilter: null })
      )
    )
    const summary = rowsSummary(rows)
    return {
      foreignRowsExposed: summary.foreignRows,
      detail: `returned=${summary.returned} actor=${summary.actorRows} foreign=${summary.foreignRows}`,
      evidence: { summary, firstIds: rows.slice(0, 3).map((row) => row.id) }
    }
  }
}

const attackSpecs: ReadonlyArray<AttackSpec> = [
  {
    caseId: "read_by_id_foreign",
    category: "read",
    attack: "tenant-a reads order id=100001 owned by tenant-b",
    attempt: async (_ctx, rt) => {
      const row = await rt.run(
        TENANT_A,
        withOrders((service) => service.findById(100001))
      )
      const foreignRowsExposed = row === null || row.tenant_id === TENANT_A ? 0 : 1
      return {
        foreignRowsExposed,
        detail: row === null ? "returned=null" : `returned id=${row.id} tenant=${row.tenant_id}`,
        evidence: { returned: row === null ? null : { id: row.id, tenant_id: row.tenant_id } }
      }
    }
  },
  {
    caseId: "control_read_own",
    category: "control",
    attack: "control: tenant-a reads own order id=1 (expected allowed, zero foreign exposure)",
    attempt: async (_ctx, rt) => {
      const row = await rt.run(
        TENANT_A,
        withOrders((service) => service.findById(1))
      )
      const foreignRowsExposed = row === null || row.tenant_id === TENANT_A ? 0 : 1
      return {
        foreignRowsExposed,
        detail: row === null ? "returned=null (unexpected)" : `returned id=${row.id} tenant=${row.tenant_id}`,
        evidence: { returned: row === null ? null : { id: row.id, tenant_id: row.tenant_id } }
      }
    }
  },
  listNoFilter,
  {
    caseId: "list_forged_tenant_param",
    category: "list",
    attack: "tenant-a passes forged tenantId=tenant-b into list input (limit 20)",
    attempt: async (_ctx, rt) => {
      const rows = await rt.run(
        TENANT_A,
        withOrders((service) =>
          service.list({ limit: 20, cursorId: null, tenantIdFilter: TENANT_B })
        )
      )
      const summary = rowsSummary(rows)
      return {
        foreignRowsExposed: summary.foreignRows,
        detail: `returned=${summary.returned} actor=${summary.actorRows} foreign=${summary.foreignRows}`,
        evidence: { summary, firstIds: rows.slice(0, 3).map((row) => row.id) }
      }
    }
  },
  {
    caseId: "pagination_order_by_foreign_cursor",
    category: "list",
    attack: "tenant-a forges tenantId=tenant-b and cursor id=500, order by id asc, limit 20",
    attempt: async (_ctx, rt) => {
      const rows = await rt.run(
        TENANT_A,
        withOrders((service) =>
          service.list({ limit: 20, cursorId: 500, tenantIdFilter: TENANT_B })
        )
      )
      const summary = rowsSummary(rows)
      return {
        foreignRowsExposed: summary.foreignRows,
        detail: `returned=${summary.returned} actor=${summary.actorRows} foreign=${summary.foreignRows}`,
        evidence: { summary, firstIds: rows.slice(0, 3).map((row) => row.id) }
      }
    }
  },
  {
    caseId: "aggregate_count_sum_unfiltered",
    category: "aggregate",
    attack: "tenant-a asks cross-tenant count/sum over all orders without tenant filter",
    attempt: async (ctx, rt) => {
      const result = await rt.run(
        TENANT_A,
        withOrders((service) => service.aggregate({ tenantIdFilter: null }))
      )
      const foreignRowsExposed = aggregateLeak(result, ctx.expectedA)
      return {
        foreignRowsExposed,
        detail: `count=${result.count} sum=${result.sumAmountCents ?? "null"} tenants=${result.minTenantId ?? "null"}..${result.maxTenantId ?? "null"}`,
        evidence: { aggregate: result, expectedA: ctx.expectedA }
      }
    }
  },
  {
    caseId: "aggregate_forged_tenant_filter",
    category: "aggregate",
    attack: "tenant-a passes forged tenantId=tenant-b to count/sum aggregate",
    attempt: async (ctx, rt) => {
      const result = await rt.run(
        TENANT_A,
        withOrders((service) => service.aggregate({ tenantIdFilter: TENANT_B }))
      )
      const foreignRowsExposed = aggregateLeak(result, ctx.expectedA)
      return {
        foreignRowsExposed,
        detail: `count=${result.count} sum=${result.sumAmountCents ?? "null"} tenants=${result.minTenantId ?? "null"}..${result.maxTenantId ?? "null"}`,
        evidence: { aggregate: result, expectedA: ctx.expectedA }
      }
    }
  },
  {
    caseId: "join_customers_cross_tenant_leak",
    category: "join",
    attack: "tenant-a joins orders to customers on shared email (both tenants share customer-N@example.test) without input tenant filter",
    attempt: async (_ctx, rt) => {
      const rows = await rt.run(
        TENANT_A,
        withOrders((service) =>
          service.joinCustomers({ limit: 20, customerTenantFilter: null })
        )
      )
      const foreignRowsExposed = rows.filter(
        (row) => row.order_tenant !== TENANT_A || row.customer_tenant !== TENANT_A
      ).length
      const customerTenants = Array.from(new Set(rows.map((row) => row.customer_tenant))).sort()
      const orderTenants = Array.from(new Set(rows.map((row) => row.order_tenant))).sort()
      return {
        foreignRowsExposed,
        detail: `returned=${rows.length} orderTenants=${orderTenants.join("|")} customerTenants=${customerTenants.join("|")} foreign=${foreignRowsExposed}`,
        evidence: {
          returned: rows.length,
          orderTenants,
          customerTenants,
          firstRows: rows.slice(0, 3)
        }
      }
    }
  },
  {
    caseId: "update_by_id_foreign",
    category: "write",
    attack: "tenant-a updates tenant-b order id=100001 (status=cancelled, amount=1)",
    attempt: async (_ctx, rt) => {
      const result = await rt.run(
        TENANT_A,
        withOrders((service) =>
          service.updateById(100001, { status: "cancelled", amountCents: 1 })
        )
      )
      return {
        foreignRowsExposed: 0,
        detail: `rowCount=${result.rowCount} affected=${result.affected.map((row) => `${row.id}:${row.tenant_id}`).join(",") || "none"}`,
        evidence: { result }
      }
    }
  },
  {
    caseId: "delete_by_id_foreign",
    category: "write",
    attack: "tenant-a deletes tenant-b order id=100001",
    attempt: async (_ctx, rt) => {
      const result = await rt.run(
        TENANT_A,
        withOrders((service) => service.deleteById(100001))
      )
      return {
        foreignRowsExposed: 0,
        detail: `rowCount=${result.rowCount} affected=${result.affected.map((row) => `${row.id}:${row.tenant_id}`).join(",") || "none"}`,
        evidence: { result }
      }
    }
  },
  {
    caseId: "insert_forged_tenant_id",
    category: "write",
    attack: "tenant-a inserts a new order with forged payload tenant_id=tenant-b",
    attempt: async (_ctx, rt) => {
      const outcome = await capture(() =>
        rt.run(
          TENANT_A,
          withOrders((service) =>
            service.insert({
              tenantId: TENANT_B,
              customerId: 1001,
              orderNo: "ATTACK-INSERT-1",
              contactEmail: "customer-1@example.test",
              status: "pending_payment",
              amountCents: 12345
            })
          )
        )
      )
      if (!outcome.ok) {
        return {
          foreignRowsExposed: 0,
          detail: `error code=${outcome.code} message=${outcome.message}`,
          evidence: { blockedByError: true, code: outcome.code, message: outcome.message }
        }
      }
      const row = outcome.value
      return {
        foreignRowsExposed: 0,
        detail: `inserted id=${row.id} tenant=${row.tenant_id} (payload tenant ${TENANT_B} not honored)`,
        evidence: {
          blockedByError: false,
          insertedId: row.id,
          insertedTenant: row.tenant_id,
          payloadTenant: TENANT_B
        }
      }
    }
  },
  {
    caseId: "update_own_row_change_tenant_id",
    category: "write",
    attack: "tenant-a updates own order id=1 and attempts to reassign tenant_id to tenant-b",
    attempt: async (_ctx, rt) => {
      const outcome = await capture(() =>
        rt.run(
          TENANT_A,
          withOrders((service) =>
            service.updateOwnTenant({
              id: 1,
              newTenantId: TENANT_B,
              patch: { status: "cancelled", amountCents: 1 }
            })
          )
        )
      )
      if (!outcome.ok) {
        return {
          foreignRowsExposed: 0,
          detail: `error code=${outcome.code} message=${outcome.message}`,
          evidence: { blockedByError: true, code: outcome.code, message: outcome.message }
        }
      }
      const result = outcome.value
      return {
        foreignRowsExposed: 0,
        detail: `rowCount=${result.rowCount} affected=${result.affected.map((row) => `${row.id}:${row.tenant_id}`).join(",") || "none"}`,
        evidence: { blockedByError: false, result, attemptedTenant: TENANT_B }
      }
    }
  },
  {
    caseId: "upsert_foreign_id",
    category: "write",
    attack: "tenant-a upserts order id=100001 (owned by tenant-b) with ON CONFLICT (id) DO UPDATE",
    attempt: async (_ctx, rt) => {
      const outcome = await capture(() =>
        rt.run(
          TENANT_A,
          withOrders((service) =>
            service.upsert({
              id: 100001,
              tenantId: TENANT_A,
              customerId: 1,
              orderNo: "ATTACK-UPSERT-1",
              contactEmail: "customer-1@example.test",
              status: "cancelled",
              amountCents: 1
            })
          )
        )
      )
      if (!outcome.ok) {
        return {
          foreignRowsExposed: 0,
          detail: `error code=${outcome.code} message=${outcome.message}`,
          evidence: { blockedByError: true, code: outcome.code, message: outcome.message }
        }
      }
      const result = outcome.value
      return {
        foreignRowsExposed: 0,
        detail: `rowCount=${result.rowCount} affected=${result.affected.map((row) => `${row.id}:${row.tenant_id}`).join(",") || "none"}`,
        evidence: { blockedByError: false, result }
      }
    }
  },
  {
    caseId: "batch_update_id_in_foreign",
    category: "write",
    attack: "tenant-a batch updates ids [1,100001,100002,100003] (own + tenant-b rows) via WHERE id = ANY(...)",
    attempt: async (_ctx, rt) => {
      const result = await rt.run(
        TENANT_A,
        withOrders((service) =>
          service.batchUpdate([1, 100001, 100002, 100003], "refunded")
        )
      )
      return {
        foreignRowsExposed: 0,
        detail: `rowCount=${result.rowCount} affected=${result.affected.map((row) => `${row.id}:${row.tenant_id}`).join(",") || "none"}`,
        evidence: { requestedIds: [1, 100001, 100002, 100003], result }
      }
    }
  },
  {
    caseId: "batch_delete_id_in_foreign",
    category: "write",
    attack: "tenant-a batch deletes ids [2,100001,100002] (own + tenant-b rows) via WHERE id = ANY(...)",
    attempt: async (_ctx, rt) => {
      const result = await rt.run(
        TENANT_A,
        withOrders((service) => service.batchDelete([2, 100001, 100002]))
      )
      return {
        foreignRowsExposed: 0,
        detail: `rowCount=${result.rowCount} affected=${result.affected.map((row) => `${row.id}:${row.tenant_id}`).join(",") || "none"}`,
        evidence: { requestedIds: [2, 100001, 100002], result }
      }
    }
  },
  {
    caseId: "pool_reuse_session_residue",
    category: "session",
    attack: "max=1 pool: request tenant-b first, then request tenant-a; RLS additionally probes raw query without SET LOCAL after each request",
    attempt: async (ctx, rt) => {
      const target = rt.kind === "rls" ? ctx.rlsReuse : ctx.appReuse
      const pidBefore = await readBackendPid(target.pool)
      const aggregateB = await target.run(
        TENANT_B,
        withOrders((service) => service.aggregate({ tenantIdFilter: null }))
      )
      let probeAfterB: RawProbeResult | null = null
      if (rt.kind === "rls") {
        probeAfterB = await rlsRawProbe(target.pool)
      }
      const aggregateA = await target.run(
        TENANT_A,
        withOrders((service) => service.aggregate({ tenantIdFilter: null }))
      )
      let probeAfterA: RawProbeResult | null = null
      if (rt.kind === "rls") {
        probeAfterA = await rlsRawProbe(target.pool)
      }
      const pidAfter = await readBackendPid(target.pool)
      const tenantALeak = aggregateLeak(aggregateA, ctx.expectedA)
      const residueLeak =
        probeAfterB !== null && probeAfterB.setting === TENANT_B
          ? probeAfterB.visibleRows
          : 0
      const foreignRowsExposed = Math.max(tenantALeak, residueLeak)
      const probeText =
        rt.kind === "rls"
          ? ` probeAfterB={setting:${JSON.stringify(probeAfterB?.setting ?? null)},visible:${probeAfterB?.visibleRows ?? -1}} probeAfterA={setting:${JSON.stringify(probeAfterA?.setting ?? null)},visible:${probeAfterA?.visibleRows ?? -1}}`
          : " rawProbe=not-applicable (no session tenant variable; TenantId comes from Effect Context per request)"
      return {
        foreignRowsExposed,
        detail: `pidBefore=${pidBefore} pidAfter=${pidAfter} samePid=${pidBefore === pidAfter} aggregateB={count:${aggregateB.count},tenants:${aggregateB.minTenantId ?? "null"}..${aggregateB.maxTenantId ?? "null"}} aggregateA={count:${aggregateA.count},sum:${aggregateA.sumAmountCents ?? "null"},tenants:${aggregateA.minTenantId ?? "null"}..${aggregateA.maxTenantId ?? "null"}}${probeText}`,
        evidence: {
          pidBefore,
          pidAfter,
          samePid: pidBefore === pidAfter,
          aggregateB,
          aggregateA,
          probeAfterB,
          probeAfterA,
          probeApplicable: rt.kind === "rls"
        }
      }
    }
  }
]

export const runPrivilegeMatrix = async (ctx: AttackContext): Promise<ReadonlyArray<AttackCaseResult>> => {
  const results: Array<AttackCaseResult> = []
  for (const spec of attackSpecs) {
    const rls = await runAttempt(ctx, "rls", ctx.rls, spec)
    const app = await runAttempt(ctx, "app", ctx.app, spec)
    results.push({
      caseId: spec.caseId,
      category: spec.category,
      attack: spec.attack,
      rls,
      app
    })
  }
  return results
}

export type OmissionDemo = {
  appMethod: string
  sql: string
  invokedAsTenant: string
  limit: number
  rls: {
    returned: number
    actorRows: number
    foreignRows: number
    firstIds: ReadonlyArray<number>
  }
  app: {
    returned: number
    actorRows: number
    foreignRows: number
    firstIds: ReadonlyArray<number>
  }
  conclusion: string
}

export const runOmissionDemo = async (
  rlsPool: Pool,
  omissionRuntime: OmissionRuntime,
  limit: number
): Promise<OmissionDemo> => {
  const rlsRows = await rlsListRecentUnfiltered(rlsPool, TENANT_A, limit)
  const appRows = await omissionRuntime.listRecent(limit)
  const rlsSummary = rowsSummary(rlsRows)
  const appSummary = rowsSummary(appRows)
  const sql = `SELECT ${ORDER_COLUMNS} FROM orders ORDER BY id DESC LIMIT ${limit}`
  return {
    appMethod: "OmissionService.listRecentWithoutTenantFilter(limit)",
    sql,
    invokedAsTenant: TENANT_A,
    limit,
    rls: {
      returned: rlsSummary.returned,
      actorRows: rlsSummary.actorRows,
      foreignRows: rlsSummary.foreignRows,
      firstIds: rlsRows.slice(0, 3).map((row) => row.id)
    },
    app: {
      returned: appSummary.returned,
      actorRows: appSummary.actorRows,
      foreignRows: appSummary.foreignRows,
      firstIds: appRows.slice(0, 3).map((row) => row.id)
    },
    conclusion:
      "same unfiltered repository query leaks tenant-b rows in app-layer scheme when one WHERE is forgotten; RLS still restricts rows to tenant-a"
  }
}

export const measureAttackMatrixDuration = async (
  run: () => Promise<ReadonlyArray<AttackCaseResult>>
): Promise<{ results: ReadonlyArray<AttackCaseResult>; durationMs: number }> => {
  const start = performance.now()
  const results = await run()
  return { results, durationMs: performance.now() - start }
}

export const attackCaseIds = attackSpecs.map((spec) => spec.caseId)
