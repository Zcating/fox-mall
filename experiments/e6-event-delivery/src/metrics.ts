import { Effect } from "effect"
import { SqlClient, SqlError } from "effect/sql"
import { faultCategory } from "./faults.ts"

export interface ProviderCallBreakdown {
  readonly total: number
  readonly failedBefore: number
  readonly applied: number
  readonly deduped: number
  readonly failedAfter: number
  readonly failedAfterDeduped: number
}

export interface EffectsSummary {
  readonly total: number
  readonly distinctEvents: number
  readonly distinctOrders: number
}

export interface ConsistencyMetrics {
  readonly businessAttempts: number
  readonly ordersCommitted: number
  readonly ordersNotCommitted: number
  readonly sideEffectRows: number
  readonly eventsWithSideEffect: number
  readonly consistentOrders: number
  readonly lostEvents: number
  readonly duplicatedOrderIds: number
  readonly duplicateSideEffects: number
  readonly orphanOrderIds: number
  readonly orphanSideEffects: number
  readonly inconsistentIds: number
}

export const readProviderCalls: Effect.Effect<ProviderCallBreakdown, SqlError.SqlError, SqlClient.SqlClient> =
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    const rows = yield* sql<{ readonly outcome: string; readonly c: number }>`
      SELECT outcome, count(*)::int AS c FROM provider_calls GROUP BY outcome
    `
    const counts = new Map<string, number>()
    for (const row of rows) counts.set(row.outcome, row.c)
    const get = (outcome: string): number => counts.get(outcome) ?? 0
    const total = rows.reduce((sum, row) => sum + row.c, 0)
    return {
      total,
      failedBefore: get("failed_before"),
      applied: get("applied"),
      deduped: get("deduped"),
      failedAfter: get("failed_after"),
      failedAfterDeduped: get("failed_after_deduped")
    }
  })

export const readEffectsSummary: Effect.Effect<EffectsSummary, SqlError.SqlError, SqlClient.SqlClient> =
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    const rows = yield* sql<{ readonly total: number; readonly distinctevents: number; readonly distinctorders: number }>`
      SELECT
        count(*)::int AS total,
        count(DISTINCT event_id)::int AS distinctevents,
        count(DISTINCT order_id)::int AS distinctorders
      FROM provider_effects
    `
    const first = rows[0]
    return {
      total: first?.total ?? 0,
      distinctEvents: first?.distinctevents ?? 0,
      distinctOrders: first?.distinctorders ?? 0
    }
  })

export const readConsistency = (
  businessAttempts: number
): Effect.Effect<ConsistencyMetrics, SqlError.SqlError, SqlClient.SqlClient> =>
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    const effectRows = yield* sql<{ readonly orderid: string; readonly effects: number }>`
      SELECT o.order_id AS orderid, count(e.id)::int AS effects
      FROM orders o
      LEFT JOIN provider_effects e ON e.order_id = o.order_id
      GROUP BY o.order_id
    `
    const orphanRows = yield* sql<{ readonly effects: number; readonly orders: number }>`
      SELECT
        count(*)::int AS effects,
        count(DISTINCT e.order_id)::int AS orders
      FROM provider_effects e
      LEFT JOIN orders o ON o.order_id = e.order_id
      WHERE o.order_id IS NULL
    `
    const effects = yield* readEffectsSummary

    let lostEvents = 0
    let duplicatedOrderIds = 0
    let duplicateSideEffects = 0
    let consistentOrders = 0
    let eventsWithSideEffect = 0
    for (const row of effectRows) {
      if (row.effects === 0) {
        lostEvents += 1
      } else {
        eventsWithSideEffect += 1
        if (row.effects === 1) {
          consistentOrders += 1
        } else {
          duplicatedOrderIds += 1
          duplicateSideEffects += row.effects - 1
        }
      }
    }

    const orphan = orphanRows[0] ?? { effects: 0, orders: 0 }
    const ordersCommitted = effectRows.length
    return {
      businessAttempts,
      ordersCommitted,
      ordersNotCommitted: businessAttempts - ordersCommitted,
      sideEffectRows: effects.total,
      eventsWithSideEffect,
      consistentOrders,
      lostEvents,
      duplicatedOrderIds,
      duplicateSideEffects,
      orphanOrderIds: orphan.orders,
      orphanSideEffects: orphan.effects,
      inconsistentIds: lostEvents + duplicatedOrderIds + orphan.orders
    }
  })

export interface OutboxInvariantMetrics {
  readonly outboxRows: number
  readonly ordersWithoutOutbox: number
  readonly outboxWithoutOrders: number
  readonly duplicateOutboxPerOrder: number
}

export const readOutboxInvariants: Effect.Effect<OutboxInvariantMetrics, SqlError.SqlError, SqlClient.SqlClient> =
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    const rows = yield* sql<{
      readonly outboxrows: number
      readonly orderswithoutoutbox: number
      readonly outboxwithoutorders: number
      readonly duplicateoutboxperorder: number
    }>`
      SELECT
        (SELECT count(*)::int FROM outbox) AS outboxrows,
        (
          SELECT count(*)::int
          FROM orders o LEFT JOIN outbox e ON e.order_id = o.order_id
          WHERE e.id IS NULL
        ) AS orderswithoutoutbox,
        (
          SELECT count(*)::int
          FROM outbox e LEFT JOIN orders o ON o.order_id = e.order_id
          WHERE o.order_id IS NULL
        ) AS outboxwithoutorders,
        (
          SELECT coalesce(sum(c - 1), 0)::int
          FROM (SELECT count(*) AS c FROM outbox GROUP BY order_id HAVING count(*) > 1) d
        ) AS duplicateoutboxperorder
    `
    const first = rows[0]
    return {
      outboxRows: first?.outboxrows ?? 0,
      ordersWithoutOutbox: first?.orderswithoutoutbox ?? 0,
      outboxWithoutOrders: first?.outboxwithoutorders ?? 0,
      duplicateOutboxPerOrder: first?.duplicateoutboxperorder ?? 0
    }
  })

export const readStatusCounts: Effect.Effect<Record<string, number>, SqlError.SqlError, SqlClient.SqlClient> =
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    const rows = yield* sql<{ readonly status: string; readonly c: number }>`
      SELECT status, count(*)::int AS c FROM outbox GROUP BY status
    `
    const result: Record<string, number> = {}
    for (const row of rows) result[row.status] = row.c
    return result
  })

export const readAttemptDistribution: Effect.Effect<
  Record<string, number>,
  SqlError.SqlError,
  SqlClient.SqlClient
> = Effect.gen(function*() {
  const sql = yield* SqlClient.SqlClient
  const rows = yield* sql<{ readonly attempt: number; readonly c: number }>`
    SELECT attempt, count(*)::int AS c FROM outbox GROUP BY attempt ORDER BY attempt
  `
  const result: Record<string, number> = {}
  for (const row of rows) result[String(row.attempt)] = row.c
  return result
})

export const readReplayDistribution: Effect.Effect<
  Record<string, number>,
  SqlError.SqlError,
  SqlClient.SqlClient
> = Effect.gen(function*() {
  const sql = yield* SqlClient.SqlClient
  const rows = yield* sql<{ readonly replays: number; readonly c: number }>`
    SELECT replay_count AS replays, count(*)::int AS c FROM outbox GROUP BY replay_count ORDER BY replay_count
  `
  const result: Record<string, number> = {}
  for (const row of rows) result[String(row.replays)] = row.c
  return result
})

export const readOutboxLogCounts: Effect.Effect<Record<string, number>, SqlError.SqlError, SqlClient.SqlClient> =
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    const rows = yield* sql<{ readonly outcome: string; readonly c: number }>`
      SELECT outcome, count(*)::int AS c FROM outbox_attempts GROUP BY outcome
    `
    const result: Record<string, number> = {}
    for (const row of rows) result[row.outcome] = row.c
    return result
  })

export const readReplayedDeliveredCount: Effect.Effect<number, SqlError.SqlError, SqlClient.SqlClient> =
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    const rows = yield* sql<{ readonly c: number }>`
      SELECT count(*)::int AS c FROM outbox WHERE replay_count > 0 AND status = 'delivered'
    `
    return rows[0]?.c ?? 0
  })

export interface LatencyRow {
  readonly eventId: string
  readonly latencyMs: number
  readonly attempt: number
  readonly replayCount: number
}

export interface LatencyStats {
  readonly count: number
  readonly minMs: number
  readonly p50Ms: number
  readonly p95Ms: number
  readonly maxMs: number
  readonly meanMs: number
}

export const readLatencyRows: Effect.Effect<ReadonlyArray<LatencyRow>, SqlError.SqlError, SqlClient.SqlClient> =
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    const rows = yield* sql<{
      readonly eventid: string
      readonly latencyms: number
      readonly attempt: number
      readonly replaycount: number
    }>`
      SELECT
        event_id AS eventid,
        (EXTRACT(EPOCH FROM (delivered_at - created_at)) * 1000)::double precision AS latencyms,
        attempt,
        replay_count AS replaycount
      FROM outbox
      WHERE status = 'delivered' AND delivered_at IS NOT NULL
    `
    return rows.map((row) => ({
      eventId: row.eventid,
      latencyMs: Number(row.latencyms),
      attempt: row.attempt,
      replayCount: row.replaycount
    }))
  })

const round3 = (value: number): number => Math.round(value * 1000) / 1000

const percentile = (sorted: ReadonlyArray<number>, p: number): number => {
  if (sorted.length === 0) return 0
  const rank = (sorted.length - 1) * p
  const lower = Math.floor(rank)
  const upper = Math.ceil(rank)
  const lowValue = sorted[lower] ?? 0
  const highValue = sorted[upper] ?? lowValue
  return lowValue + (highValue - lowValue) * (rank - lower)
}

export const latencyStats = (values: ReadonlyArray<number>): LatencyStats => {
  if (values.length === 0) {
    return { count: 0, minMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0, meanMs: 0 }
  }
  const sorted = [...values].sort((a, b) => a - b)
  const sum = sorted.reduce((total, value) => total + value, 0)
  return {
    count: sorted.length,
    minMs: round3(sorted[0] ?? 0),
    p50Ms: round3(percentile(sorted, 0.5)),
    p95Ms: round3(percentile(sorted, 0.95)),
    maxMs: round3(sorted[sorted.length - 1] ?? 0),
    meanMs: round3(sum / sorted.length)
  }
}

const latencyGroup = (index: number): string => {
  switch (faultCategory(index)) {
    case "clean":
      return "clean"
    case "db_failure_once":
      return "dbWriteRetried"
    case "provider_fail_before_once":
      return "providerTransientRetry"
    case "provider_timeout_after_effect_once":
      return "providerTimeoutDeduped"
    case "provider_outage_persistent":
      return "parkedAndRedriven"
  }
}

export const summarizeLatency = (rows: ReadonlyArray<LatencyRow>): Record<string, LatencyStats> => {
  const groups = new Map<string, Array<number>>()
  const overall: Array<number> = []
  for (const row of rows) {
    overall.push(row.latencyMs)
    const group = latencyGroup(Number(row.eventId.split("-").at(-1) ?? -1))
    const existing = groups.get(group)
    if (existing === undefined) groups.set(group, [row.latencyMs])
    else existing.push(row.latencyMs)
  }
  const result: Record<string, LatencyStats> = { overall: latencyStats(overall) }
  for (const [group, values] of groups) result[group] = latencyStats(values)
  return result
}
