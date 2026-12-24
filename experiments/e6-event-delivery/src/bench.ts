import { BunServices } from "@effect/platform-bun"
import { PgClient } from "@effect/sql-pg"
import { Clock, Effect, Layer, Redacted } from "effect"
import { SqlClient, type SqlError } from "effect/sql"
import { mkdir, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { startPostgresContainer } from "./postgres.ts"
import {
  BACKOFF_BASE_MS,
  BUSINESS_CONCURRENCY,
  BUSINESS_MAX_CONNECTIONS,
  DISPATCH_BATCH_SIZE,
  DISPATCH_POLL_MS,
  DISPATCH_WORKERS,
  DRAIN_POLL_MS,
  MAX_ATTEMPTS,
  POSTGRES_DB,
  POSTGRES_IMAGE,
  POSTGRES_PASSWORD,
  POSTGRES_USER,
  PROVIDER_LATENCY_MS,
  PROVIDER_MAX_CONNECTIONS,
  ROUNDS,
  SAMPLE_SIZE,
  WARMUP_SAMPLE_SIZE
} from "./config.ts"
import { FAULT_CYCLE } from "./faults.ts"
import { makeMockProviderLayer, MockProvider } from "./provider.ts"
import { resetSchema } from "./schema.ts"
import {
  runBaselineScenario,
  runOutboxScenario,
  type RoundResult,
  type ScenarioName
} from "./scenarios.ts"

type MeasuredRound = RoundResult & { readonly wallMs: number }

interface NumericSummary {
  readonly median: number
  readonly min: number
  readonly max: number
}

type NumericAggregate = Record<string, NumericSummary>

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const flattenNumbers = (prefix: string, value: unknown, out: Record<string, number>): void => {
  if (typeof value === "number") {
    out[prefix] = value
    return
  }
  if (isPlainRecord(value)) {
    for (const [key, nested] of Object.entries(value)) {
      const nextPrefix = prefix === "" ? key : `${prefix}.${key}`
      flattenNumbers(nextPrefix, nested, out)
    }
  }
}

const median = (values: ReadonlyArray<number>): number => {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
}

const aggregateRounds = (rounds: ReadonlyArray<MeasuredRound>): NumericAggregate => {
  const flattened = rounds.map((round) => {
    const out: Record<string, number> = {}
    flattenNumbers("", round, out)
    return out
  })
  const keys = new Set<string>()
  for (const item of flattened) {
    for (const key of Object.keys(item)) keys.add(key)
  }
  const result: NumericAggregate = {}
  for (const key of keys) {
    const values: Array<number> = []
    for (const item of flattened) {
      const value = item[key]
      if (value !== undefined) values.push(value)
    }
    const min = values.length === 0 ? 0 : Math.min(...values)
    const max = values.length === 0 ? 0 : Math.max(...values)
    result[key] = { median: median(values), min, max }
  }
  return result
}

const roundNumber = (round: MeasuredRound, key: string): number | undefined => {
  const out: Record<string, number> = {}
  flattenNumbers("", round, out)
  return out[key]
}

const formatNumber = (value: number): string => {
  if (Number.isInteger(value)) return String(value)
  const rounded = Math.round(value * 100) / 100
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2)
}

const formatSummary = (summary: NumericSummary | undefined): string => {
  if (summary === undefined) return "-"
  if (summary.min === summary.max || Math.abs(summary.max - summary.min) < 0.005) {
    return formatNumber(summary.median)
  }
  return `${formatNumber(summary.median)} (${formatNumber(summary.min)}–${formatNumber(summary.max)})`
}

const readCommandVersion = (command: ReadonlyArray<string>, fallback: string): string => {
  try {
    const proc = Bun.spawnSync([...command])
    if (proc.exitCode !== 0) return fallback
    const output = proc.stdout.toString().trim()
    return output === "" ? fallback : output
  } catch {
    return fallback
  }
}

const runBenchmark = Effect.gen(function*() {
  const scenarios: ReadonlyArray<ScenarioName> = ["baseline-in-tx", "baseline-after-commit", "outbox"]

  const warmup: Partial<Record<ScenarioName, MeasuredRound>> = {}
  for (const scenario of scenarios) {
    yield* resetSchema()
    warmup[scenario] = yield* timedScenario(scenario, WARMUP_SAMPLE_SIZE)
    yield* Effect.log(`warmup done: ${scenario} (${warmup[scenario]?.wallMs ?? 0}ms)`)
  }

  const rounds: Record<ScenarioName, Array<MeasuredRound>> = {
    "baseline-in-tx": [],
    "baseline-after-commit": [],
    outbox: []
  }

  for (let roundIndex = 1; roundIndex <= ROUNDS; roundIndex += 1) {
    for (const scenario of scenarios) {
      yield* resetSchema()
      const result = yield* timedScenario(scenario, SAMPLE_SIZE)
      rounds[scenario].push(result)
      yield* Effect.log(`round ${roundIndex} done: ${scenario} (${result.wallMs}ms)`)
    }
  }

  return { warmup, rounds }
})

const timedScenario = (
  scenario: ScenarioName,
  sampleSize: number
): Effect.Effect<MeasuredRound, SqlError.SqlError, SqlClient.SqlClient | MockProvider> =>
  Effect.gen(function*() {
    const started = yield* Clock.currentTimeMillis
    const base =
      scenario === "outbox"
        ? yield* runOutboxScenario(sampleSize)
        : yield* runBaselineScenario(scenario, sampleSize)
    const elapsed = (yield* Clock.currentTimeMillis) - started
    return { ...base, wallMs: elapsed }
  })

const buildSummary = (
  raw: {
    readonly metadata: Record<string, unknown>
    readonly rounds: Record<ScenarioName, Array<MeasuredRound>>
    readonly aggregate: Record<ScenarioName, NumericAggregate>
  }
): string => {
  const metadata = raw.metadata
  const environment = isPlainRecord(metadata["machine"]) ? metadata["machine"] : {}
  const runtime = isPlainRecord(metadata["runtime"]) ? metadata["runtime"] : {}
  const config = isPlainRecord(metadata["config"]) ? metadata["config"] : {}
  const getString = (record: Record<string, unknown>, key: string): string => {
    const value = record[key]
    return typeof value === "string" || typeof value === "number" ? String(value) : "-"
  }
  const baseline = raw.aggregate["baseline-in-tx"]
  const afterCommit = raw.aggregate["baseline-after-commit"]
  const outbox = raw.aggregate["outbox"]

  const row = (label: string, key: string): string =>
    `| ${label} | ${formatSummary(baseline[key])} | ${formatSummary(afterCommit[key])} | ${formatSummary(outbox[key])} |`

  const comparisonKeys: Array<[string, string]> = [
    ["业务尝试数", "sampleSize"],
    ["已提交订单数", "consistency.ordersCommitted"],
    ["未提交订单数", "consistency.ordersNotCommitted"],
    ["DB 写失败注入（首事务回滚）", "dbWriteFailures"],
    ["副作用行数（provider_effects）", "consistency.sideEffectRows"],
    ["有副作用的已提交订单数", "consistency.eventsWithSideEffect"],
    ["恰好一个副作用的订单数", "consistency.consistentOrders"],
    ["丢失事件数（已提交但无副作用）", "consistency.lostEvents"],
    ["重复订单数（>1 副作用）", "consistency.duplicatedOrderIds"],
    ["重复副作用行数", "consistency.duplicateSideEffects"],
    ["孤儿订单数（有副作用无订单）", "consistency.orphanOrderIds"],
    ["孤儿副作用行数", "consistency.orphanSideEffects"],
    ["不一致事件/订单数", "consistency.inconsistentIds"],
    ["provider 调用总次数", "providerCalls.total"],
    ["调用前失败（未产生副作用）", "providerCalls.failedBefore"],
    ["副作用已产生但报超时", "providerCalls.failedAfter"],
    ["新副作用写入成功", "providerCalls.applied"],
    ["幂等去重命中（deduped）", "providerCalls.deduped"],
    ["provider 副作用表总行数", "providerEffects.total"]
  ]

  const outboxRow = (label: string, key: string): string => `| ${label} | ${formatSummary(outbox[key])} |`
  const outboxKeys: Array<[string, string]> = [
    ["业务写完成后：outbox 行数", "outbox.invariantsAfterBusinessWrites.outboxRows"],
    ["业务写完成后：有订单无 outbox", "outbox.invariantsAfterBusinessWrites.ordersWithoutOutbox"],
    ["业务写完成后：有 outbox 无订单", "outbox.invariantsAfterBusinessWrites.outboxWithoutOrders"],
    ["业务写完成后：单订单多条 outbox", "outbox.invariantsAfterBusinessWrites.duplicateOutboxPerOrder"],
    ["首轮 drain 后 dead_letter（待人工/补偿）", "outbox.deadLettered"],
    ["标记待人工复核（manualReviewParked）", "outbox.manualReviewParked"],
    ["重放 re-drive 重新入队数", "outbox.redriven"],
    ["重放后成功送达数", "outbox.recoveredViaRedrive"],
    ["最终 dead_letter 数", "outbox.finalDeadLetter"],
    ["最终 delivered 状态数", "outbox.statusAfterRedrive.delivered"],
    ["最终 attempt=1 的事件数", "outbox.attemptsAfterRedrive.1"],
    ["最终 attempt=2 的事件数", "outbox.attemptsAfterRedrive.2"],
    ["最终 attempt=3 的事件数（重放后 attempt 归零，故通常为 0）", "outbox.attemptsAfterRedrive.3"],
    ["attempt 日志：delivered", "outbox.attemptLogBeforeFullReplay.delivered"],
    ["attempt 日志：retry_scheduled", "outbox.attemptLogBeforeFullReplay.retry_scheduled"],
    ["attempt 日志：dead_lettered", "outbox.attemptLogBeforeFullReplay.dead_lettered"],
    ["attempt 日志：redriven", "outbox.attemptLogBeforeFullReplay.redriven"],
    ["re-drive 后 replay_count>0 的事件数（全量重放前）", "outbox.replayDistributionAfterRedrive.1"],
    ["全量幂等重放：重放事件数", "outbox.fullReplay.replayedEvents"],
    ["全量幂等重放：provider 调用增量", "outbox.fullReplay.providerCallsDelta"],
    ["全量幂等重放：deduped 增量", "outbox.fullReplay.dedupedDelta"],
    ["全量幂等重放：新增副作用行", "outbox.fullReplay.newEffectsDelta"],
    ["全量幂等重放：去重后副作用总数", "outbox.fullReplay.uniqueEffectsAfter"],
    ["全量幂等重放后丢失事件", "outbox.fullReplay.lostEventsAfterReplay"],
    ["全量幂等重放后重复副作用", "outbox.fullReplay.duplicateSideEffectsAfterReplay"]
  ]

  const latencyRow = (label: string, group: string): string => {
    const prefix = `outbox.latency.${group}`
    return `| ${label} | ${formatSummary(outbox[`${prefix}.count`])} | ${formatSummary(outbox[`${prefix}.p50Ms`])} | ${formatSummary(outbox[`${prefix}.p95Ms`])} | ${formatSummary(outbox[`${prefix}.maxMs`])} | ${formatSummary(outbox[`${prefix}.meanMs`])} |`
  }

  const latencyGroups: Array<[string, string]> = [
    ["全部送达事件", "overall"],
    ["clean（首次即成功）", "clean"],
    ["provider 首次失败后重试成功", "providerTransientRetry"],
    ["provider 超时（已产生副作用）后去重重试", "providerTimeoutDeduped"],
    ["DB 写失败后业务重试成功", "dbWriteRetried"],
    ["持续故障 → 待人工 → 重放恢复", "parkedAndRedriven"]
  ]

  const perRoundLine = (scenario: ScenarioName): string => {
    const items = raw.rounds[scenario].map((round, index) => {
      const lost = roundNumber(round, "consistency.lostEvents") ?? 0
      const dup = roundNumber(round, "consistency.duplicateSideEffects") ?? 0
      const inconsistent = roundNumber(round, "consistency.inconsistentIds") ?? 0
      const p50 = roundNumber(round, "outbox.latency.overall.p50Ms")
      const p95 = roundNumber(round, "outbox.latency.overall.p95Ms")
      const latency = p50 === undefined || p95 === undefined ? "" : `，p50=${formatNumber(p50)}ms，p95=${formatNumber(p95)}ms`
      return `第 ${index + 1} 轮：lost=${lost}，duplicate=${dup}，inconsistent=${inconsistent}${latency}`
    })
    return `- **${scenario}**：${items.join("；")}`
  }

  const lines: Array<string> = [
    `# E6 事件投递实验原始汇总（${getString(metadata, "date")}）`,
    "",
    "> 本文件由 `experiments/e6-event-delivery/src/bench.ts` 真实运行后生成；结构化原始数据见同目录 `raw.json`。表中为 3 轮实测的中位数（括号内为 3 轮的最小值–最大值）；三列分别为两种直接调用基线与 Outbox。",
    "",
    "## 环境与运行",
    "",
    `- 实测时间（UTC）：${getString(metadata, "measuredAt")}`,
    `- OS：${getString(environment, "os")}，${getString(environment, "version")}，arch=${getString(environment, "arch")}`,
    `- CPU：${getString(environment, "cpuModel")}，逻辑核 ${getString(environment, "logicalCores")}`,
    `- RAM：${getString(environment, "totalMemGiB")} GiB`,
    `- Bun：${getString(runtime, "bun")}，Node（系统 PATH）：${getString(runtime, "node")}（Bun 进程内 process.version=${getString(runtime, "bunNodeCompat")}），${getString(runtime, "docker")}`,
    `- Postgres 容器镜像：${getString(metadata, "postgresImage")}（testcontainers，随机映射端口，连接串 127.0.0.1:<mapped>）`,
    `- 样本：每轮 ${getString(metadata, "sampleSize")} 次业务操作；warmup 每场景 ${getString(metadata, "warmupSampleSize")} 次；每场景实测 ${getString(metadata, "roundsPerScenario")} 轮；每次运行重建表。`,
    `- 配置：业务写并发=${getString(config, "businessConcurrency")}，dispatcher workers=${getString(config, "dispatchWorkers")}，claim batch=${getString(config, "dispatchBatchSize")}，poll=${getString(config, "dispatchPollMs")}ms，drain poll=${getString(config, "drainPollMs")}ms，mock provider 延迟=${getString(config, "providerLatencyMs")}ms，退避基数=${getString(config, "backoffBaseMs")}ms（指数退避），最大尝试=${getString(config, "maxAttempts")}`,
    "",
    "## 测量方法",
    "",
    "- 固定 20 槽故障计划（按样本序号 `index % 20`）：槽 0 为持续 provider 故障（前 3 次 `fail_before`）；槽 1 为首次业务写事务注入 DB 失败（`SimulatedDbFailure`，回滚）；槽 2–5 为 provider 首次 `fail_before`；槽 6–7 为 provider 首次已落副作用后返回超时（`fail_after`）；槽 8–19 为正常。",
    "- `direct-in-tx`：订单 INSERT 与 provider 调用在同一 DB 事务，provider 失败在事务内朴素重试 1 次（无幂等键）；任一次最终失败或 DB 注入失败都会回滚事务。业务写失败不重试。",
    "- `direct-after-commit`：订单先提交事务，再直接调用 provider（无幂等键，失败朴素重试 1 次）；业务写遇 DB 注入失败即返回失败、不重试、不调用 provider。",
    "- `outbox`：订单与 outbox 在同一事务提交；DB 注入失败回滚后业务侧重试 1 次（故 1000 个事件全部提交）。dispatcher 在业务写开始前启动、与业务写并发运行，以 `FOR UPDATE SKIP LOCKED` 批量认领，失败按指数退避（25ms、50ms）排 next_attempt_at，超过 3 次进入 `dead_letter`（标记待人工）；业务写全部完成且 pending/processing 排空后，模拟 provider 恢复并 `redrive` 重新入队。投递带 `idempotency_key = event_id`，mock provider 用唯一索引原子去重（消费端按 event id 幂等）。",
    "- 延迟：由数据库 `clock_timestamp()` 记录每条 outbox 插入时间 `created_at`（其业务事务内）与成功投递时间 `delivered_at`（provider 成功返回后更新），延迟 = `delivered_at - created_at`，包含剩余提交时间、轮询等待、退避、重试与待人工重放等待；使用真实时钟（Bun 运行时 live Clock），未使用 TestClock 压缩/推进时间。分位数为线性插值（等价 `percentile_cont`）。",
    "- 全量幂等重放探针：主流程与 redrive 完成后，把全部 delivered 事件重置为 pending（保留 provider 侧幂等键）再全部重投一次，验证重复投递被消费端去重。",
    "",
    "## 基线 vs Outbox",
    "",
    "| 指标 | direct-in-tx | direct-after-commit | outbox |",
    "|---|---:|---:|---:|",
    ...comparisonKeys.map(([label, key]) => row(label, key)),
    "",
    "## Outbox 故障补偿 / 重放 / 幂等",
    "",
    "| 指标 | outbox（3 轮中位数，括号为范围） |",
    "|---|---:|",
    ...outboxKeys.map(([label, key]) => outboxRow(label, key)),
    "",
    "## Outbox 延迟（从 outbox 插入到成功送达，ms）",
    "",
    "| 分组 | 样本数 | p50 | p95 | max | mean |",
    "|---|---:|---:|---:|---:|---:|",
    ...latencyGroups.map(([label, group]) => latencyRow(label, group)),
    "",
    "## 每轮明细",
    "",
    perRoundLine("baseline-in-tx"),
    perRoundLine("baseline-after-commit"),
    perRoundLine("outbox"),
    "",
    "## 原始文件",
    "",
    "- `raw.json`：元数据、warmup、3 轮完整指标、聚合结果。",
    "- `environment.txt`：机器与运行时版本纯文本记录。",
    "- `delivery-log.txt`（如存在）：本次运行的 stdout/stderr。"
  ]

  return `${lines.join("\n")}\n`
}

const writeEvidence = (
  evidenceDir: string,
  measuredOn: string,
  measuredAt: string,
  warmup: Partial<Record<ScenarioName, MeasuredRound>>,
  rounds: Record<ScenarioName, Array<MeasuredRound>>
): Effect.Effect<void> =>
  Effect.promise(async () => {
    const cpus = os.cpus()
    const cpuModel = cpus[0]?.model ?? "unknown"
    const totalMemBytes = os.totalmem()
    const totalMemGiB = Math.round((totalMemBytes / (1024 * 1024 * 1024)) * 10) / 10
    const runtime = {
      bun: Bun.version,
      node: readCommandVersion(["node", "--version"], "unavailable"),
      bunNodeCompat: process.version,
      docker: readCommandVersion(["docker", "--version"], "unavailable")
    }
    const machine = {
      os: `${os.platform()} ${os.release()}`,
      version: os.version(),
      arch: os.arch(),
      cpuModel,
      logicalCores: cpus.length,
      totalMemBytes,
      totalMemGiB
    }
    const config = {
      businessConcurrency: BUSINESS_CONCURRENCY,
      dispatchWorkers: DISPATCH_WORKERS,
      dispatchBatchSize: DISPATCH_BATCH_SIZE,
      dispatchPollMs: DISPATCH_POLL_MS,
      drainPollMs: DRAIN_POLL_MS,
      providerLatencyMs: PROVIDER_LATENCY_MS,
      backoffBaseMs: BACKOFF_BASE_MS,
      maxAttempts: MAX_ATTEMPTS,
      businessMaxConnections: BUSINESS_MAX_CONNECTIONS,
      providerMaxConnections: PROVIDER_MAX_CONNECTIONS
    }
    const faultPlan = {
      cycle: FAULT_CYCLE,
      persistentOutageFirstAttempts: MAX_ATTEMPTS,
      slots: {
        "0": "provider fail_before on attempts 1..3 (persistent outage window; outbox dead_letter -> redrive after recovery)",
        "1": "first business write transaction fails before commit (rollback); outbox retries business write once",
        "2-5": "provider fail_before on first provider call only",
        "6-7": "provider applies side effect then returns timeout (fail_after) on first call only",
        "8-19": "clean"
      }
    }
    const metadata = {
      experiment: "E6 event delivery: direct call baselines vs transactional outbox",
      date: measuredOn,
      measuredAt,
      runtime,
      machine,
      postgresImage: POSTGRES_IMAGE,
      sampleSize: SAMPLE_SIZE,
      warmupSampleSize: WARMUP_SAMPLE_SIZE,
      roundsPerScenario: ROUNDS,
      config,
      faultPlan,
      measurement: {
        latencySource: "Postgres clock_timestamp() at outbox insert (inside business tx) and at successful provider ack update",
        latencyIncludes: "commit tail, polling, backoff, retries, redrive wait, provider mock latency (2ms); dispatcher runs concurrently with business writes",
        clock: "live Effect Clock in dispatcher claim due-time; real time sleep; TestClock covered in unit test only",
        percentiles: "linear interpolation, equivalent to percentile_cont, computed in JS over all delivered outbox rows",
        provider: "mock provider writes provider_effects/provider_calls through an independent PgClient pool; idempotency_key optional per call"
      }
    }
    const aggregate: Record<ScenarioName, NumericAggregate> = {
      "baseline-in-tx": aggregateRounds(rounds["baseline-in-tx"]),
      "baseline-after-commit": aggregateRounds(rounds["baseline-after-commit"]),
      outbox: aggregateRounds(rounds.outbox)
    }
    const raw = { metadata, warmup, rounds, aggregate }

    await mkdir(evidenceDir, { recursive: true })
    await writeFile(path.join(evidenceDir, "raw.json"), `${JSON.stringify(raw, null, 2)}\n`, "utf8")
    await writeFile(path.join(evidenceDir, "summary.md"), buildSummary({ metadata, rounds, aggregate }), "utf8")

    const environmentLines = [
      "# E6 event delivery experiment environment",
      `date: ${measuredOn}`,
      `measuredAt: ${measuredAt}`,
      `os: ${machine.os}`,
      `osVersion: ${machine.version}`,
      `arch: ${machine.arch}`,
      `cpu: ${machine.cpuModel}`,
      `logicalCores: ${machine.logicalCores}`,
      `ramGiB: ${machine.totalMemGiB}`,
      `bun: ${runtime.bun}`,
      `node: ${runtime.node}`,
      `bunProcessVersion: ${runtime.bunNodeCompat}`,
      `docker: ${runtime.docker}`,
      `postgresImage: ${POSTGRES_IMAGE}`,
      `sampleSize: ${SAMPLE_SIZE}`,
      `warmupSampleSize: ${WARMUP_SAMPLE_SIZE}`,
      `rounds: ${ROUNDS}`
    ]
    await writeFile(path.join(evidenceDir, "environment.txt"), `${environmentLines.join("\n")}\n`, "utf8")
  })

const main = Effect.gen(function*() {
  const container = yield* Effect.acquireRelease(
    Effect.promise(() => startPostgresContainer()),
    (running) => Effect.promise(() => running.stop())
  )
  const hostPort = container.getMappedPort(5432)
  const url = `postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD}@127.0.0.1:${hostPort}/${POSTGRES_DB}`
  yield* Effect.log(`postgres container ready on 127.0.0.1:${hostPort}`)
  const appLayer = Layer.mergeAll(
    PgClient.layer({
      url: Redacted.make(url),
      applicationName: "e6-event-delivery-business",
      maxConnections: BUSINESS_MAX_CONNECTIONS
    }),
    makeMockProviderLayer(Redacted.make(url), PROVIDER_LATENCY_MS),
    BunServices.layer
  )

  const startedAt = new Date()
  const result = yield* runBenchmark.pipe(Effect.provide(appLayer))
  const measuredAt = new Date().toISOString()

  const evidenceDir = path.resolve(import.meta.dir, "../../../docs/adr/evidence/e6-event-delivery")
  yield* writeEvidence(
    evidenceDir,
    startedAt.toISOString().slice(0, 10),
    measuredAt,
    result.warmup,
    result.rounds
  )

  const outboxAggregate = aggregateRounds(result.rounds.outbox)
  const afterCommitAggregate = aggregateRounds(result.rounds["baseline-after-commit"])
  const inTxAggregate = aggregateRounds(result.rounds["baseline-in-tx"])
  yield* Effect.log(
    `E6 complete: evidence written to ${evidenceDir}\n` +
      `direct-in-tx: lost=${formatSummary(inTxAggregate["consistency.lostEvents"])} dup=${formatSummary(inTxAggregate["consistency.duplicateSideEffects"])} orphan=${formatSummary(inTxAggregate["consistency.orphanSideEffects"])} inconsistent=${formatSummary(inTxAggregate["consistency.inconsistentIds"])}\n` +
      `direct-after-commit: lost=${formatSummary(afterCommitAggregate["consistency.lostEvents"])} dup=${formatSummary(afterCommitAggregate["consistency.duplicateSideEffects"])} inconsistent=${formatSummary(afterCommitAggregate["consistency.inconsistentIds"])}\n` +
      `outbox: lost=${formatSummary(outboxAggregate["consistency.lostEvents"])} dup=${formatSummary(outboxAggregate["consistency.duplicateSideEffects"])} inconsistent=${formatSummary(outboxAggregate["consistency.inconsistentIds"])} p50=${formatSummary(outboxAggregate["outbox.latency.overall.p50Ms"])}ms p95=${formatSummary(outboxAggregate["outbox.latency.overall.p95Ms"])}ms redriven=${formatSummary(outboxAggregate["outbox.redriven"])}`
  )
})

main.pipe(
  Effect.scoped,
  Effect.runPromise
).then(
  () => process.exit(0),
  (error) => {
    console.error("E6 benchmark failed:", error)
    process.exit(1)
  }
)
