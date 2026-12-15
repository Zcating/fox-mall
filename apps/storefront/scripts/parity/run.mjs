#!/usr/bin/env node
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..')
const STOREFRONT_DIR = path.join(REPO_ROOT, 'apps/storefront')
const FROZEN_TAG = 'storefront-next-frozen'
const NOT_FOUND_LINES = new Set([
  'Page not found',
  'The page you tried to access does not exist.',
  'Go to frontpage',
])

function parseArgs(argv) {
  const options = {
    oldUrl: 'http://localhost:3000',
    newUrl: 'http://localhost:8013',
    routes: path.join(STOREFRONT_DIR, 'scripts/parity/routes.json'),
    out: path.join(STOREFRONT_DIR, 'parity'),
    only: null,
    start: false,
    locale: 'us',
  }
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i]
    if (key === '--start') options.start = true
    else if (key === '--only') options.only = argv[++i].split(',').map((s) => s.trim())
    else if (key === '--old-url') options.oldUrl = argv[++i]
    else if (key === '--new-url') options.newUrl = argv[++i]
    else if (key === '--out') options.out = argv[++i]
    else if (key === '--routes') options.routes = argv[++i]
    else if (key === '--locale') options.locale = argv[++i]
  }
  return options
}

function ensureOldWorktree() {
  const target = path.join(os.tmpdir(), 'fox-mall-storefront-frozen')
  if (fs.existsSync(path.join(target, 'apps/storefront/package.json'))) return target
  execFileSync('git', ['worktree', 'add', target, FROZEN_TAG], { cwd: REPO_ROOT, stdio: 'inherit' })
  return target
}

function waitFor(url, { attempts = 120, delay = 1000 } = {}) {
  return new Promise((resolve) => {
    let tries = 0
    const tick = async () => {
      tries += 1
      try {
        const response = await fetch(url, { redirect: 'manual' })
        if (response.status < 500) return resolve(true)
      } catch {
      }
      if (tries >= attempts) return resolve(false)
      setTimeout(tick, delay)
    }
    tick()
  })
}

function decodeEntities(value) {
  return value
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

function stripSuspenseFallbacks(html) {
  return html
    .replace(/<template id="B:\d+"><\/template>[\s\S]*?<!--\/\$-->/g, ' ')
    .replace(/<template id="B:\d+"><\/template>/g, ' ')
}

function normalize(html, { dropNotFound = false } = {}) {
  const lines = stripSuspenseFallbacks(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => Boolean(line) && line !== 'Loading...')
  return (dropNotFound ? lines.filter((line) => !NOT_FOUND_LINES.has(line)) : lines).join('\n')
}

function extractMeta(html) {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  const metas = {}
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0]
    const name = /\bname=["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase()
    const content = /\bcontent=["']([^"']*)["']/i.exec(tag)?.[1]
    if (name && content !== undefined && !(name in metas)) {
      metas[name] = decodeEntities(content)
    }
  }
  return {
    title: decodeEntities(titleMatch ? titleMatch[1].trim() : ''),
    description: metas.description ?? '',
    robots: metas.robots ?? '',
    googlebot: metas.googlebot ?? '',
  }
}

function hasNextNotFoundError(html) {
  return /<meta[^>]*name=["']next-error["'][^>]*content=["']not-found["']/i.test(html)
}

function diffLines(left, right) {
  const leftSet = new Set(left.split('\n'))
  const rightSet = new Set(right.split('\n'))
  const removed = [...leftSet].filter((line) => !rightSet.has(line))
  const added = [...rightSet].filter((line) => !leftSet.has(line))
  const lines = []
  for (const line of removed) lines.push(`- ${line}`)
  for (const line of added) lines.push(`+ ${line}`)
  return { lines, removed: removed.length, added: added.length }
}

async function timedFetch(url) {
  const started = performance.now()
  const response = await fetch(url, { redirect: 'manual' })
  const headersAt = performance.now()
  const body = await response.text()
  const finished = performance.now()
  return {
    status: response.status,
    location: response.headers.get('location'),
    body,
    ttfbMs: Math.round(headersAt - started),
    totalMs: Math.round(finished - started),
    bytes: Buffer.byteLength(body),
  }
}

function resolveUrl(template, locale, routeId) {
  const resolved = template.replaceAll('{locale}', locale)
  if (/[{}]/.test(resolved)) {
    throw new Error(`Unresolved placeholder in ${routeId}: ${resolved}. Use a concrete sample URL in routes.json`)
  }
  return resolved
}

function escapeCell(value) {
  return String(value).replace(/\|/g, '\\|')
}

const options = parseArgs(process.argv.slice(2))
const table = JSON.parse(fs.readFileSync(options.routes, 'utf8'))
const routes = table.routes.filter((route) => route.compare && (!options.only || options.only.includes(route.id)))
fs.mkdirSync(options.out, { recursive: true })

let servers = []
if (options.start) {
  const worktree = ensureOldWorktree()
  const oldApp = path.join(worktree, 'apps/storefront')
  const oldProcess = spawn('bun', ['run', 'dev'], {
    cwd: oldApp,
    shell: true,
    stdio: 'ignore',
    env: { ...process.env, PORT: '3000' },
  })
  const newProcess = spawn('node', ['.output/server/index.mjs'], {
    cwd: STOREFRONT_DIR,
    shell: false,
    stdio: 'ignore',
    env: { ...process.env, PORT: '8013' },
  })
  servers = [oldProcess, newProcess]
  const [oldReady, newReady] = await Promise.all([waitFor(options.oldUrl), waitFor(options.newUrl)])
  console.log(`old(${options.oldUrl}) ready=${oldReady} new(${options.newUrl}) ready=${newReady}`)
}

const summary = []
for (const route of routes) {
  const oldPath = resolveUrl(route.oldUrl, options.locale, route.id)
  const newPath = resolveUrl(route.newUrl, options.locale, route.id)
  const oldResult = await timedFetch(`${options.oldUrl}${oldPath}`)
  const newResult = await timedFetch(`${options.newUrl}${newPath}`)

  const oldHead = extractMeta(oldResult.body)
  const newHead = extractMeta(newResult.body)
  const isRedirect = oldResult.status >= 300 && oldResult.status < 400
  const oldTarget = oldResult.location ?? ''
  const newTarget = newResult.location ?? ''

  let oldText = ''
  let newText = ''
  let diff
  if (isRedirect || (newResult.status >= 300 && newResult.status < 400)) {
    const sameTarget = oldTarget === newTarget
    diff = {
      lines: sameTarget ? [] : [`- location: ${oldTarget}`, `+ location: ${newTarget}`],
      removed: sameTarget ? 0 : 1,
      added: sameTarget ? 0 : 1,
    }
  } else {
    const dropNotFound = hasNextNotFoundError(oldResult.body)
    oldText = normalize(oldResult.body, { dropNotFound })
    newText = normalize(newResult.body, { dropNotFound })
    diff = diffLines(oldText, newText)
  }

  const headParity =
    oldHead.title === newHead.title &&
    oldHead.description === newHead.description &&
    oldHead.robots === newHead.robots &&
    oldHead.googlebot === newHead.googlebot
  const statusParity = oldResult.status === newResult.status
  const locationParity = !isRedirect || oldTarget === newTarget
  const parity = diff.removed === 0 && diff.added === 0 && statusParity && locationParity && headParity

  const fileName = route.id.replace(/[^a-z0-9.-]+/gi, '_') + '.diff'
  const diffBody = [
    `route: ${route.id}`,
    `old: ${oldPath} (status ${oldResult.status})`,
    `new: ${newPath} (status ${newResult.status})`,
    `old location: ${oldTarget}`,
    `new location: ${newTarget}`,
    `old title: ${oldHead.title}`,
    `new title: ${newHead.title}`,
    `old description: ${oldHead.description}`,
    `new description: ${newHead.description}`,
    `old robots: ${oldHead.robots}`,
    `new robots: ${newHead.robots}`,
    `old googlebot: ${oldHead.googlebot}`,
    `new googlebot: ${newHead.googlebot}`,
    '',
    ...diff.lines,
  ].join('\n')
  fs.writeFileSync(path.join(options.out, fileName), `${diffBody}\n`)

  summary.push({
    id: route.id,
    oldPath,
    newPath,
    oldStatus: oldResult.status,
    newStatus: newResult.status,
    oldLocation: oldTarget,
    newLocation: newTarget,
    oldTitle: oldHead.title,
    newTitle: newHead.title,
    oldDescription: oldHead.description,
    newDescription: newHead.description,
    oldRobots: oldHead.robots,
    newRobots: newHead.robots,
    oldGooglebot: oldHead.googlebot,
    newGooglebot: newHead.googlebot,
    headParity,
    oldTtfbMs: oldResult.ttfbMs,
    newTtfbMs: newResult.ttfbMs,
    oldBytes: oldResult.bytes,
    newBytes: newResult.bytes,
    textLinesOld: oldText ? oldText.split('\n').length : 0,
    textLinesNew: newText ? newText.split('\n').length : 0,
    removed: diff.removed,
    added: diff.added,
    diffFile: fileName,
    parity,
  })
}

const generated = new Date().toISOString()
fs.writeFileSync(path.join(options.out, 'summary.json'), JSON.stringify({ generated, routes: summary }, null, 2) + '\n')

const md = [
  `# Parity summary (${generated})`,
  '',
  '| route | old | new | old status | new status | old title | new title | head | TTFB old/new (ms) | bytes old/new | text diff -/+ | parity |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ...summary.map(
    (row) =>
      `| ${row.id} | ${row.oldPath} | ${row.newPath} | ${row.oldStatus} | ${row.newStatus} | ${escapeCell(row.oldTitle)} | ${escapeCell(row.newTitle)} | ${row.headParity ? 'yes' : 'no'} | ${row.oldTtfbMs}/${row.newTtfbMs} | ${row.oldBytes}/${row.newBytes} | ${row.removed}/${row.added} | ${row.parity ? 'yes' : 'no'} |`,
  ),
  '',
].join('\n')
fs.writeFileSync(path.join(options.out, 'summary.md'), md)

console.log(md)
for (const server of servers) server.kill()
