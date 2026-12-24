import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const experimentRoot = join(import.meta.dir, "..")
const repoRoot = join(experimentRoot, "..", "..")
const evidenceDir = join(repoRoot, "docs", "adr", "evidence", "e1-version-compat")
const logsDir = join(evidenceDir, "logs")
mkdirSync(logsDir, { recursive: true })

interface CheckSpec {
  id: string
  variant: string
  tool: string
  args: string[]
  note: string
}

const checks: CheckSpec[] = [
  {
    id: "effect-v4-sql-vitest5",
    variant: "effect-v4-sql",
    tool: "vitest 5.1.2 + @effect/vitest 4.2.2",
    args: ["run", "test"],
    note: "package script: vitest run"
  },
  {
    id: "effect-v4-sql-bun-test",
    variant: "effect-v4-sql",
    tool: "bun test (Bun 1.4.5)",
    args: ["test", "test/compat.test.ts"],
    note: "same @effect/vitest test file executed by bun test"
  },
  {
    id: "effect-v4-drizzle-vitest5",
    variant: "effect-v4-drizzle",
    tool: "vitest 5.1.2 + @effect/vitest 4.2.2",
    args: ["run", "test"],
    note: "package script: vitest run"
  },
  {
    id: "effect-v4-drizzle-bun-test",
    variant: "effect-v4-drizzle",
    tool: "bun test (Bun 1.4.5)",
    args: ["test", "test/compat.test.ts"],
    note: "same @effect/vitest test file executed by bun test"
  },
  {
    id: "effect-v4-pglite-vitest5",
    variant: "effect-v4-pglite",
    tool: "vitest 5.1.2 + @effect/vitest 4.2.2",
    args: ["run", "test"],
    note: "package script: vitest run"
  },
  {
    id: "effect-v4-pglite-bun-test",
    variant: "effect-v4-pglite",
    tool: "bun test (Bun 1.4.5)",
    args: ["test", "test/compat.test.ts"],
    note: "same @effect/vitest test file executed by bun test"
  },
  {
    id: "fastify-pg-vitest5",
    variant: "fastify-pg",
    tool: "vitest 5.1.2",
    args: ["run", "test"],
    note: "package script: vitest run test/vitest.test.ts"
  },
  {
    id: "fastify-pg-bun-test",
    variant: "fastify-pg",
    tool: "bun test (Bun 1.4.5)",
    args: ["test", "test/bun.test.ts"],
    note: "package script: bun test test/bun.test.ts"
  },
  {
    id: "effect-v3-vitest4",
    variant: "effect-v3",
    tool: "vitest 4.1.12 + @effect/vitest 0.30.1",
    args: ["run", "test"],
    note: "package script: vitest run (pinned per @effect/vitest 0.30.1 peer range ^3.2 || ^4.0.0)"
  },
  {
    id: "effect-v3-vitest5-probe",
    variant: "effect-v3",
    tool: "vitest 5.1.2 (bunx temporary) + @effect/vitest 0.30.1",
    args: ["x", "vitest@5.1.2", "run"],
    note: "probe whether v3 @effect/vitest runs on repo-standard vitest 5.1.2 (outside declared peer range)"
  },
  {
    id: "effect-v3-bun-test",
    variant: "effect-v3",
    tool: "bun test (Bun 1.4.5)",
    args: ["test", "test/compat.test.ts"],
    note: "same @effect/vitest test file executed by bun test"
  }
]

const results: Record<string, unknown> = {
  date: "2026-12-24",
  measuredAt: new Date().toISOString(),
  bun: Bun.version,
  checks: {}
}

for (const check of checks) {
  const cwd = join(experimentRoot, "variants", check.variant)
  const started = performance.now()
  const proc = Bun.spawn([process.execPath, ...check.args], { cwd, stdout: "pipe", stderr: "pipe", env: process.env })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited
  ])
  const durationMs = Number((performance.now() - started).toFixed(1))
  const log = `$ bun ${check.args.join(" ")}\n# cwd: variants/${check.variant}\n# exit: ${exitCode}\n# durationMs: ${durationMs}\n--- stdout ---\n${stdout}\n--- stderr ---\n${stderr}\n`
  const logName = `test-${check.id}.log`
  writeFileSync(join(logsDir, logName), log)
  const combined = `${stdout}\n${stderr}`.replace(/\u001b\[[0-9;]*m/g, "")
  const summaryLines = combined
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, 14)
  ;(results.checks as Record<string, unknown>)[check.id] = {
    variant: check.variant,
    tool: check.tool,
    command: `bun ${check.args.join(" ")}`,
    note: check.note,
    exitCode,
    passed: exitCode === 0,
    durationMs,
    logFile: `docs/adr/evidence/e1-version-compat/logs/${logName}`,
    summaryLines
  }
  console.log(`${check.id}: exit=${exitCode} in ${durationMs}ms`)
}

writeFileSync(join(evidenceDir, "test-compat.json"), `${JSON.stringify(results, null, 2)}\n`)
console.log(`wrote ${join(evidenceDir, "test-compat.json")}`)
