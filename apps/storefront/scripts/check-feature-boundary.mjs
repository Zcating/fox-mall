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
    if (entry.isDirectory()) walk(full, acc)
    else acc.push(full)
  }
  return acc
}

const IMPORT_RE = /(?:^|\n)\s*import\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g
const SHARED_ALIASES = ['@/lib', '@/components', '@/types', '@/styles']
const FORBIDDEN_ALIASES = ['@/routes', '@/router', '@/start', '@/routeTree.gen']
const FORBIDDEN_PACKAGES = [/^@fox-mall\/client$/, /^@medusajs\//]

function importsOf(source) {
  const found = []
  for (const match of source.matchAll(IMPORT_RE)) found.push(match[1])
  return found
}

function featureOf(relPath, dir) {
  const segments = relPath.split('/')
  if (segments[0] !== 'src' || segments[1] !== dir) return null
  return segments[2] ?? null
}

const { root } = parseArgs(process.argv.slice(2))
const storefrontDir = path.resolve(REPO_ROOT, root)
const srcDir = path.join(storefrontDir, 'src')
const featuresDir = path.join(srcDir, 'features')

const violations = []
const files = walk(srcDir).filter((file) => /\.(ts|tsx)$/.test(file) && !/\.d\.ts$/.test(file))

const featureDirs = fs.existsSync(featuresDir)
  ? fs.readdirSync(featuresDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
  : []

for (const feature of featureDirs) {
  const barrel = path.join(featuresDir, feature, 'index.ts')
  if (!fs.existsSync(barrel)) violations.push(`src/features/${feature}: missing public barrel index.ts`)
}

const edges = new Map(featureDirs.map((name) => [name, new Set()]))

for (const file of files) {
  const rel = path.relative(storefrontDir, file).split(path.sep).join('/')
  const source = fs.readFileSync(file, 'utf8')
  const ownFeature = featureOf(rel, 'features')
  const inRoutes = rel.startsWith('src/routes/')

  for (const specifier of importsOf(source)) {
    if (FORBIDDEN_ALIASES.some((alias) => specifier === alias || specifier.startsWith(`${alias}/`))) {
      violations.push(`${rel}: imports "${specifier}" (routes/router are a one-way dependency)`)
      continue
    }

    if (ownFeature) {
      if (FORBIDDEN_PACKAGES.some((re) => re.test(specifier))) {
        violations.push(`${rel}: feature imports "${specifier}" directly; go through @/server/<domain>`)
        continue
      }

      if (specifier.startsWith('.')) {
        const target = path.resolve(path.dirname(file), specifier)
        if (!target.startsWith(path.join(featuresDir, ownFeature))) {
          violations.push(`${rel}: relative import "${specifier}" escapes its own feature`)
        }
        continue
      }

      if (specifier.startsWith('@/')) {
        const shared = SHARED_ALIASES.some((alias) => specifier === alias || specifier.startsWith(`${alias}/`))
        const serverCall = /^@\/server\/[a-z0-9-]+$/.test(specifier)
        if (shared || serverCall) continue

        const barrelMatch = /^@\/features\/([a-z0-9-]+)$/.exec(specifier)
        if (barrelMatch) {
          const target = barrelMatch[1]
          if (target !== ownFeature) edges.get(ownFeature)?.add(target)
          continue
        }

        if (/^@\/features\//.test(specifier)) {
          violations.push(`${rel}: deep feature import "${specifier}"; use @/features/<name> barrel`)
          continue
        }

        violations.push(`${rel}: import "${specifier}" is not part of the feature contract`)
        continue
      }

      continue
    }

    if (inRoutes && /^@\/features\/[a-z0-9-]+\//.test(specifier)) {
      violations.push(`${rel}: route deep-imports a feature ("${specifier}"); use the barrel`)
    }
  }
}

const visiting = new Set()
const visited = new Set()

function visit(node, trail) {
  if (visiting.has(node)) {
    violations.push(`feature dependency cycle: ${[...trail, node].join(' -> ')}`)
    return
  }
  if (visited.has(node)) return
  visiting.add(node)
  for (const next of edges.get(node) ?? []) visit(next, [...trail, node])
  visiting.delete(node)
  visited.add(node)
}

for (const feature of featureDirs) visit(feature, [])

if (violations.length) {
  console.error('check-feature-boundary: FAIL')
  for (const violation of violations) console.error(`  - ${violation}`)
  process.exit(1)
}

console.log(`check-feature-boundary: OK (${featureDirs.length} features, ${files.length} source files)`)
