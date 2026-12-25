import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const repo = "Zcating/fox-mall"
const root = "docs/adr/evidence/ci-speed/fault-injection"

interface FaultTarget {
  readonly name: string
  readonly runId: number
  readonly targetJob: string
  readonly targetStep: string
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
  readonly conclusion: string
  readonly started_at: string
  readonly completed_at: string
  readonly steps: ReadonlyArray<Step>
}

const targets: ReadonlyArray<FaultTarget> = [
  { name: "openapi-drift", runId: 51706971039, targetJob: "verify", targetStep: "Run bun run verify:openapi" },
  { name: "typecheck", runId: 51706980672, targetJob: "verify", targetStep: "Run bun run typecheck" },
  { name: "lint-any", runId: 51706991209, targetJob: "verify", targetStep: "Run bun run lint" },
  { name: "build-web-css", runId: 51707001500, targetJob: "verify", targetStep: "Run bun run build:web" },
  { name: "vitest-effect-ts", runId: 51707013678, targetJob: "test", targetStep: "Run bun run test" },
  { name: "bun-test-web", runId: 51707022941, targetJob: "test", targetStep: "Run bun run test" },
  {
    name: "acceptance-seed",
    runId: 51707032724,
    targetJob: "acceptance (accounts-config)",
    targetStep: "Run bun run acceptance --group accounts-config"
  },
  {
    name: "acceptance-inventory",
    runId: 51707043134,
    targetJob: "acceptance (inventory-isolation-payment)",
    targetStep: "Run bun run acceptance --group inventory-isolation-payment"
  }
]

const gh = (args: ReadonlyArray<string>): string => {
  const proc = Bun.spawnSync(["gh", ...args], { stdout: "pipe", stderr: "pipe" })
  if (proc.exitCode !== 0) {
    throw new Error(`gh ${args.join(" ")} failed: ${new TextDecoder().decode(proc.stderr)}`)
  }
  return new TextDecoder().decode(proc.stdout)
}

const sec = (start: string, end: string): number => Math.round(((Date.parse(end) - Date.parse(start)) / 1000) * 100) / 100

const stripAnsi = (text: string): string => text.replace(/(?:\u001b\[|\^\[\[)[0-9;]*m/g, "")

const signaturePattern =
  /(error TS\d+|error:|Error:|FAIL|failed|assertion|Assertion|Missing closing|Build failed|no-explicit-any|oxlint|Process completed with exit code|Test Files|Tests\s+\d|migrations applied|is not assignable|Failed to|not ok|Expected:|Received:)/

const collect = (target: FaultTarget): Record<string, unknown> => {
  const dir = join(root, target.name)
  mkdirSync(dir, { recursive: true })
  const meta = JSON.parse(gh(["api", `repos/${repo}/actions/runs/${target.runId}`])) as Record<string, unknown>
  const jobsRaw = gh(["api", `repos/${repo}/actions/runs/${target.runId}/jobs`])
  const timingRaw = gh(["api", `repos/${repo}/actions/runs/${target.runId}/timing`])
  const fullLog = gh(["run", "view", String(target.runId), "--log"])
  const failedLog = gh(["run", "view", String(target.runId), "--log-failed"])
  writeFileSync(join(dir, `run-${target.runId}.txt`), fullLog)
  writeFileSync(join(dir, `run-${target.runId}-failed.txt`), failedLog)
  writeFileSync(join(dir, `run-${target.runId}-jobs.json`), jobsRaw)
  writeFileSync(join(dir, `run-${target.runId}-timing.json`), timingRaw)
  writeFileSync(join(dir, `run-${target.runId}-run.json`), JSON.stringify(meta, null, 2))

  const jobs = (JSON.parse(jobsRaw) as { jobs: ReadonlyArray<Job> }).jobs
  const timing = JSON.parse(timingRaw) as { run_duration_ms: number }
  const failedJobs = jobs
    .filter((job) => job.conclusion === "failure")
    .map((job) => ({
      name: job.name,
      conclusion: job.conclusion,
      seconds: sec(job.started_at, job.completed_at),
      failedSteps: job.steps.filter((step) => step.conclusion === "failure").map((step) => step.name)
    }))
  const targetJob = jobs.find((job) => job.name === target.targetJob)
  const targetStep = targetJob?.steps.find((step) => step.name === target.targetStep)
  const targetHit =
    targetJob !== undefined && targetJob.conclusion === "failure" && targetStep?.conclusion === "failure"

  const signatureLines: Array<string> = []
  for (const rawLine of stripAnsi(failedLog).split(/\r?\n/)) {
    if (!signaturePattern.test(rawLine)) continue
    const text = rawLine
      .replace(/^\S+(?:\s+\([^)]*\))?\t\S+\t\d{4}-\d{2}-\d{2}T[0-9:.]+Z\s?/, "")
      .replace(/\s+/g, " ")
      .trim()
    if (text.length === 0) continue
    if (!signatureLines.includes(text)) signatureLines.push(text)
    if (signatureLines.length >= 30) break
  }
  writeFileSync(join(dir, `run-${target.runId}-signature.txt`), `${signatureLines.join("\n")}\n`)

  const record = {
    name: target.name,
    runId: target.runId,
    headSha: String(meta["head_sha"] ?? ""),
    headBranch: String(meta["head_branch"] ?? ""),
    event: String(meta["event"] ?? ""),
    conclusion: String(meta["conclusion"] ?? ""),
    wallSec: sec(String(meta["created_at"]), String(meta["updated_at"])),
    timingRunDurationSec: Math.round(timing.run_duration_ms / 10) / 100,
    targetJob: target.targetJob,
    targetStep: target.targetStep,
    targetHit,
    failedJobs,
    signatureLines
  }
  return record
}

const records = targets.map(collect)
writeFileSync(join(root, "faults.json"), `${JSON.stringify({ generatedAt: new Date().toISOString(), faults: records }, null, 2)}\n`)
writeFileSync(
  join(root, "summary.md"),
  [
    "# 故障注入实测（最终 workflow）",
    "",
    "每个注入在独立 `exp/fault-*` 临时分支上基于最终实现 commit 触发真实 GitHub Actions，原始日志/jobs/timing 与各注入同目录存档。",
    "",
    "| 注入 | run | commit | 结论 | 目标 job | 目标步骤命中 | 全部失败 job | wall(s) |",
    "| --- | ---: | --- | --- | --- | --- | --- | ---: |",
    ...records.map((record) => {
      const item = record as {
        name: string
        runId: number
        headSha: string
        conclusion: string
        targetJob: string
        targetHit: boolean
        failedJobs: ReadonlyArray<{ name: string }>
        wallSec: number
      }
      return `| ${item.name} | ${item.runId} | ${item.headSha.slice(0, 7)} | ${item.conclusion} | ${item.targetJob} | ${item.targetHit ? "yes" : "no"} | ${item.failedJobs.map((job) => job.name).join(", ")} | ${item.wallSec} |`
    }),
    ""
  ].join("\n")
)
console.log(
  JSON.stringify(
    records.map((record) => {
      const item = record as {
        name: string
        runId: number
        conclusion: string
        targetHit: boolean
        failedJobs: ReadonlyArray<{ name: string; failedSteps: ReadonlyArray<string> }>
        wallSec: number
      }
      return {
        name: item.name,
        runId: item.runId,
        conclusion: item.conclusion,
        targetHit: item.targetHit,
        failed: item.failedJobs.map((job) => `${job.name}[${job.failedSteps.join("|")}]`),
        wallSec: item.wallSec
      }
    }),
    null,
    2
  )
)
