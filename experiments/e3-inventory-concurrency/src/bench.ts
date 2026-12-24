import { execFileSync } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import * as os from "node:os"
import { join } from "node:path"
import { PgClient } from "@effect/sql-pg"
import { Deferred, Effect, Fiber, Redacted, Ref } from "effect"
import { SqlClient } from "effect/sql"
import type { SqlError } from "effect/sql/SqlError"
import { GenericContainer, Wait, type StartedTestContainer } from "testcontainers"
import { readParams, type BenchParams } from "./params.ts"
import { createSchema, readSnapshot, resetScenario, type InventorySnapshot } from "./store.ts"
import { executeStrategy, strategyNames, type PurchaseOutcome, type StrategyName } from "./strategies.ts"

interface SampleRecord {
  readonly strategy: StrategyName
  readonly round: number
  readonly warmup: boolean
  readonly requestId: string
  readonly kind: PurchaseOutcome["kind"]
  readonly attempts: number
  readonly conflicts: number
  readonly latencyMs: number
  readonly message: string | null
}

interface LatencySummary {
  readonly meanMs: number
  readonly p50Ms: number
  readonly p95Ms: number
  readonly p99Ms: number
  readonly maxMs: number
}

interface RoundRecord {
  readonly strategy: StrategyName
  readonly round: number
  readonly warmup: boolean
  readonly requests: number
  readonly successes: number
  readonly soldOut: number
  readonly conflicts: number
  readonly conflictRequests: number
  readonly errors: number
  readonly attemptsTotal: number
  readonly latency: LatencySummary
  readonly availableAfter: number
  readonly orderCount: number
  readonly orderUnits: number
  readonly confirmedReservations: number
  readonly activeReservations: number
  readonly oversoldOrders: number
  readonly negativeStock: boolean
  readonly invariantOk: boolean
  readonly violations: ReadonlyArray<string>
}

interface RoundOutcome {
  readonly record: RoundRecord
  readonly samples: ReadonlyArray<SampleRecord>
}

interface StrategyAggregate {
  readonly strategy: StrategyName
  readonly roundsMeasured: number
  readonly requestsPerRound: number
  readonly samplesMeasured: number
  readonly totalSuccesses: number
  readonly meanSuccessesPerRound: number
  readonly totalSoldOut: number
  readonly totalConflicts: number
  readonly totalConflictRequests: number
  readonly totalErrors: number
  readonly totalOversoldOrders: number
  readonly latency: LatencySummary
  readonly roundP95: {
    readonly minMs: number
    readonly medianMs: number
    readonly maxMs: number
  }
  readonly invariantViolations: ReadonlyArray<string>
  readonly invariantsHold: boolean
}

const round3 = (value: number): number => Math.round(value * 1000) / 1000
const round2 = (value: number): number => Math.round(value * 100) / 100

const percentile = (sorted: ReadonlyArray<number>, p: number): number => {
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)
  return sorted[index] ?? 0
}

const summarizeLatency = (values: ReadonlyArray<number>): LatencySummary => {
  const sorted = [...values].sort((a, b) => a - b)
  let total = 0
  for (const value of sorted) total += value
  return {
    meanMs: round3(sorted.length === 0 ? 0 : total / sorted.length),
    p50Ms: round3(percentile(sorted, 0.5)),
    p95Ms: round3(percentile(sorted, 0.95)),
    p99Ms: round3(percentile(sorted, 0.99)),
    maxMs: round3(sorted[sorted.length - 1] ?? 0)
  }
}

const runCommand = (file: string, args: ReadonlyArray<string>): string => {
  try {
    return execFileSync(file, [...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()
  } catch {
    return "unavailable"
  }
}

const collectEnvironment = (params: BenchParams) => {
  const cpus = os.cpus()
  const firstCpu = cpus[0]
  return {
    recordedDate: new Date().toISOString().slice(0, 10),
    generatedAt: new Date().toISOString(),
    host: {
      platform: os.platform(),
      os: `${os.type()} ${os.release()} (${os.version()})`,
      arch: os.arch(),
      cpuModel: firstCpu?.model ?? "unknown",
      cpuCount: cpus.length,
      totalMemoryBytes: os.totalmem(),
      totalMemoryGiB: round2(os.totalmem() / 1024 ** 3)
    },
    runtimes: {
      bun: Bun.version,
      nodeFromPath: runCommand("node", ["--version"]),
      nodeCompatInBun: process.version,
      docker: runCommand("docker", ["--version"])
    },
    postgresImage: params.postgresImage,
    postgresImageId: runCommand("docker", ["image", "inspect", params.postgresImage, "--format", "{{.Id}}"])
  }
}

const evaluateRound = (
  strategy: StrategyName,
  round: number,
  warmup: boolean,
  params: BenchParams,
  samples: ReadonlyArray<SampleRecord>,
  snapshot: InventorySnapshot
): RoundRecord => {
  let successes = 0
  let soldOut = 0
  let conflictRequests = 0
  let errors = 0
  let conflicts = 0
  let attemptsTotal = 0
  for (const sample of samples) {
    attemptsTotal += sample.attempts
    conflicts += sample.conflicts
    switch (sample.kind) {
      case "success":
        successes += 1
        break
      case "sold_out":
        soldOut += 1
        break
      case "conflict":
        conflictRequests += 1
        break
      case "error":
        errors += 1
        break
    }
  }
  const latency = summarizeLatency(samples.map((sample) => sample.latencyMs))
  const oversoldOrders = Math.max(0, successes - params.initialStock)
  const negativeStock = snapshot.available < 0
  const violations: Array<string> = []
  if (successes !== 1) violations.push(`expected_1_success:${successes}`)
  if (snapshot.orderCount !== successes) violations.push(`order_count:${snapshot.orderCount}!=${successes}`)
  if (snapshot.orderUnits !== successes) violations.push(`order_units:${snapshot.orderUnits}!=${successes}`)
  if (oversoldOrders !== 0) violations.push(`oversold_orders:${oversoldOrders}`)
  if (negativeStock) violations.push(`negative_stock:${snapshot.available}`)
  if (snapshot.available !== params.initialStock - snapshot.orderUnits) {
    violations.push(`stock_conservation:${snapshot.available}+${snapshot.orderUnits}!=${params.initialStock}`)
  }
  if (errors !== 0) violations.push(`errors:${errors}`)
  const accounted = successes + soldOut + conflictRequests + errors
  if (accounted !== params.concurrency) {
    violations.push(`request_accounting:${accounted}!=${params.concurrency}`)
  }
  if (strategy === "C") {
    if (snapshot.confirmedReservations !== successes) {
      violations.push(`confirmed_reservations:${snapshot.confirmedReservations}!=${successes}`)
    }
    if (snapshot.activeReservations !== 0) {
      violations.push(`active_reservations:${snapshot.activeReservations}`)
    }
    if (snapshot.available + snapshot.confirmedReservations !== params.initialStock) {
      violations.push(
        `reservation_conservation:${snapshot.available}+${snapshot.confirmedReservations}!=${params.initialStock}`
      )
    }
  } else if (snapshot.confirmedReservations !== 0 || snapshot.activeReservations !== 0) {
    violations.push(
      `unexpected_reservations:confirmed=${snapshot.confirmedReservations},active=${snapshot.activeReservations}`
    )
  }
  return {
    strategy,
    round,
    warmup,
    requests: samples.length,
    successes,
    soldOut,
    conflicts,
    conflictRequests,
    errors,
    attemptsTotal,
    latency,
    availableAfter: snapshot.available,
    orderCount: snapshot.orderCount,
    orderUnits: snapshot.orderUnits,
    confirmedReservations: snapshot.confirmedReservations,
    activeReservations: snapshot.activeReservations,
    oversoldOrders,
    negativeStock,
    invariantOk: violations.length === 0,
    violations
  }
}

const runRound = (
  strategy: StrategyName,
  round: number,
  warmup: boolean,
  params: BenchParams,
  skuId: string
): Effect.Effect<RoundOutcome, SqlError, SqlClient.SqlClient> =>
  Effect.gen(function*() {
    yield* resetScenario(skuId, params.initialStock)
    const gate = yield* Deferred.make<void>()
    const allReady = yield* Deferred.make<void>()
    const readyCount = yield* Ref.make(0)
    const requestIds = Array.from(
      { length: params.concurrency },
      (_, index) => `req-${strategy}-${warmup ? "warmup" : "measured"}-${round}-${index + 1}`
    )
    const fibers: Array<Fiber.Fiber<{ readonly requestId: string; readonly result: PurchaseOutcome; readonly latencyMs: number }, never>> = []
    for (const requestId of requestIds) {
      const fiber = yield* Effect.forkChild(
        Effect.gen(function*() {
          const count = yield* Ref.updateAndGet(readyCount, (current) => current + 1)
          if (count === params.concurrency) {
            yield* Deferred.succeed(allReady, undefined)
          }
          yield* Deferred.await(gate)
          const started = performance.now()
          const result = yield* executeStrategy(strategy, skuId, requestId, params.maxAttempts)
          const latencyMs = performance.now() - started
          return { requestId, result, latencyMs }
        }),
        { startImmediately: true }
      )
      fibers.push(fiber)
    }
    yield* Deferred.await(allReady)
    yield* Deferred.succeed(gate, undefined)
    const rawSamples = yield* Fiber.joinAll(fibers)
    const snapshot = yield* readSnapshot(skuId)
    const samples: ReadonlyArray<SampleRecord> = rawSamples.map((item) => ({
      strategy,
      round,
      warmup,
      requestId: item.requestId,
      kind: item.result.kind,
      attempts: item.result.attempts,
      conflicts: item.result.conflicts,
      latencyMs: round3(item.latencyMs),
      message: item.result.message
    }))
    const record = evaluateRound(strategy, round, warmup, params, samples, snapshot)
    return { record, samples }
  })

const aggregateStrategy = (
  strategy: StrategyName,
  records: ReadonlyArray<RoundRecord>,
  samples: ReadonlyArray<SampleRecord>,
  params: BenchParams
): StrategyAggregate => {
  const measuredRecords = records.filter((record) => record.strategy === strategy && !record.warmup)
  const measuredSamples = samples.filter((sample) => sample.strategy === strategy && !sample.warmup)
  const latency = summarizeLatency(measuredSamples.map((sample) => sample.latencyMs))
  const roundP95s = measuredRecords.map((record) => record.latency.p95Ms).sort((a, b) => a - b)
  const violations: Array<string> = []
  for (const record of records) {
    if (record.strategy !== strategy) continue
    for (const violation of record.violations) {
      violations.push(`round=${record.round}${record.warmup ? "(warmup)" : ""}:${violation}`)
    }
  }
  const sum = (pick: (record: RoundRecord) => number): number =>
    measuredRecords.reduce((total, record) => total + pick(record), 0)
  const totalSuccesses = sum((record) => record.successes)
  const roundsMeasured = measuredRecords.length
  return {
    strategy,
    roundsMeasured,
    requestsPerRound: params.concurrency,
    samplesMeasured: measuredSamples.length,
    totalSuccesses,
    meanSuccessesPerRound: round3(roundsMeasured === 0 ? 0 : totalSuccesses / roundsMeasured),
    totalSoldOut: sum((record) => record.soldOut),
    totalConflicts: sum((record) => record.conflicts),
    totalConflictRequests: sum((record) => record.conflictRequests),
    totalErrors: sum((record) => record.errors),
    totalOversoldOrders: sum((record) => record.oversoldOrders),
    latency,
    roundP95: {
      minMs: round3(roundP95s[0] ?? 0),
      medianMs: round3(percentile(roundP95s, 0.5)),
      maxMs: round3(roundP95s[roundP95s.length - 1] ?? 0)
    },
    invariantViolations: violations,
    invariantsHold: violations.length === 0
  }
}

const csvCell = (value: string | number | boolean): string => {
  const text = String(value)
  return /[",\r\n]/.test(text) ? `"${text.replaceAll("\"", "\"\"")}"` : text
}

const csvLine = (cells: ReadonlyArray<string | number | boolean>): string => cells.map(csvCell).join(",")

const formatMs = (value: number): string => value.toFixed(3)

const renderSummaryMd = (
  aggregates: ReadonlyArray<StrategyAggregate>,
  params: BenchParams
): string => {
  const lines = [
    `| 策略 | 测量轮数 | 每轮请求 | 成功总数 | 成功/轮均值 | 超卖单数 | 冲突总数(含重试) | 终止冲突请求 | 错误 | p50 ms | p95 ms | p99 ms | max ms | 每轮 p95 范围 ms | 不变式 |`,
    `|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|`
  ]
  for (const item of aggregates) {
    lines.push(
      `| ${item.strategy} | ${item.roundsMeasured} | ${item.requestsPerRound} | ${item.totalSuccesses} | ${item.meanSuccessesPerRound} | ${item.totalOversoldOrders} | ${item.totalConflicts} | ${item.totalConflictRequests} | ${item.totalErrors} | ${formatMs(item.latency.p50Ms)} | ${formatMs(item.latency.p95Ms)} | ${formatMs(item.latency.p99Ms)} | ${formatMs(item.latency.maxMs)} | ${formatMs(item.roundP95.minMs)}–${formatMs(item.roundP95.maxMs)} (中位 ${formatMs(item.roundP95.medianMs)}) | ${item.invariantsHold ? "PASS" : "FAIL"} |`
    )
  }
  lines.push("")
  lines.push(`参数：rounds=${params.rounds}，concurrency=${params.concurrency}，warmupRounds=${params.warmupRounds}，maxAttempts=${params.maxAttempts}，poolMax=${params.poolMax}，initialStock=${params.initialStock}。`)
  return `${lines.join("\n")}\n`
}

const writeEvidence = async (dir: string, files: Readonly<Record<string, string>>): Promise<void> => {
  await mkdir(dir, { recursive: true })
  await Promise.all(
    Object.entries(files).map(([name, content]) => writeFile(join(dir, name), content, "utf8"))
  )
}

const runBenchmark = (
  params: BenchParams,
  log: (line: string) => void,
  logLines: Array<string>
): Effect.Effect<void, SqlError | Error, SqlClient.SqlClient> =>
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    yield* createSchema
    const dbInfoRows = yield* sql<{ readonly server_version: string; readonly max_connections: string }>`
      SELECT current_setting('server_version') AS server_version,
             current_setting('max_connections') AS max_connections
    `
    const dbInfoRow = dbInfoRows[0]
    const database = {
      serverVersion: dbInfoRow?.server_version ?? "unknown",
      maxConnections: dbInfoRow?.max_connections ?? "unknown",
      applicationName: "fox-mall-e3",
      poolMaxConnections: params.poolMax
    }
    const environment = collectEnvironment(params)
    const skuId = "sku-last-1"
    log(`E3 库存并发实验 ${environment.generatedAt}`)
    log(`环境：${environment.host.os}; ${environment.host.cpuModel} x${environment.host.cpuCount}; RAM ${environment.host.totalMemoryGiB} GiB`)
    log(`运行时：bun ${environment.runtimes.bun}; node ${environment.runtimes.nodeFromPath}; node(compat in bun) ${environment.runtimes.nodeCompatInBun}; ${environment.runtimes.docker}`)
    log(`Postgres：${environment.postgresImage} (${environment.postgresImageId}); server ${database.serverVersion}; max_connections=${database.maxConnections}`)
    log(`参数：rounds=${params.rounds} concurrency=${params.concurrency} warmupRounds=${params.warmupRounds} maxAttempts=${params.maxAttempts} poolMax=${params.poolMax} initialStock=${params.initialStock}`)

    const records: Array<RoundRecord> = []
    const samples: Array<SampleRecord> = []

    const runOne = (strategy: StrategyName, round: number, warmup: boolean) =>
      Effect.gen(function*() {
        const outcome = yield* runRound(strategy, round, warmup, params, skuId)
        records.push(outcome.record)
        samples.push(...outcome.samples)
        const record = outcome.record
        const label = warmup ? `warmup` : `round ${String(round).padStart(2, "0")}`
        log(
          `[${strategy}] ${label}: success=${record.successes} sold_out=${record.soldOut} conflicts=${record.conflicts} conflict_requests=${record.conflictRequests} errors=${record.errors} oversell=${record.oversoldOrders} attempts=${record.attemptsTotal} p50=${formatMs(record.latency.p50Ms)}ms p95=${formatMs(record.latency.p95Ms)}ms max=${formatMs(record.latency.maxMs)}ms available=${record.availableAfter} orders=${record.orderCount} confirmed_res=${record.confirmedReservations} active_res=${record.activeReservations} invariant=${record.invariantOk ? "PASS" : "FAIL"}`
        )
        if (!record.invariantOk) {
          log(`  violations: ${record.violations.join("; ")}`)
        }
      })

    for (let warmupIndex = 1; warmupIndex <= params.warmupRounds; warmupIndex += 1) {
      for (const strategy of strategyNames) {
        yield* runOne(strategy, warmupIndex, true)
      }
    }

    for (let round = 1; round <= params.rounds; round += 1) {
      for (const strategy of strategyNames) {
        yield* runOne(strategy, round, false)
      }
    }

    const aggregates = strategyNames.map((strategy) => aggregateStrategy(strategy, records, samples, params))
    const allViolations = aggregates.flatMap((item) => item.invariantViolations)
    const methodology = {
      scenario: `single SKU (${skuId}) with initial available stock ${params.initialStock}; ${params.concurrency} concurrent purchase requests, each buying 1 unit`,
      concurrencyMechanism: `${params.concurrency} fibers forked via Effect.forkChild; each signals readiness then awaits a Deferred gate; parent releases gate only after all fibers are ready`,
      latencyMeasurement: "performance.now() inside each request fiber from gate release to request completion, including pool checkout, SQL statements and commit/rollback",
      percentileMethod: "nearest-rank on ascending sorted samples: index = ceil(p * n) - 1; per-round p95 uses n=concurrency measured samples, aggregate p95 uses n=rounds*concurrency samples",
      warmup: `${params.warmupRounds} warmup round(s) per strategy before measured rounds; warmup samples are recorded but excluded from aggregate statistics`,
      pool: `one shared @effect/sql-pg PgClient pool (maxConnections=${params.poolMax}, minConnections=0, idleTimeout=10 minutes, connectTimeout=10 seconds) and same database for all strategies`,
      optimisticRetry: `max ${params.maxAttempts} attempts per request; each attempt re-reads available/version then UPDATE ... WHERE version = ? AND available > 0; 0 rows updated counts as one version conflict and retries immediately without sleep; exhausting attempts returns terminal conflict`,
      reservationStrategy: "partial unique index reservations(sku_id) WHERE status IN ('active','confirmed'); INSERT ... ON CONFLICT DO NOTHING RETURNING; 0 rows means unique conflict; winner decrements inventory, inserts order and sets reservation confirmed in the same transaction"
    }

    log("")
    log("汇总（仅测量轮，warmup 排除）：")
    const summaryMd = renderSummaryMd(aggregates, params)
    for (const line of summaryMd.trimEnd().split("\n")) log(line)
    log("")
    log(`样本：每策略 ${aggregates[0]?.samplesMeasured ?? 0} 个测量样本（${params.rounds} 轮 × ${params.concurrency} 请求），另加 ${params.warmupRounds} 轮 warmup/策略。`)
    log(`不变式：${allViolations.length === 0 ? "全部通过" : `${allViolations.length} 项失败`}`)

    const roundsJson = `${JSON.stringify(records, null, 2)}\n`
    const summaryJson = `${JSON.stringify({
      generatedAt: environment.generatedAt,
      recordedDate: environment.recordedDate,
      params,
      environment,
      database,
      methodology,
      aggregates,
      invariantFailures: allViolations,
      rounds: records
    }, null, 2)}\n`
    const roundsCsv = [
      csvLine([
        "strategy", "round", "warmup", "requests", "successes", "sold_out", "conflicts", "conflict_requests",
        "errors", "attempts_total", "mean_ms", "p50_ms", "p95_ms", "p99_ms", "max_ms", "available_after",
        "order_count", "order_units", "confirmed_reservations", "active_reservations", "oversold_orders",
        "negative_stock", "invariant_ok", "violations"
      ]),
      ...records.map((record) => csvLine([
        record.strategy, record.round, record.warmup, record.requests, record.successes, record.soldOut,
        record.conflicts, record.conflictRequests, record.errors, record.attemptsTotal, record.latency.meanMs,
        record.latency.p50Ms, record.latency.p95Ms, record.latency.p99Ms, record.latency.maxMs,
        record.availableAfter, record.orderCount, record.orderUnits, record.confirmedReservations,
        record.activeReservations, record.oversoldOrders, record.negativeStock, record.invariantOk,
        record.violations.join(";")
      ]))
    ].join("\n") + "\n"
    const requestsCsv = [
      csvLine(["strategy", "round", "warmup", "request_id", "kind", "attempts", "conflicts", "latency_ms", "message"]),
      ...samples.map((sample) => csvLine([
        sample.strategy, sample.round, sample.warmup, sample.requestId, sample.kind, sample.attempts,
        sample.conflicts, sample.latencyMs, sample.message ?? ""
      ]))
    ].join("\n") + "\n"
    const summaryCsv = [
      csvLine([
        "strategy", "rounds_measured", "requests_per_round", "samples_measured", "total_successes",
        "mean_successes_per_round", "total_sold_out", "total_conflicts", "total_conflict_requests",
        "total_errors", "total_oversold_orders", "mean_ms", "p50_ms", "p95_ms", "p99_ms", "max_ms",
        "round_p95_min_ms", "round_p95_median_ms", "round_p95_max_ms", "invariants_hold"
      ]),
      ...aggregates.map((item) => csvLine([
        item.strategy, item.roundsMeasured, item.requestsPerRound, item.samplesMeasured, item.totalSuccesses,
        item.meanSuccessesPerRound, item.totalSoldOut, item.totalConflicts, item.totalConflictRequests,
        item.totalErrors, item.totalOversoldOrders, item.latency.meanMs, item.latency.p50Ms, item.latency.p95Ms,
        item.latency.p99Ms, item.latency.maxMs, item.roundP95.minMs, item.roundP95.medianMs,
        item.roundP95.maxMs, item.invariantsHold
      ]))
    ].join("\n") + "\n"
    const stdout = `${logLines.join("\n")}\n`
    const files: Record<string, string> = {
      "summary.json": summaryJson,
      "rounds.json": roundsJson,
      "rounds.csv": roundsCsv,
      "requests.csv": requestsCsv,
      "summary.csv": summaryCsv,
      "summary.md": `# E3 库存并发实测汇总\n\n${summaryMd}`,
      "stdout.txt": stdout
    }
    yield* Effect.tryPromise({
      try: () => writeEvidence(params.outDir, files),
      catch: (cause) => new Error(`failed to write evidence: ${String(cause)}`)
    })
    console.log(`证据目录：${params.outDir}`)
    if (allViolations.length > 0) {
      return yield* Effect.fail(new Error(`invariant failures: ${allViolations.join("; ")}`))
    }
  })

const startContainer = (params: BenchParams) =>
  Effect.tryPromise({
    try: () =>
      new GenericContainer(params.postgresImage)
        .withEnvironment({
          POSTGRES_USER: "postgres",
          POSTGRES_PASSWORD: "postgres",
          POSTGRES_DB: "fox_mall"
        })
        .withExposedPorts(5432)
        .withCommand(["postgres", "-c", "max_connections=200"])
        .withWaitStrategy(Wait.forLogMessage("database system is ready to accept connections", 2))
        .start(),
    catch: (cause) => new Error(`failed to start postgres container: ${String(cause)}`)
  })

const stopContainer = (container: StartedTestContainer) =>
  Effect.sync(() => {
    const id = container.getId()
    try {
      execFileSync("docker", ["rm", "-f", "-v", id], { stdio: "ignore", timeout: 30000 })
    } catch {
      return
    }
  })

const program = Effect.scoped(
  Effect.gen(function*() {
    const params = readParams()
    const logLines: Array<string> = []
    const log = (line: string): void => {
      logLines.push(line)
      console.log(line)
    }
    const container = yield* Effect.acquireRelease(startContainer(params), stopContainer)
    const url = `postgres://postgres:postgres@127.0.0.1:${container.getMappedPort(5432)}/fox_mall`
    const pgLayer = PgClient.layer({
      url: Redacted.make(url),
      applicationName: "fox-mall-e3",
      maxConnections: params.poolMax,
      minConnections: 0,
      idleTimeout: "10 minutes",
      connectTimeout: "10 seconds"
    })
    yield* runBenchmark(params, log, logLines).pipe(Effect.provide(pgLayer))
  })
)

await Effect.runPromise(program).catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
