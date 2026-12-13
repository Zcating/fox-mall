#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..')
const DEFAULT_ROOT = 'apps/storefront'

function parseArgs(argv) {
  const options = { root: DEFAULT_ROOT }
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--root') options.root = argv[i + 1]
  }
  return options
}

function walk(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (['node_modules', '.next', '.output', 'dist', 'coverage', '.turbo'].includes(entry.name)) continue
      walk(full, acc)
    } else acc.push(full)
  }
  return acc
}

const IMPORT_RE = /(?:^|\n)\s*import\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g

const { root } = parseArgs(process.argv.slice(2))
const appDir = path.resolve(REPO_ROOT, root)
const violations = []

if (!fs.existsSync(appDir)) {
  console.error(`check-next-residue: FAIL\n  - ${root} does not exist`)
  process.exit(1)
}

const manifestPath = path.join(appDir, 'package.json')
if (!fs.existsSync(manifestPath)) {
  violations.push(`${root}/package.json is missing`)
} else {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    for (const name of Object.keys(manifest[field] ?? {})) {
      if (name === 'next' || name.startsWith('next-') || name.startsWith('@next/') || name === 'eslint-config-next') {
        violations.push(`${root}/package.json: ${field} still declares "${name}"`)
      }
    }
  }
  for (const field of ['dev', 'build', 'start', 'lint']) {
    const script = manifest.scripts?.[field]
    if (typeof script === 'string' && /\bnext\b/.test(script)) {
      violations.push(`${root}/package.json: script "${field}" still runs next ("${script}")`)
    }
  }
}

for (const name of ['next.config.js', 'next.config.mjs', 'next.config.ts', 'next.config.cjs', 'next-env.d.ts']) {
  if (fs.existsSync(path.join(appDir, name))) violations.push(`${root}/${name} exists`)
}

if (fs.existsSync(path.join(appDir, 'src/app'))) violations.push(`${root}/src/app still exists`)
if (fs.existsSync(path.join(appDir, 'src/proxy.ts'))) violations.push(`${root}/src/proxy.ts still exists`)

const files = walk(path.join(appDir, 'src'))
for (const file of files) {
  if (!/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(file)) continue
  const source = fs.readFileSync(file, 'utf8')
  for (const match of source.matchAll(IMPORT_RE)) {
    const specifier = match[1]
    if (specifier === 'next' || specifier.startsWith('next/')) {
      violations.push(`${path.relative(appDir, file).split(path.sep).join('/')}: imports "${specifier}"`)
    }
  }
  if (/\bfrom\s+['"]next['"]/.test(source) || /\brequire\(['"]next\//.test(source)) {
    violations.push(`${path.relative(appDir, file).split(path.sep).join('/')}: references the next runtime`)
  }
}

if (violations.length) {
  console.error(`check-next-residue: FAIL (${violations.length} findings)`)
  for (const violation of violations) console.error(`  - ${violation}`)
  process.exit(1)
}

console.log('check-next-residue: OK (no Next.js runtime left)')
