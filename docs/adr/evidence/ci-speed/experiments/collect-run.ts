import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const repo = "Zcating/fox-mall"
const root = "docs/adr/evidence/ci-speed"

const ghText = (args: ReadonlyArray<string>): string => {
  const proc = Bun.spawnSync(["gh", ...args], { stdout: "pipe", stderr: "pipe" })
  if (proc.exitCode !== 0) {
    throw new Error(`gh ${args.join(" ")} failed: ${new TextDecoder().decode(proc.stderr)}`)
  }
  return new TextDecoder().decode(proc.stdout)
}

interface Step {
  readonly name: string
  readonly number: number
  readonly started_at: string
  readonly completed_at: string
  readonly conclusion: string
}

interface Job {
  readonly id: number
  readonly name: string
  readonly started_at: string
  readonly completed_at: string
  readonly conclusion: string
  readonly steps: ReadonlyArray<Step>
}

interface RunMeta {
  readonly id: number
  readonly head_branch: string
  readonly head_sha: string
  readonly event: string
  readonly run_attempt: number
  readonly status: string
  readonly conclusion: string
  readonly created_at: string
  readonly updated_at: string
}

interface Timing {
  readonly run_duration_ms: number
}

interface ParsedLine {
  readonly ts: number
  readonly text: string
}

const parseLog = (raw: string): ReadonlyArray<ParsedLine> => {
  const out: Array<ParsedLine> = []
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\s?(.*)$/)
    if (match === null) continue
    const ts = Date.parse(match[1] ?? "")
    if (Number.isNaN(ts)) continue
    out.push({ ts, text: match[2] ?? "" })
  }
  return out
}

const stripAnsi = (text: string): string => text.replace(/(?:\u001b\[|\^\[\[)[0-9;]*m/g, "")

const firstTs = (lines: ReadonlyArray<ParsedLine>, predicate: (text: string) => boolean): number | null => {
  for (const line of lines) {
    if (predicate(stripAnsi(line.text))) return line.ts
  }
  return null
}

const lastTs = (lines: ReadonlyArray<ParsedLine>, predicate: (text: string) => boolean): number | null => {
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i]
    if (line !== undefined && predicate(stripAnsi(line.text))) return line.ts
  }
  return null
}

const sec = (ms: number): number => Math.round((ms / 1000) * 100) / 100

const parsePhases = (raw: string) => {
  const lines = parseLog(raw)
  const phases: Record<string, number> = {}
  const ciStart = firstTs(lines, (text) => text.startsWith("$ bun run typecheck && bun run lint"))
  const typecheckStart = firstTs(lines, (text) => text.startsWith("$ bun run --filter './packages/*' typecheck"))
  const lintStart = firstTs(lines, (text) => text.startsWith("$ oxlint -c .oxlintrc.json"))
  const buildStart = firstTs(lines, (text) => text.startsWith("$ bun run --filter './packages/web-*' build"))
  const testStart = firstTs(lines, (text) => text.startsWith("$ bun run --filter './packages/*' test"))
  const acceptanceStart = firstTs(lines, (text) => text.includes("=== running "))
  const acceptanceEnd = lastTs(lines, (text) => text.includes("=== finished ") && !text.startsWith("=== finished ") === false)
  const add = (name: string, from: number | null, to: number | null): void => {
    if (from !== null && to !== null && to >= from) phases[name] = sec(to - from)
  }
  add("ciTotal", ciStart, lastTs(lines, (text) => text.includes("=== acceptance summary ===")))
  add("typecheck", typecheckStart, lintStart)
  add("lint", lintStart, buildStart)
  add("buildWeb", buildStart, testStart)
  add("test", testStart, acceptanceStart)
  add("acceptance", acceptanceStart, lastTs(lines, (text) => text.includes("=== finished closed-loop") || text.includes("=== finished config-behavior") || text.includes("=== finished refund-consistency") || text.includes("=== finished ledger-property") || text.includes("=== finished payment-callback") || text.includes("=== finished cross-tenant-isolation") || text.includes("=== finished inventory-concurrency") || text.includes("=== finished seed-accounts")))
  const names = ["seed-accounts", "inventory-concurrency", "cross-tenant-isolation", "payment-callback", "ledger-property", "refund-consistency", "config-behavior", "closed-loop"]
  for (const name of names) {
    const start = firstTs(lines, (text) => text.includes(`=== running ${name} (`))
    const end = firstTs(lines, (text) => text.includes(`=== finished ${name} `))
    add(`script:${name}`, start, end)
  }
  const vitestLine = lines.find((line) => /Duration\s+[\d.]+s/.test(stripAnsi(line.text)))
  const vitestMatch = vitestLine === undefined ? null : stripAnsi(vitestLine.text).match(/Duration\s+([\d.]+)s/)
  if (vitestMatch !== null && vitestMatch[1] !== undefined) phases.vitestReported = Number(vitestMatch[1])
  const cacheLines = lines.filter((line) => /Cache (restored|saved)|cache-hit|Cache Size/.test(stripAnsi(line.text)))
  return { phases, cacheEvents: cacheLines.map((line) => stripAnsi(line.text)).slice(0, 10) }
}

const collect = (variant: string, runId: number): void => {
  const dir = join(root, "experiments", variant)
  mkdirSync(dir, { recursive: true })
  const meta = JSON.parse(ghText(["api", `repos/${repo}/actions/runs/${runId}`])) as RunMeta
  const jobsRaw = ghText(["api", `repos/${repo}/actions/runs/${runId}/jobs`])
  const timingRaw = ghText(["api", `repos/${repo}/actions/runs/${runId}/timing`])
  const logRaw = ghText(["run", "view", String(runId), "--log"])
  writeFileSync(join(dir, `run-${runId}.txt`), logRaw)
  writeFileSync(join(dir, `run-${runId}-jobs.json`), jobsRaw)
  writeFileSync(join(dir, `run-${runId}-timing.json`), timingRaw)
  writeFileSync(join(dir, `run-${runId}-run.json`), JSON.stringify(meta, null, 2))
  const jobs = (JSON.parse(jobsRaw) as { jobs: ReadonlyArray<Job> }).jobs
  const timing = JSON.parse(timingRaw) as Timing
  const { phases, cacheEvents } = parsePhases(logRaw)
  const jobSummaries = jobs.map((job) => {
    const steps = job.steps.map((step) => ({
      number: step.number,
      name: step.name,
      seconds: sec(Date.parse(step.completed_at) - Date.parse(step.started_at)),
      conclusion: step.conclusion
    }))
    return {
      name: job.name,
      conclusion: job.conclusion,
      startedAt: job.started_at,
      completedAt: job.completed_at,
      seconds: sec(Date.parse(job.completed_at) - Date.parse(job.started_at)),
      steps
    }
  })
  const record = {
    runId,
    branch: meta.head_branch,
    headSha: meta.head_sha,
    event: meta.event,
    status: meta.status,
    conclusion: meta.conclusion,
    attempt: meta.run_attempt,
    createdAt: meta.created_at,
    updatedAt: meta.updated_at,
    wallSec: sec(Date.parse(meta.updated_at) - Date.parse(meta.created_at)),
    timingRunDurationSec: sec(timing.run_duration_ms),
    firstJobStart: jobs.map((job) => job.started_at).sort()[0] ?? null,
    maxJobSeconds: Math.max(...jobSummaries.map((job) => job.seconds)),
    jobs: jobSummaries,
    phases,
    cacheEvents
  }
  const existingPath = join(dir, "runs.json")
  const existing: Array<typeof record> = (() => {
    try {
      const parsed = JSON.parse(readFileSync(existingPath, "utf8")) as { runs?: Array<typeof record> } | Array<typeof record>
      return Array.isArray(parsed) ? parsed : (parsed.runs ?? [])
    } catch {
      return []
    }
  })()
  const next = [...existing.filter((entry) => entry.runId !== runId), record].sort((a, b) => a.runId - b.runId)
  writeFileSync(existingPath, `${JSON.stringify({ variant, runs: next }, null, 2)}\n`)
  const ok = next.filter((run) => run.conclusion === "success")
  const stats = next.map((run) => `| ${run.runId} | ${run.headSha.slice(0, 7)} | ${run.attempt} | ${run.conclusion} | ${run.wallSec} | ${run.maxJobSeconds} | ${run.timingRunDurationSec} | ${run.phases.ciTotal ?? ""} |`)
  const md = `# 实验 ${variant} 实测记录\n\n数据来源：真实 GitHub Actions run 原始日志/API；原始日志、jobs、timing 同目录存档。\n\n| run | commit | attempt | 结论 | wall(s) | 最长 job(s) | timing(s) | ci 段(s) |\n| --- | --- | ---: | --- | ---: | ---: | ---: | ---: |\n${stats.join("\n")}\n\n成功 run 数：${ok.length}/${next.length}。\n`
  writeFileSync(join(dir, "summary.md"), md)
  console.log(JSON.stringify({ variant, runId, conclusion: meta.conclusion, wallSec: record.wallSec, maxJobSeconds: record.maxJobSeconds, phases, cacheEvents }, null, 2))
}

const [variant, ...ids] = process.argv.slice(2)
if (variant === undefined || ids.length === 0) throw new Error("usage: collect-run.ts <variant> <runId...>")
for (const id of ids) collect(variant, Number(id))
