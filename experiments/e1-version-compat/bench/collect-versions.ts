import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const experimentRoot = join(import.meta.dir, "..")
const repoRoot = join(experimentRoot, "..", "..")
const evidenceDir = join(repoRoot, "docs", "adr", "evidence", "e1-version-compat")
mkdirSync(evidenceDir, { recursive: true })

const queries: Array<{ label: string; args: string[] }> = [
  { label: "effect v4 latest", args: ["effect@4.2.2", "version"] },
  { label: "effect dist-tags", args: ["effect", "dist-tags", "--json"] },
  { label: "@effect/platform-bun v4", args: ["@effect/platform-bun@4.2.2", "version"] },
  { label: "@effect/platform-node v4", args: ["@effect/platform-node@4.2.2", "version"] },
  { label: "@effect/sql-pg v4", args: ["@effect/sql-pg@4.2.2", "version"] },
  { label: "@effect/sql-pglite v4", args: ["@effect/sql-pglite@4.2.2", "version"] },
  { label: "@effect/vitest v4 + peers", args: ["@effect/vitest@4.2.2", "peerDependencies", "--json"] },
  { label: "effect v3 (prev tag)", args: ["effect@3.22.6", "version"] },
  { label: "@effect/platform v3 + peers", args: ["@effect/platform@0.97.4", "peerDependencies", "--json"] },
  { label: "@effect/sql v3 + peers", args: ["@effect/sql@0.52.2", "peerDependencies", "--json"] },
  { label: "@effect/sql-pg v3 + peers", args: ["@effect/sql-pg@0.53.1", "peerDependencies", "--json"] },
  { label: "@effect/platform-node v3 + peers", args: ["@effect/platform-node@0.108.5", "peerDependencies", "--json"] },
  { label: "@effect/experimental v3", args: ["@effect/experimental@0.61.3", "version"] },
  { label: "@effect/vitest v3 + peers", args: ["@effect/vitest@0.30.1", "peerDependencies", "--json"] },
  { label: "@effect/platform latest tag", args: ["@effect/platform", "dist-tags", "--json"] },
  { label: "@effect/sql latest tag", args: ["@effect/sql", "dist-tags", "--json"] },
  { label: "drizzle-orm", args: ["drizzle-orm@0.45.4", "version"] },
  { label: "pg", args: ["pg@8.23.1", "version"] },
  { label: "fastify", args: ["fastify@5.12.10", "version"] },
  { label: "@fastify/swagger", args: ["@fastify/swagger@9.10.0", "version"] },
  { label: "openapi-typescript", args: ["openapi-typescript@7.13.0", "version"] },
  { label: "@electric-sql/pglite", args: ["@electric-sql/pglite@0.6.4", "version"] },
  { label: "vitest v5", args: ["vitest@5.1.2", "version"] },
  { label: "vitest v4 (for @effect/vitest 0.30.1)", args: ["vitest@4.1.12", "version"] },
  { label: "bun", args: ["--version"] },
  { label: "node", args: ["node", "--version"] }
]

const lines: string[] = [
  "# E1 registry version checks (2026-12-24)",
  "# repository: fox-mall effect-phase0 worktree",
  "# command prefix: bun pm view <args> for registry queries; bun/node runtime checks executed directly",
  ""
]

for (const query of queries) {
  const direct = query.label === "bun" || query.label === "node"
  const cmd = query.label === "bun"
    ? [process.execPath, "--version"]
    : query.label === "node"
      ? ["node", "--version"]
      : [process.execPath, "pm", "view", ...query.args]
  const result = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "pipe" })
  const display = direct
    ? `${query.label} --version`
    : `bun pm view ${query.args.join(" ")}`
  lines.push(`## ${query.label}`)
  lines.push(`$ ${display}`)
  lines.push(`exit=${result.exitCode}`)
  lines.push(result.stdout.toString().trim())
  const err = result.stderr.toString().trim()
  if (err.length > 0) lines.push(`stderr: ${err}`)
  lines.push("")
}

const output = join(evidenceDir, "registry-versions.txt")
writeFileSync(output, `${lines.join("\n")}\n`)
console.log(`wrote ${output}`)
