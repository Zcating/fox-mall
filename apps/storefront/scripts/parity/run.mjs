#!/usr/bin/env node
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..')
const STOREFRONT_DIR = path.join(REPO_ROOT, 'apps/storefront')
const FROZEN_TAG = 'storefront-next-frozen'

function parseArgs(argv) {
  const options = {
    oldUrl: 'http://localhost:3000',
    newUrl: 'http://localhost:3001',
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

function normalize(html) {
  return html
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
    .filter(Boolean)
    .join('\n')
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
    env: { ...process.env, PORT: '3001' },
  })
  servers = [oldProcess, newProcess]
  const [oldReady, newReady] = await Promise.all([waitFor(options.oldUrl), waitFor(options.newUrl)])
  console.log(`old(${options.oldUrl}) ready=${oldReady} new(${options.newUrl}) ready=${newReady}`)
}

const summary = []
for (const route of routes) {
  const oldPath = route.oldUrl.replace('{locale}', options.locale)
  const newPath = route.newUrl
  const oldResult = await timedFetch(`${options.oldUrl}${oldPath}`)
  const newResult = await timedFetch(`${options.newUrl}${newPath}`)

  const oldText = normalize(oldResult.body)
  const newText = normalize(newResult.body)
  const diff = diffLines(oldText, newText)
  const fileName = route.id.replace(/[^a-z0-9.-]+/gi, '_') + '.diff'
  fs.writeFileSync(
    path.join(options.out, fileName),
    `route: ${route.id}\nold: ${oldPath} (status ${oldResult.status})\nnew: ${newPath} (status ${newResult.status})\n\n${diff.lines.join('\n')}\n`,
  )

  summary.push({
    id: route.id,
    oldPath,
    newPath,
    oldStatus: oldResult.status,
    newStatus: newResult.status,
    oldTtfbMs: oldResult.ttfbMs,
    newTtfbMs: newResult.ttfbMs,
    oldBytes: oldResult.bytes,
    newBytes: newResult.bytes,
    textLinesOld: oldText.split('\n').length,
    textLinesNew: newText.split('\n').length,
    removed: diff.removed,
    added: diff.added,
    diffFile: fileName,
    parity: diff.removed === 0 && diff.added === 0,
  })
}

const generated = new Date().toISOString()
fs.writeFileSync(path.join(options.out, 'summary.json'), JSON.stringify({ generated, routes: summary }, null, 2) + '\n')

const md = [
  `# Parity summary (${generated})`,
  '',
  '| route | old | new | old status | new status | TTFB old/new (ms) | bytes old/new | text diff -/+ | parity |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ...summary.map(
    (row) =>
      `| ${row.id} | ${row.oldPath} | ${row.newPath} | ${row.oldStatus} | ${row.newStatus} | ${row.oldTtfbMs}/${row.newTtfbMs} | ${row.oldBytes}/${row.newBytes} | ${row.removed}/${row.added} | ${row.parity ? 'yes' : 'no'} |`,
  ),
  '',
].join('\n')
fs.writeFileSync(path.join(options.out, 'summary.md'), md)

console.log(md)
for (const server of servers) server.kill()
