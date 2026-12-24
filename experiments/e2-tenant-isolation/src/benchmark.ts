import { performance } from "node:perf_hooks"
import { Effect } from "effect"
import { ORDERS_PER_TENANT, TENANT_A } from "./domain.ts"
import type {
  DbError,
  OrdersService,
  TenantId
} from "./domain.ts"
import type { ExpectedTenant } from "./attacks.ts"
import type { SchemeName } from "./attacks.ts"
import type { SchemeRuntime } from "./scheme-runtime.ts"
import { withOrders } from "./scheme-runtime.ts"

export type BenchmarkQueryName =
  | "point_read_by_id"
  | "list_page_20"
  | "aggregate_count_sum"

export const BENCHMARK_QUERIES: ReadonlyArray<BenchmarkQueryName> = [
  "point_read_by_id",
  "list_page_20",
  "aggregate_count_sum"
]

export type BenchmarkConfig = {
  warmupPerQueryPerScheme: number
  samplesPerQueryPerScheme: number
  seed: number
  percentileMethod: string
}

export type BenchmarkSample = {
  scheme: SchemeName
  query: BenchmarkQueryName
  iteration: number
  ms: number
}

export type QuerySummary = {
  query: BenchmarkQueryName
  scheme: SchemeName
  samples: number
  minMs: number
  p50Ms: number
  p95Ms: number
  p99Ms: number
  maxMs: number
  meanMs: number
}

export type BenchmarkResult = {
  config: BenchmarkConfig
  summaries: ReadonlyArray<QuerySummary>
  samples: ReadonlyArray<BenchmarkSample>
  verification: BenchmarkVerification
}

export type BenchmarkVerification = {
  pointReadMatch: boolean
  pointReadDetail: string
  listRowsMatch: boolean
  listDetail: string
  aggregateMatch: boolean
  aggregateDetail: string
  expectedA: ExpectedTenant
}

const mulberry32 = (seed: number): (() => number) => {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const round4 = (value: number): number => Math.round(value * 10_000) / 10_000

const percentile = (sortedValues: ReadonlyArray<number>, p: number): number => {
  if (sortedValues.length === 0) {
    throw new Error("cannot compute percentile of empty samples")
  }
  const rank = Math.ceil((p / 100) * sortedValues.length)
  const index = Math.min(sortedValues.length - 1, Math.max(0, rank - 1))
  const value = sortedValues[index]
  if (value === undefined) {
    throw new Error("percentile index out of range")
  }
  return value
}

const summarize = (
  query: BenchmarkQueryName,
  scheme: SchemeName,
  values: ReadonlyArray<number>
): QuerySummary => {
  if (values.length === 0) {
    throw new Error(`no samples for ${scheme}/${query}`)
  }
  const sorted = [...values].sort((a, b) => a - b)
  const total = values.reduce((sum, value) => sum + value, 0)
  return {
    query,
    scheme,
    samples: values.length,
    minMs: round4(percentile(sorted, 0)),
    p50Ms: round4(percentile(sorted, 50)),
    p95Ms: round4(percentile(sorted, 95)),
    p99Ms: round4(percentile(sorted, 99)),
    maxMs: round4(percentile(sorted, 100)),
    meanMs: round4(total / values.length)
  }
}

const runTimed = async <A>(
  rt: SchemeRuntime,
  program: Effect.Effect<A, DbError, OrdersService | TenantId>
): Promise<number> => {
  const start = performance.now()
  await rt.run(TENANT_A, program)
  return performance.now() - start
}

const pointProgram = (id: number) =>
  withOrders((service) => service.findById(id))

const listProgram = (cursorId: number) =>
  withOrders((service) =>
    service.list({ limit: 20, cursorId, tenantIdFilter: null })
  )

const aggregateProgram = () =>
  withOrders((service) => service.aggregate({ tenantIdFilter: null }))

export const verifyBenchmarkQueries = async (
  rls: SchemeRuntime,
  app: SchemeRuntime,
  expectedA: ExpectedTenant
): Promise<BenchmarkVerification> => {
  const pointRls = await rls.run(TENANT_A, pointProgram(50000))
  const pointApp = await app.run(TENANT_A, pointProgram(50000))
  const pointReadMatch =
    pointRls !== null &&
    pointApp !== null &&
    pointRls.id === pointApp.id &&
    pointRls.tenant_id === pointApp.tenant_id &&
    pointRls.amount_cents === pointApp.amount_cents
  const pointReadDetail = `id=${pointRls?.id ?? "null"}/${pointApp?.id ?? "null"} tenant=${pointRls?.tenant_id ?? "null"}/${pointApp?.tenant_id ?? "null"} amount=${pointRls?.amount_cents ?? "null"}/${pointApp?.amount_cents ?? "null"}`

  const listRls = await rls.run(TENANT_A, listProgram(500))
  const listApp = await app.run(TENANT_A, listProgram(500))
  const idsRls = listRls.map((row) => row.id).join(",")
  const idsApp = listApp.map((row) => row.id).join(",")
  const listRowsMatch = idsRls === idsApp && listRls.length === 20
  const listDetail = `rlsCount=${listRls.length} appCount=${listApp.length} rlsFirst=${idsRls.split(",")[0] ?? "none"} appFirst=${idsApp.split(",")[0] ?? "none"} idsEqual=${idsRls === idsApp}`

  const aggRls = await rls.run(TENANT_A, aggregateProgram())
  const aggApp = await app.run(TENANT_A, aggregateProgram())
  const aggregateMatch =
    aggRls.count === expectedA.orderCount &&
    aggApp.count === expectedA.orderCount &&
    aggRls.sumAmountCents === expectedA.orderAmountSum &&
    aggApp.sumAmountCents === expectedA.orderAmountSum &&
    aggRls.minTenantId === TENANT_A &&
    aggRls.maxTenantId === TENANT_A &&
    aggApp.minTenantId === TENANT_A &&
    aggApp.maxTenantId === TENANT_A
  const aggregateDetail = `rls={count:${aggRls.count},sum:${aggRls.sumAmountCents ?? "null"},tenants:${aggRls.minTenantId ?? "null"}..${aggRls.maxTenantId ?? "null"}} app={count:${aggApp.count},sum:${aggApp.sumAmountCents ?? "null"},tenants:${aggApp.minTenantId ?? "null"}..${aggApp.maxTenantId ?? "null"}} expected={count:${expectedA.orderCount},sum:${expectedA.orderAmountSum}}`

  return {
    pointReadMatch,
    pointReadDetail,
    listRowsMatch,
    listDetail,
    aggregateMatch,
    aggregateDetail,
    expectedA
  }
}

export const runBenchmark = async (
  rls: SchemeRuntime,
  app: SchemeRuntime,
  expectedA: ExpectedTenant,
  config: BenchmarkConfig
): Promise<BenchmarkResult> => {
  const verification = await verifyBenchmarkQueries(rls, app, expectedA)
  if (!verification.pointReadMatch || !verification.listRowsMatch || !verification.aggregateMatch) {
    throw new Error(`benchmark query verification failed: ${JSON.stringify(verification)}`)
  }
  const rng = mulberry32(config.seed)
  const pointIds = Array.from(
    { length: config.samplesPerQueryPerScheme },
    () => 1 + Math.floor(rng() * ORDERS_PER_TENANT)
  )
  const listCursors = Array.from(
    { length: config.samplesPerQueryPerScheme },
    () => Math.floor(rng() * (ORDERS_PER_TENANT - 20))
  )
  const warmupPointId = 25000
  const warmupCursor = 25000

  const samples: Array<BenchmarkSample> = []

  for (const query of BENCHMARK_QUERIES) {
    for (let i = 0; i < config.warmupPerQueryPerScheme; i += 1) {
      if (query === "point_read_by_id") {
        await rls.run(TENANT_A, pointProgram(warmupPointId))
        await app.run(TENANT_A, pointProgram(warmupPointId))
      } else if (query === "list_page_20") {
        await rls.run(TENANT_A, listProgram(warmupCursor))
        await app.run(TENANT_A, listProgram(warmupCursor))
      } else {
        await rls.run(TENANT_A, aggregateProgram())
        await app.run(TENANT_A, aggregateProgram())
      }
    }

    const record = async (
      scheme: SchemeName,
      iteration: number,
      run: () => Promise<number>
    ): Promise<void> => {
      const ms = await run()
      samples.push({ scheme, query, iteration, ms })
    }

    for (let i = 0; i < config.samplesPerQueryPerScheme; i += 1) {
      const runRls = async (): Promise<number> => {
        if (query === "point_read_by_id") {
          const id = pointIds[i]
          if (id === undefined) {
            throw new Error("missing point id")
          }
          return runTimed(rls, pointProgram(id))
        }
        if (query === "list_page_20") {
          const cursor = listCursors[i]
          if (cursor === undefined) {
            throw new Error("missing list cursor")
          }
          return runTimed(rls, listProgram(cursor))
        }
        return runTimed(rls, aggregateProgram())
      }
      const runApp = async (): Promise<number> => {
        if (query === "point_read_by_id") {
          const id = pointIds[i]
          if (id === undefined) {
            throw new Error("missing point id")
          }
          return runTimed(app, pointProgram(id))
        }
        if (query === "list_page_20") {
          const cursor = listCursors[i]
          if (cursor === undefined) {
            throw new Error("missing list cursor")
          }
          return runTimed(app, listProgram(cursor))
        }
        return runTimed(app, aggregateProgram())
      }
      if (i % 2 === 0) {
        await record("rls", i, runRls)
        await record("app", i, runApp)
      } else {
        await record("app", i, runApp)
        await record("rls", i, runRls)
      }
    }
  }

  const summaries: Array<QuerySummary> = []
  const schemes: ReadonlyArray<SchemeName> = ["rls", "app"]
  for (const query of BENCHMARK_QUERIES) {
    for (const scheme of schemes) {
      const values = samples
        .filter((sample) => sample.query === query && sample.scheme === scheme)
        .map((sample) => sample.ms)
      summaries.push(summarize(query, scheme, values))
    }
  }

  return { config, summaries, samples, verification }
}

export const samplesToCsv = (samples: ReadonlyArray<BenchmarkSample>): string => {
  const lines = ["scheme,query,iteration,ms"]
  for (const sample of samples) {
    lines.push(
      `${sample.scheme},${sample.query},${sample.iteration},${sample.ms.toFixed(6)}`
    )
  }
  return `${lines.join("\n")}\n`
}

export const formatSummaryTable = (summaries: ReadonlyArray<QuerySummary>): string => {
  const header = "| query | scheme | samples | min ms | p50 ms | p95 ms | p99 ms | max ms | mean ms |"
  const separator = "|---|---|---:|---:|---:|---:|---:|---:|---:|"
  const rows = summaries.map(
    (row) =>
      `| ${row.query} | ${row.scheme} | ${row.samples} | ${row.minMs.toFixed(4)} | ${row.p50Ms.toFixed(4)} | ${row.p95Ms.toFixed(4)} | ${row.p99Ms.toFixed(4)} | ${row.maxMs.toFixed(4)} | ${row.meanMs.toFixed(4)} |`
  )
  return [header, separator, ...rows].join("\n")
}
