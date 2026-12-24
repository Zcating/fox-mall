import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs"
import { join, relative } from "node:path"

const experimentRoot = join(import.meta.dir, "..")
const repoRoot = join(experimentRoot, "..", "..")
const evidenceDir = join(repoRoot, "docs", "adr", "evidence", "e1-version-compat")
mkdirSync(evidenceDir, { recursive: true })

const variantsDir = join(experimentRoot, "variants")

function listTsFiles(dir: string): string[] {
  const result: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      result.push(...listTsFiles(full))
    } else if (entry.endsWith(".ts")) {
      result.push(full)
    }
  }
  return result
}

function countFile(path: string) {
  const text = readFileSync(path, "utf8")
  const lines = text.split(/\r?\n/)
  let nonEmpty = 0
  let comment = 0
  let code = 0
  for (const raw of lines) {
    const line = raw.trim()
    if (line.length === 0) continue
    nonEmpty += 1
    if (line.startsWith("//") || line.startsWith("/*") || line.startsWith("*") || line.startsWith("*/")) {
      comment += 1
      continue
    }
    code += 1
  }
  return { lines: lines.length, nonEmpty, comment, code }
}

const variants = readdirSync(variantsDir)
  .filter((name) => statSync(join(variantsDir, name)).isDirectory())
  .sort()

const report: Record<string, unknown> = {
  date: "2026-12-24",
  method: "line-based: production source = variants/<variant>/src/**/*.ts; total lines, non-empty lines, comment lines (trimmed line starts with //, /*, *, */), code = non-empty minus comment; inline trailing comments and JSDoc middle lines starting without * are not specially handled",
  variants: {}
}

for (const variant of variants) {
  const srcDir = join(variantsDir, variant, "src")
  const files = listTsFiles(srcDir).sort()
  let total = 0
  let nonEmpty = 0
  let comment = 0
  let code = 0
  const perFile: Record<string, unknown> = {}
  for (const file of files) {
    const counts = countFile(file)
    perFile[relative(experimentRoot, file).replaceAll("\\", "/")] = counts
    total += counts.lines
    nonEmpty += counts.nonEmpty
    comment += counts.comment
    code += counts.code
  }
  ;(report.variants as Record<string, unknown>)[variant] = {
    files: files.length,
    totalLines: total,
    nonEmptyLines: nonEmpty,
    commentLines: comment,
    codeLines: code,
    perFile
  }
}

const output = join(evidenceDir, "line-counts.json")
writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`)
console.log(`wrote ${relative(repoRoot, output)}`)
for (const [name, value] of Object.entries(report.variants as Record<string, { codeLines: number; files: number; totalLines: number }>)) {
  console.log(`${name}\tfiles=${value.files}\ttotal=${value.totalLines}\tcode=${value.codeLines}`)
}
