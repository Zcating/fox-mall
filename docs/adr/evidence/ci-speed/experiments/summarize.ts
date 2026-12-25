import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const root = "docs/adr/evidence/ci-speed"
const experimentsDir = join(root, "experiments")

const round2 = (value: number): number => Math.round(value * 100) / 100

const median = (values: ReadonlyArray<number>): number => {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2 : (sorted[mid] ?? 0)
}

interface Stat {
  readonly n: number
  readonly median: number
  readonly max: number
  readonly min: number
}

const stat = (values: ReadonlyArray<number>): Stat | null => {
  if (values.length === 0) return null
  return {
    n: values.length,
    median: round2(median(values)),
    max: round2(Math.max(...values)),
    min: round2(Math.min(...values))
  }
}

interface Step {
  readonly number: number
  readonly name: string
  readonly seconds: number
  readonly conclusion: string
}

interface Job {
  readonly name: string
  readonly conclusion: string
  readonly startedAt: string
  readonly completedAt: string
  readonly seconds: number
  readonly steps: ReadonlyArray<Step>
}

interface ExpRun {
  readonly runId: number
  readonly branch: string
  readonly headSha: string
  readonly event: string
  readonly status: string
  readonly conclusion: string
  readonly attempt: number
  readonly createdAt: string
  readonly updatedAt: string
  readonly wallSec: number
  readonly timingRunDurationSec: number
  readonly firstJobStart: string | null
  readonly maxJobSeconds: number
  readonly jobs: ReadonlyArray<Job>
  readonly phases: Record<string, number>
}

interface BaselineRun {
  readonly runId: number
  readonly branch: string
  readonly headSha: string
  readonly event: string
  readonly wallSec: number
  readonly queueSec: number
  readonly jobDurationSec: number
  readonly ciStepDurationSec: number | null
  readonly sub: Record<string, number>
}

const baselineRaw = JSON.parse(readFileSync(join(root, "baseline/gh/runs.json"), "utf8")) as {
  runs: ReadonlyArray<BaselineRun>
}

const baselineAll = baselineRaw.runs
const baselineMain = baselineAll.filter((run) => run.branch === "main")

const baselineSeries = (runs: ReadonlyArray<BaselineRun>) => ({
  wall: runs.map((run) => run.wallSec),
  queue: runs.map((run) => run.queueSec),
  job: runs.map((run) => run.jobDurationSec),
  ciStep: runs.map((run) => run.ciStepDurationSec ?? 0),
  typecheck: runs.map((run) => run.sub.typecheck ?? 0),
  lint: runs.map((run) => run.sub.lint ?? 0),
  buildWeb: runs.map((run) => run.sub.buildWeb ?? 0),
  test: runs.map((run) => run.sub.test ?? 0),
  vitest: runs.map((run) => run.sub.vitestReported ?? 0),
  acceptance: runs.map((run) => run.sub.acceptance ?? 0)
})

const baselineStats = {
  all: Object.fromEntries(Object.entries(baselineSeries(baselineAll)).map(([key, values]) => [key, stat(values)])),
  main: Object.fromEntries(Object.entries(baselineSeries(baselineMain)).map(([key, values]) => [key, stat(values)]))
}

const baselineSubKeys = new Set<string>()
for (const run of baselineAll) {
  for (const key of Object.keys(run.sub)) baselineSubKeys.add(key)
}
const baselineSubStats = Object.fromEntries(
  [...baselineSubKeys]
    .filter((key) => key.startsWith("acceptance:"))
    .sort()
    .map((key) => [key, stat(baselineAll.map((run) => run.sub[key] ?? 0).filter((value) => value > 0))])
)

const variantNames = ["final", "parallel", "shared-pg", "cache", "split-gates", "floor"]

const queueOf = (run: ExpRun): number | null => {
  if (run.firstJobStart === null) return null
  return round2((Date.parse(run.firstJobStart) - Date.parse(run.createdAt)) / 1000)
}

const isValidRun = (run: ExpRun): boolean =>
  run.conclusion === "success" && run.attempt === 1 && run.jobs.every((job) => job.conclusion !== "failure")

const variantData = variantNames.flatMap((variant) => {
  const path = join(experimentsDir, variant, "runs.json")
  if (!existsSync(path)) return []
  const raw = JSON.parse(readFileSync(path, "utf8")) as { runs: ReadonlyArray<ExpRun> }
  const valid = raw.runs.filter(isValidRun)
  const jobStats: Record<string, Stat | null> = {}
  const stepStats: Record<string, Record<string, Stat | null>> = {}
  const jobNames = new Set<string>()
  for (const run of valid) {
    for (const job of run.jobs) {
      if (job.conclusion === "failure" || job.conclusion === "skipped") continue
      jobNames.add(job.name)
    }
  }
  for (const name of [...jobNames].sort()) {
    jobStats[name] = stat(
      valid.flatMap((run) =>
        run.jobs
          .filter((job) => job.name === name && job.conclusion !== "failure" && job.conclusion !== "skipped" && job.seconds >= 0)
          .map((job) => job.seconds)
      )
    )
    const stepNames = new Set<string>()
    for (const run of valid) {
      for (const job of run.jobs) {
        if (job.name !== name) continue
        for (const step of job.steps) {
          if (step.name.startsWith("Run ")) stepNames.add(step.name)
        }
      }
    }
    stepStats[name] = Object.fromEntries(
      [...stepNames].sort().map((stepName) => [
        stepName,
        stat(
          valid.flatMap((run) =>
            run.jobs
              .filter((job) => job.name === name && job.conclusion !== "failure")
              .flatMap((job) => job.steps.filter((step) => step.name === stepName && step.conclusion !== "skipped"))
              .map((step) => step.seconds)
          )
        )
      ])
    )
  }
  const maybeSingleJob = valid.filter((run) => run.jobs.filter((job) => job.conclusion !== "skipped").length <= 1)
  const phaseKeys = new Set<string>()
  for (const run of maybeSingleJob) {
    for (const key of Object.keys(run.phases)) phaseKeys.add(key)
  }
  const phaseStats: Record<string, Stat | null> = {}
  for (const key of [...phaseKeys].sort()) {
    phaseStats[key] = stat(
      maybeSingleJob
        .map((run) => run.phases[key] ?? 0)
        .filter((value) => value > 0)
    )
  }
  return [
    {
      variant,
      totalRuns: raw.runs.length,
      validRuns: valid.length,
      wall: stat(valid.map((run) => run.wallSec)),
      maxJob: stat(valid.map((run) => run.maxJobSeconds)),
      queue: stat(valid.flatMap((run) => {
        const queue = queueOf(run)
        return queue === null ? [] : [queue]
      })),
      timing: stat(valid.map((run) => run.timingRunDurationSec)),
      jobStats,
      stepStats,
      phaseStats,
      runs: raw.runs.map((run) => ({
        runId: run.runId,
        branch: run.branch,
        headSha: run.headSha,
        attempt: run.attempt,
        conclusion: run.conclusion,
        wallSec: run.wallSec,
        queueSec: queueOf(run),
        maxJobSeconds: run.maxJobSeconds,
        valid: isValidRun(run),
        jobs: run.jobs.map((job) => ({
          name: job.name,
          conclusion: job.conclusion,
          seconds: job.seconds,
          steps: job.steps
        }))
      }))
    }
  ]
})

const baselineWallMedian = baselineStats.all.wall?.median ?? 0
const baselineJobMedian = baselineStats.all.job?.median ?? 0

const aggregate = {
  generatedAt: new Date().toISOString(),
  baseline: { stats: baselineStats, acceptanceScripts: baselineSubStats },
  variants: variantData
}

writeFileSync(join(experimentsDir, "aggregate.json"), `${JSON.stringify(aggregate, null, 2)}\n`)

const fmt = (value: Stat | null | undefined): string =>
  value === null || value === undefined ? "-" : `${value.median} / ${value.max} / ${value.min}`

const lines: Array<string> = []
lines.push("# CI 提速实验汇总（自动生成）")
lines.push("")
lines.push(`生成时间：${aggregate.generatedAt}`)
lines.push("")
lines.push("数据来源：`baseline/gh/runs.json`、`experiments/<variant>/runs.json`（原始 `gh run view --log`、jobs/timing API JSON 与各 run 同目录）。")
lines.push("有效 run = 结论 success 且 attempt=1 且无失败 job（失败/重跑样本保留在明细表，不计入中位/最大）。")
lines.push("wall = run createdAt → updatedAt；queue = createdAt → 最早 job startedAt；job = job startedAt → completedAt。")
lines.push("")

lines.push("## 1. 基线（GitHub Actions 成功 run）")
lines.push("")
for (const scope of [
  { key: "all" as const, label: `全部成功 run（n=${baselineAll.length}）` },
  { key: "main" as const, label: `仅 main push（n=${baselineMain.length}）` }
]) {
  const stats = baselineStats[scope.key]
  lines.push(`### ${scope.label}`)
  lines.push("")
  lines.push("| 指标 | n | 中位(s) | 最大(s) | 最小(s) |")
  lines.push("| --- | ---: | ---: | ---: | ---: |")
  for (const key of ["wall", "queue", "job", "ciStep", "typecheck", "lint", "buildWeb", "test", "vitest", "acceptance"]) {
    const value = stats[key]
    if (value === null || value === undefined) continue
    lines.push(`| ${key} | ${value.n} | ${value.median} | ${value.max} | ${value.min} |`)
  }
  lines.push("")
}
lines.push("### 基线 acceptance 逐脚本（全部成功 run，正值）")
lines.push("")
lines.push("| 脚本 | n | 中位(s) | 最大(s) | 最小(s) |")
lines.push("| --- | ---: | ---: | ---: | ---: |")
for (const [key, value] of Object.entries(baselineSubStats)) {
  lines.push(`| ${key.replace("acceptance:", "")} | ${value?.n ?? 0} | ${value?.median ?? "-"} | ${value?.max ?? "-"} | ${value?.min ?? "-"} |`)
}
lines.push("")

lines.push("## 2. 方案对比（有效成功 run）")
lines.push("")
lines.push("| 方案 | 有效/全部 run | wall 中位/最大/最小(s) | 最长 job 中位/最大/最小(s) | queue 中位/最大/最小(s) | wall 相对基线 | job 相对基线 |")
lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: |")
for (const variant of variantData) {
  const wallRatio = variant.wall === null ? "-" : `${round2(baselineWallMedian / variant.wall.median)}x`
  const jobRatio = variant.maxJob === null ? "-" : `${round2(baselineJobMedian / variant.maxJob.median)}x`
  lines.push(
    `| ${variant.variant} | ${variant.validRuns}/${variant.totalRuns} | ${fmt(variant.wall)} | ${fmt(variant.maxJob)} | ${fmt(variant.queue)} | ${wallRatio} | ${jobRatio} |`
  )
}
lines.push("")
lines.push(`基线中位 wall=${baselineWallMedian}s，job=${baselineJobMedian}s。`)
lines.push("")

lines.push("## 3. 各方案 job 时长（有效 run）")
lines.push("")
lines.push("| 方案 | job | n | 中位/最大/最小(s) |")
lines.push("| --- | --- | ---: | ---: |")
for (const variant of variantData) {
  for (const [name, value] of Object.entries(variant.jobStats)) {
    lines.push(`| ${variant.variant} | ${name} | ${value?.n ?? 0} | ${fmt(value)} |`)
  }
}
lines.push("")

lines.push("## 4. 各方案 job 步骤时长（Run 步骤，有效 run）")
lines.push("")
lines.push("| 方案 | job | 步骤 | n | 中位/最大/最小(s) |")
lines.push("| --- | --- | --- | ---: | ---: |")
for (const variant of variantData) {
  for (const [jobName, steps] of Object.entries(variant.stepStats)) {
    for (const [stepName, value] of Object.entries(steps)) {
      if (value === null || value.n === 0) continue
      lines.push(`| ${variant.variant} | ${jobName} | ${stepName} | ${value.n} | ${fmt(value)} |`)
    }
  }
}
lines.push("")

lines.push("## 5. 单 job 方案阶段明细（有效 run 正值）")
lines.push("")
lines.push("| 方案 | 阶段 | n | 中位/最大/最小(s) |")
lines.push("| --- | --- | ---: | ---: |")
for (const variant of variantData) {
  for (const [phase, value] of Object.entries(variant.phaseStats)) {
    if (value === null || value.n === 0) continue
    lines.push(`| ${variant.variant} | ${phase} | ${value.n} | ${fmt(value)} |`)
  }
}
lines.push("")

lines.push("## 6. 全部 run 明细")
lines.push("")
lines.push("| 方案 | run | branch | commit | attempt | 结论 | 有效 | wall(s) | queue(s) | 最长 job(s) | job 明细 |")
lines.push("| --- | ---: | --- | --- | ---: | --- | --- | ---: | ---: | ---: | --- |")
for (const variant of variantData) {
  for (const run of variant.runs) {
    const jobs = run.jobs.map((job) => `${job.name}=${job.seconds}s(${job.conclusion})`).join("; ")
    lines.push(
      `| ${variant.variant} | ${run.runId} | ${run.branch} | ${run.headSha.slice(0, 7)} | ${run.attempt} | ${run.conclusion} | ${run.valid ? "yes" : "no"} | ${run.wallSec} | ${run.queueSec ?? "-"} | ${run.maxJobSeconds} | ${jobs} |`
    )
  }
}
lines.push("")

writeFileSync(join(experimentsDir, "summary.md"), `${lines.join("\n")}\n`)

console.log(
  JSON.stringify(
    {
      baseline: { wall: baselineStats.all.wall, job: baselineStats.all.job, mainWall: baselineStats.main.wall, mainJob: baselineStats.main.job },
      variants: variantData.map((variant) => ({
        variant: variant.variant,
        validRuns: variant.validRuns,
        totalRuns: variant.totalRuns,
        wall: variant.wall,
        maxJob: variant.maxJob,
        queue: variant.queue
      }))
    },
    null,
    2
  )
)
