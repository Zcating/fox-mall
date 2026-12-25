import { mkdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

interface ScriptSpec {
  readonly name: string
  readonly file: string
}

interface ScriptOutcome {
  readonly name: string
  readonly file: string
  readonly exitCode: number
  readonly result: Record<string, unknown> | undefined
}

const scripts: ReadonlyArray<ScriptSpec> = [
  { name: "seed-accounts", file: "seed-accounts.ts" },
  { name: "inventory-concurrency", file: "inventory-concurrency.ts" },
  { name: "cross-tenant-isolation", file: "cross-tenant-isolation.ts" },
  { name: "payment-callback", file: "payment-callback.ts" },
  { name: "ledger-property", file: "ledger-property.ts" },
  { name: "refund-consistency", file: "refund-consistency.ts" },
  { name: "config-behavior", file: "config-behavior.ts" },
  { name: "closed-loop", file: "closed-loop.ts" },
  { name: "merchant-ui", file: "merchant-ui.ts" }
]

interface ScriptGroup {
  readonly name: string
  readonly scripts: ReadonlyArray<string>
}

const scriptGroups: ReadonlyArray<ScriptGroup> = [
  { name: "accounts-config", scripts: ["seed-accounts", "config-behavior"] },
  { name: "refund-closed-loop", scripts: ["refund-consistency", "closed-loop"] },
  {
    name: "inventory-isolation-payment",
    scripts: ["inventory-concurrency", "cross-tenant-isolation", "payment-callback"]
  },
  { name: "ledger", scripts: ["ledger-property"] },
  { name: "merchant-ui", scripts: ["merchant-ui"] }
]

const assertGroupsPartitionScripts = (): void => {
  const known = new Set(scripts.map((spec) => spec.name))
  const assigned = new Map<string, string>()
  for (const group of scriptGroups) {
    if (group.scripts.length === 0) {
      throw new Error(`acceptance group "${group.name}" has no scripts`)
    }
    for (const name of group.scripts) {
      if (!known.has(name)) {
        throw new Error(`acceptance group "${group.name}" references unknown script "${name}"`)
      }
      const existing = assigned.get(name)
      if (existing !== undefined) {
        throw new Error(`acceptance script "${name}" is assigned to both "${existing}" and "${group.name}"`)
      }
      assigned.set(name, group.name)
    }
  }
  const missing = [...known].filter((name) => !assigned.has(name))
  if (missing.length > 0) {
    throw new Error(`acceptance scripts missing from CI groups: ${missing.join(", ")}`)
  }
}

const repoRoot = resolve(import.meta.dir, "../..")
const evidenceDir = resolve(repoRoot, "docs/adr/evidence/phase1")

const normalizeArg = (arg: string): string => {
  const trimmed = arg.trim()
  const withoutExtension = trimmed.endsWith(".ts") ? trimmed.slice(0, -3) : trimmed
  const slash = Math.max(withoutExtension.lastIndexOf("/"), withoutExtension.lastIndexOf("\\"))
  return slash >= 0 ? withoutExtension.slice(slash + 1) : withoutExtension
}

const selectScripts = (args: ReadonlyArray<string>): ReadonlyArray<ScriptSpec> => {
  assertGroupsPartitionScripts()
  if (args.length === 0) return scripts
  if (args[0] === "--group") {
    const groupName = args[1]
    if (groupName === undefined || args.length > 2) {
      throw new Error("usage: bun run acceptance --group <name>")
    }
    const group = scriptGroups.find((candidate) => candidate.name === groupName)
    if (group === undefined) {
      throw new Error(
        `unknown acceptance group "${groupName}"; known groups: ${scriptGroups.map((candidate) => candidate.name).join(", ")}`
      )
    }
    const selected = new Set(group.scripts)
    return scripts.filter((spec) => selected.has(spec.name))
  }
  if (args[0]?.startsWith("--") === true) {
    throw new Error(`unknown acceptance option "${args[0]}"; usage: bun run acceptance [--group <name> | <script>...]`)
  }
  const requested = new Set(args.map(normalizeArg))
  const known = new Set(scripts.map((spec) => spec.name))
  for (const name of requested) {
    if (!known.has(name)) {
      throw new Error(`unknown acceptance script "${name}"; known scripts: ${[...known].join(", ")}`)
    }
  }
  return scripts.filter((spec) => requested.has(spec.name))
}

const parseResult = (stdout: string, name: string): Record<string, unknown> | undefined => {
  const prefix = `ACCEPTANCE_RESULT ${name} `
  const lines = stdout.split(/\r?\n/)
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index]?.trim() ?? ""
    if (!line.startsWith(prefix)) continue
    const payload = line.slice(prefix.length)
    try {
      const parsed: unknown = JSON.parse(payload)
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        const record: Record<string, unknown> = {}
        for (const [key, value] of Object.entries(parsed)) record[key] = value
        return record
      }
      return undefined
    } catch {
      return undefined
    }
  }
  return undefined
}

const archiveOutput = (name: string, file: string, exitCode: number, stdout: string, stderr: string): void => {
  const command = `bun run scripts/acceptance/${file}`
  const content = [
    `command: ${command}`,
    `exitCode: ${exitCode}`,
    "--- stdout ---",
    stdout,
    "--- stderr ---",
    stderr
  ].join("\n")
  writeFileSync(resolve(evidenceDir, `${name}.txt`), content, "utf8")
}

const formatValue = (value: unknown): string => {
  if (value === null) return "null"
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (Array.isArray(value)) return `[${value.length}]`
  if (typeof value === "object") return "{...}"
  return String(value)
}

const keyMetrics = (result: Record<string, unknown> | undefined): string => {
  if (result === undefined) return "missing result"
  const parts: Array<string> = []
  for (const [key, value] of Object.entries(result)) {
    if (value === null || ["string", "number", "boolean"].includes(typeof value) || Array.isArray(value)) {
      parts.push(`${key}=${formatValue(value)}`)
    }
  }
  if (parts.length === 0) return "see result"
  return parts.join(", ")
}

const escapeCell = (value: string): string => value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ")

const buildMarkdown = (outcomes: ReadonlyArray<ScriptOutcome>, allPassed: boolean): string => {
  const lines: Array<string> = []
  lines.push("# Acceptance Summary")
  lines.push("")
  lines.push(`Generated: ${new Date().toISOString()}`)
  lines.push("")
  lines.push(`All passed: ${allPassed ? "yes" : "no"}`)
  lines.push("")
  lines.push("| Script | Exit | Result | Key metrics |")
  lines.push("| --- | ---: | --- | --- |")
  for (const outcome of outcomes) {
    const status = outcome.exitCode !== 0 ? "FAIL" : outcome.result === undefined ? "NO RESULT" : "PASS"
    lines.push(
      `| ${escapeCell(outcome.file)} | ${outcome.exitCode} | ${status} | ${escapeCell(keyMetrics(outcome.result))} |`
    )
  }
  lines.push("")
  for (const outcome of outcomes) {
    lines.push(`## ${outcome.name}`)
    lines.push("")
    if (outcome.result === undefined) {
      lines.push("No ACCEPTANCE_RESULT line was parsed from stdout.")
      lines.push("")
      continue
    }
    lines.push("```json")
    lines.push(JSON.stringify(outcome.result, null, 2))
    lines.push("```")
    lines.push("")
  }
  return `${lines.join("\n")}\n`
}

const runScript = async (spec: ScriptSpec): Promise<ScriptOutcome> => {
  console.log(`=== running ${spec.name} (scripts/acceptance/${spec.file}) ===`)
  const proc = Bun.spawn([process.execPath, "run", `scripts/acceptance/${spec.file}`], {
    cwd: repoRoot,
    env: { ...process.env },
    stdout: "pipe",
    stderr: "pipe"
  })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited
  ])
  if (stdout.length > 0) process.stdout.write(stdout.endsWith("\n") ? stdout : `${stdout}\n`)
  if (stderr.length > 0) process.stderr.write(stderr.endsWith("\n") ? stderr : `${stderr}\n`)
  console.log(`=== finished ${spec.name} exitCode=${exitCode} ===`)
  const result = parseResult(stdout, spec.name)
  archiveOutput(spec.name, spec.file, exitCode, stdout, stderr)
  return { name: spec.name, file: spec.file, exitCode, result }
}

const main = async (): Promise<void> => {
  mkdirSync(evidenceDir, { recursive: true })
  const selected = selectScripts(process.argv.slice(2))
  const outcomes: Array<ScriptOutcome> = []
  for (const spec of selected) {
    outcomes.push(await runScript(spec))
  }
  const allPassed = outcomes.length > 0 && outcomes.every((outcome) => outcome.exitCode === 0 && outcome.result !== undefined)
  const summary = {
    generatedAt: new Date().toISOString(),
    scripts: outcomes.map((outcome) => ({
      name: outcome.name,
      file: outcome.file,
      exitCode: outcome.exitCode,
      result: outcome.result ?? null
    })),
    allPassed
  }
  writeFileSync(resolve(evidenceDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`, "utf8")
  writeFileSync(resolve(evidenceDir, "summary.md"), buildMarkdown(outcomes, allPassed), "utf8")
  console.log("=== acceptance summary ===")
  for (const outcome of outcomes) {
    const status = outcome.exitCode !== 0 ? "FAIL" : outcome.result === undefined ? "NO RESULT" : "PASS"
    console.log(`- ${outcome.file}: exit=${outcome.exitCode} status=${status} ${keyMetrics(outcome.result)}`)
  }
  console.log(`allPassed=${String(allPassed)}`)
  console.log(`summary written to ${resolve(evidenceDir, "summary.json")}`)
  console.log(`summary written to ${resolve(evidenceDir, "summary.md")}`)
  process.exitCode = allPassed ? 0 : 1
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exitCode = 1
})
