import { readFileSync, writeFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

const base = "docs/adr/evidence/ci-speed/baseline/gh"
const runIds = [51631014558, 51624630332, 51616269338, 51609211991, 51630342965, 51630286583, 51585002163, 51560107543]

interface StepRecord {
  readonly name: string
  readonly number: number
  readonly started_at: string
  readonly completed_at: string
  readonly conclusion: string
}

interface JobRecord {
  readonly id: number
  readonly name: string
  readonly started_at: string
  readonly completed_at: string
  readonly runner_name: string
  readonly steps: ReadonlyArray<StepRecord>
}

interface ParsedLine {
  readonly ts: number
  readonly iso: string
  readonly text: string
}

const parseLog = (raw: string): ReadonlyArray<ParsedLine> => {
  const out: Array<ParsedLine> = []
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^[^\t]*\t[^\t]*\t(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\s?(.*)$/)
    if (match === null) continue
    const iso = match[1] ?? ""
    const ts = Date.parse(iso)
    if (Number.isNaN(ts)) continue
    out.push({ ts, iso, text: match[2] ?? "" })
  }
  return out
}

const stripAnsi = (text: string): string => text.replace(/(?:\u001b\[|\^\[\[)[0-9;]*m/g, "")

const findLine = (lines: ReadonlyArray<ParsedLine>, predicate: (text: string) => boolean, fromIndex = 0): number => {
  for (let i = fromIndex; i < lines.length; i += 1) {
    const line = lines[i]
    if (line !== undefined && predicate(stripAnsi(line.text))) return i
  }
  return -1
}

const durationSec = (startMs: number, endMs: number): number => Math.round(((endMs - startMs) / 1000) * 100) / 100

const scriptNames = [
  "seed-accounts",
  "inventory-concurrency",
  "cross-tenant-isolation",
  "payment-callback",
  "ledger-property",
  "refund-consistency",
  "config-behavior",
  "closed-loop"
] as const

const parseRun = (id: number) => {
  const jobs = JSON.parse(readFileSync(join(base, `run-${id}-jobs.json`), "utf8")) as { jobs: ReadonlyArray<JobRecord> }
  const timing = JSON.parse(readFileSync(join(base, `run-${id}-timing.json`), "utf8")) as {
    run_duration_ms: number
    billable: Record<string, { total_ms: number }>
  }
  const log = parseLog(readFileSync(join(base, `run-${id}.txt`), "utf8"))
  const job = jobs.jobs[0]
  if (job === undefined) throw new Error(`run ${id}: missing job`)
  const step = (prefix: string) => job.steps.find((candidate) => candidate.name.startsWith(prefix))

  const stepDurations: Record<string, number> = {}
  for (const candidate of job.steps) {
    const ms = Date.parse(candidate.completed_at) - Date.parse(candidate.started_at)
    stepDurations[`step:${candidate.name}`] = Math.round((ms / 1000) * 100) / 100
  }

  const ciStart = findLine(log, (text) => text.startsWith("$ bun run typecheck && bun run lint"))
  const typecheckStart = findLine(log, (text) => text.startsWith("$ bun run --filter './packages/*' typecheck"), Math.max(ciStart, 0))
  const lintStart = findLine(log, (text) => text.startsWith("$ oxlint -c .oxlintrc.json"), Math.max(typecheckStart, 0))
  const buildStart = findLine(log, (text) => text.startsWith("$ bun run --filter './packages/web-*' build"), Math.max(lintStart, 0))
  const testStart = findLine(log, (text) => text.startsWith("$ bun run --filter './packages/*' test"), Math.max(buildStart, 0))
  const acceptanceStart = findLine(log, (text) => text.includes("=== running "), Math.max(testStart, 0))
  const acceptanceEnd = findLine(log, (text) => text.includes("=== finished closed-loop"), Math.max(acceptanceStart, 0))

  const at = (index: number): number => (index >= 0 ? (log[index]?.ts ?? 0) : 0)
  const scriptDurations: Record<string, number> = {}
  for (const name of scriptNames) {
    const start = findLine(log, (text) => text.includes(`=== running ${name} (`), Math.max(acceptanceStart, 0))
    const end = findLine(log, (text) => text.includes(`=== finished ${name} `), Math.max(start, 0))
    if (start >= 0 && end >= 0) scriptDurations[name] = durationSec(at(start), at(end))
  }
  const vitestLine = log.find((line) => /Duration\s+[\d.]+s/.test(stripAnsi(line.text)))
  const vitestMatch = vitestLine === undefined ? null : stripAnsi(vitestLine.text).match(/Duration\s+([\d.]+)s/)
  const vitestDurationSec = vitestMatch === null ? null : Number(vitestMatch[1])

  const subDurations: Record<string, number> = {
    typecheck: ciStart >= 0 && lintStart >= 0 ? durationSec(at(ciStart), at(lintStart)) : 0,
    lint: lintStart >= 0 && buildStart >= 0 ? durationSec(at(lintStart), at(buildStart)) : 0,
    buildWeb: buildStart >= 0 && testStart >= 0 ? durationSec(at(buildStart), at(testStart)) : 0,
    test: testStart >= 0 && acceptanceStart >= 0 ? durationSec(at(testStart), at(acceptanceStart)) : 0,
    vitestReported: vitestDurationSec ?? 0,
    acceptance: acceptanceStart >= 0 && acceptanceEnd >= 0 ? durationSec(at(acceptanceStart), at(acceptanceEnd)) : 0,
    ...Object.fromEntries(Object.entries(scriptDurations).map(([name, value]) => [`acceptance:${name}`, value]))
  }

  const jobStart = Date.parse(job.started_at)
  const jobEnd = Date.parse(job.completed_at)
  const ciStep = step("Run bun run ci")
  return {
    id,
    jobId: job.id,
    runner: job.runner_name,
    jobStartedAt: job.started_at,
    jobCompletedAt: job.completed_at,
    jobDurationSec: durationSec(jobStart, jobEnd),
    ciStepDurationSec: ciStep === undefined ? null : durationSec(Date.parse(ciStep.started_at), Date.parse(ciStep.completed_at)),
    steps: stepDurations,
    sub: subDurations,
    logLines: log.length,
    timingRunDurationMs: timing.run_duration_ms
  }
}

const runList = JSON.parse(readFileSync(join(base, "run-list.json"), "utf8")) as ReadonlyArray<{
  databaseId: number
  headBranch: string
  headSha: string
  displayTitle: string
  status: string
  conclusion: string
  createdAt: string
  updatedAt: string
  event: string
}>

const byId = new Map(runList.map((run) => [run.databaseId, run]))
const parsed = runIds.map((id) => {
  const meta = byId.get(id)
  if (meta === undefined) throw new Error(`run ${id} not in run-list`)
  const timings = parseRun(id)
  const createdAt = Date.parse(meta.createdAt)
  const updatedAt = Date.parse(meta.updatedAt)
  return {
    runId: id,
    branch: meta.headBranch,
    headSha: meta.headSha,
    event: meta.event,
    title: meta.displayTitle,
    createdAt: meta.createdAt,
    updatedAt: meta.updatedAt,
    wallSec: durationSec(createdAt, updatedAt),
    queueSec: durationSec(createdAt, Date.parse(timings.jobStartedAt)),
    ...timings
  }
})

const median = (values: ReadonlyArray<number>): number => {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!
}
const round2 = (value: number): number => Math.round(value * 100) / 100

const series: Record<string, ReadonlyArray<number>> = {
  wallSec: parsed.map((run) => run.wallSec),
  queueSec: parsed.map((run) => run.queueSec),
  jobSec: parsed.map((run) => run.jobDurationSec),
  ciStepSec: parsed.map((run) => run.ciStepDurationSec ?? 0),
  typecheck: parsed.map((run) => run.sub.typecheck),
  lint: parsed.map((run) => run.sub.lint),
  buildWeb: parsed.map((run) => run.sub.buildWeb),
  test: parsed.map((run) => run.sub.test),
  vitestReported: parsed.map((run) => run.sub.vitestReported),
  acceptance: parsed.map((run) => run.sub.acceptance),
  ...Object.fromEntries(scriptNames.map((name) => [name, parsed.map((run) => run.sub[`acceptance:${name}`] ?? 0)]))
}

const stats = Object.fromEntries(
  Object.entries(series).map(([key, values]) => {
    const positiveOnly = !["wallSec", "queueSec", "jobSec", "ciStepSec"].includes(key)
    const filtered = positiveOnly ? values.filter((value) => value > 0) : values
    const effective = filtered.length > 0 ? filtered : [0]
    return [
      key,
      {
        n: filtered.length,
        median: round2(median(effective)),
        max: round2(Math.max(...effective)),
        min: round2(Math.min(...effective))
      }
    ]
  })
)

writeFileSync(join(base, "runs.json"), `${JSON.stringify({ generatedAt: new Date().toISOString(), runs: parsed, stats }, null, 2)}\n`)

const tableHeader = "| run | branch | commit | event | wall(s) | queue(s) | job(s) | ci step(s) | typecheck | lint | build | test | vitest | acceptance |\n| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |"
const rows = parsed.map((run) =>
  `| ${run.runId} | ${run.branch} | ${run.headSha.slice(0, 7)} | ${run.event} | ${run.wallSec} | ${run.queueSec} | ${run.jobDurationSec} | ${run.ciStepDurationSec} | ${run.sub.typecheck} | ${run.sub.lint} | ${run.sub.buildWeb} | ${run.sub.test} | ${run.sub.vitestReported} | ${run.sub.acceptance} |`
)
const scriptHeader = `| run | ${scriptNames.join(" | ")} |\n| --- | ${scriptNames.map(() => "---:").join(" | ")} |`
const scriptRows = parsed.map((run) => `| ${run.runId} | ${scriptNames.map((name) => run.sub[`acceptance:${name}`] ?? "").join(" | ")} |`)
const statsRows = [
  ["wall", stats.wallSec],
  ["queue", stats.queueSec],
  ["job", stats.jobSec],
  ["ci step", stats.ciStepSec],
  ["typecheck", stats.typecheck],
  ["lint", stats.lint],
  ["build:web", stats.buildWeb],
  ["test", stats.test],
  ["effect-ts vitest reported", stats.vitestReported],
  ["acceptance", stats.acceptance],
  ...scriptNames.map((name) => [name, stats[name]!] as const)
]
const statsTable = `| 指标 | n | 中位(s) | 最大(s) | 最小(s) |\n| --- | ---: | ---: | ---: | ---: |\n${statsRows.map(([name, value]) => `| ${name} | ${(value as { n: number }).n} | ${(value as { median: number }).median} | ${(value as { max: number }).max} | ${(value as { min: number }).min} |`).join("\n")}`

const markdown = `# 基线：GitHub Actions 原始日志计时（成功 run，n=${parsed.length}）\n\n数据来源：\`gh run view <id> --log\` 的文件行首 UTC 时间戳 + \`gh api repos/Zcating/fox-mall/actions/runs/<id>/jobs|timing\`；原始日志与 API JSON 同目录存档（\`run-<id>.txt\`、\`run-<id>-jobs.json\`、\`run-<id>-timing.json\`）。\nwall = run createdAt→updatedAt；queue = createdAt→job started_at；job = job started_at→completed_at；各子阶段由日志时间戳相减。\n\n${tableHeader}\n${rows.join("\n")}\n\n## Acceptance 逐脚本耗时（s）\n\n${scriptHeader}\n${scriptRows.join("\n")}\n\n## 统计（8 次成功 run）\n\n${statsTable}\n\n说明：51630342965 与 51630286583 为同一 commit 的 push 与 pull_request 两次 run；同一行表内均保留。各脚本耗时为 \`=== running X\` 到 \`=== finished X\` 的墙钟，包含每个脚本独立的 Docker 起库、seed、API 启动。\n`

writeFileSync(join(base, "summary.md"), markdown)
console.log(JSON.stringify(stats, null, 2))
