#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..')
const DEFAULT_ROOT = 'apps/storefront'
const MAX_ROUTE_LINES = 20
const MAX_SERVER_ROUTE_LINES = 40
const SHELL_TAGS = new Set(['Outlet'])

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
const JSX_TAG_RE = /<\/?([A-Za-z][A-Za-z0-9.]*)[\s/>]/
const JSX_TAGS_RE = /<([A-Za-z][A-Za-z0-9.]*)/g

function importsOf(source) {
  const found = []
  for (const match of source.matchAll(IMPORT_RE)) found.push(match[1])
  return found
}

function jsxTags(source) {
  return [...source.matchAll(JSX_TAGS_RE)].map((match) => match[1])
}

const { root } = parseArgs(process.argv.slice(2))
const storefrontDir = path.resolve(REPO_ROOT, root)
const routesDir = path.join(storefrontDir, 'src/routes')

const violations = []
if (!fs.existsSync(routesDir)) {
  console.error(`check-route-thinness: FAIL\n  - missing routes directory: ${root}/src/routes`)
  process.exit(1)
}

const routeFiles = walk(routesDir).filter(
  (file) => /\.tsx?$/.test(file) && !/\.(test|spec)\.tsx?$/.test(file),
)

for (const file of routeFiles) {
  const rel = path.relative(storefrontDir, file).split(path.sep).join('/')
  const base = path.basename(file)
  if (base === '__root.tsx') continue

  const source = fs.readFileSync(file, 'utf8')
  const lineCount = source.split(/\r?\n/).length
  const isServerRoute = /^api\./.test(base)

  if (isServerRoute) {
    if (lineCount > MAX_SERVER_ROUTE_LINES) {
      violations.push(`${rel}: ${lineCount} lines, server routes cap at ${MAX_SERVER_ROUTE_LINES}`)
    }
    if (!/server:\s*\{/.test(source)) {
      violations.push(`${rel}: server route without a server handlers block`)
    }
    for (const specifier of importsOf(source)) {
      const allowed =
        specifier.startsWith('@tanstack/') ||
        /^@\/server\/[a-z0-9-]+$/.test(specifier) ||
        /^@\/features\/[a-z0-9-]+$/.test(specifier)
      if (!allowed) violations.push(`${rel}: server route imports "${specifier}"`)
    }
    continue
  }

  if (lineCount > MAX_ROUTE_LINES) {
    violations.push(`${rel}: ${lineCount} lines, routes cap at ${MAX_ROUTE_LINES}`)
  }

  for (const specifier of importsOf(source)) {
    const allowed =
      specifier.startsWith('react') ||
      specifier.startsWith('@tanstack/') ||
      /^@\/features\/[a-z0-9-]+$/.test(specifier)
    if (!allowed) violations.push(`${rel}: import "${specifier}" is not allowed in a route file`)
  }

  const tags = jsxTags(source)
  const businessTags = tags.filter((tag) => !SHELL_TAGS.has(tag))
  if (businessTags.length) {
    violations.push(
      `${rel}: renders <${businessTags[0]}>; only <Outlet /> shells may contain JSX in a route file`,
    )
  }

  if (/\buse(State|Effect|Reducer|Ref|Memo|Callback)\s*\(/.test(source)) {
    violations.push(`${rel}: uses React hooks; move the behaviour into a feature page`)
  }

  const hasComponentBinding = /\bcomponent:\s*[A-Z][A-Za-z0-9]*/.test(source)
  const isRedirectRoute = /\bbeforeLoad\b/.test(source) && /\bredirect\s*\(/.test(source)

  if (!hasComponentBinding && !isRedirectRoute) {
    violations.push(`${rel}: has no "component: <FeaturePage>" binding and is not a redirect route`)
  }

  if (hasComponentBinding) {
    const testFile = file.replace(/\.tsx$/, '.test.tsx')
    if (!fs.existsSync(testFile)) {
      violations.push(`${rel}: missing identity test ${path.relative(storefrontDir, testFile).split(path.sep).join('/')}`)
    }
  }
}

if (violations.length) {
  console.error('check-route-thinness: FAIL')
  for (const violation of violations) console.error(`  - ${violation}`)
  process.exit(1)
}

console.log(`check-route-thinness: OK (${routeFiles.length} route files)`)
