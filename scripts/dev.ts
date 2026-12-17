import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const API_DIR = path.join(REPO_ROOT, 'apps', 'api')
const ADMIN_DIR = path.join(REPO_ROOT, 'apps', 'admin')
const VENDOR_DIR = path.join(REPO_ROOT, 'apps', 'vendor')
const STOREFRONT_DIR = path.join(REPO_ROOT, 'apps', 'storefront')

const API_ENV = path.join(API_DIR, '.env')
const API_ENV_TEMPLATE = path.join(API_DIR, '.env.template')
const STOREFRONT_ENV = path.join(STOREFRONT_DIR, '.env')
const STOREFRONT_ENV_TEMPLATE = path.join(STOREFRONT_DIR, '.env.template')

const PRIMARY_SELLER_EMAIL = 'seller@fox-mall.dev'
const PUBLISHABLE_KEY_ENV = 'NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY'

const CONTAINERS = [
  { name: 'fox-mall-postgres', label: 'Postgres', port: 8000 },
  { name: 'fox-mall-redis', label: 'Redis', port: 8001 },
  { name: 'fox-mall-meilisearch', label: 'Meilisearch', port: 8002 },
]

type AppSpec = {
  name: string
  dir: string
  port: number
  env: (databaseUrl: string) => Record<string, string>
}

const APPS: AppSpec[] = [
  {
    name: 'api',
    dir: API_DIR,
    port: 8010,
    env: (databaseUrl) => ({ PORT: '8010', DATABASE_URL: databaseUrl }),
  },
  {
    name: 'admin',
    dir: ADMIN_DIR,
    port: 8011,
    env: () => ({
      VITE_MERCUR_BACKEND_URL: 'http://localhost:8010',
      VITE_MERCUR_VENDOR_URL: 'http://localhost:8012',
    }),
  },
  {
    name: 'vendor',
    dir: VENDOR_DIR,
    port: 8012,
    env: () => ({ VITE_MERCUR_BACKEND_URL: 'http://localhost:8010' }),
  },
  {
    name: 'storefront',
    dir: STOREFRONT_DIR,
    port: 8013,
    env: () => ({ PORT: '8013' }),
  },
]

type RunningApp = {
  app: AppSpec
  child: ChildProcess
  exited: boolean
}

type SqlRow = Record<string, unknown>

type SqlClient = {
  (strings: TemplateStringsArray, ...values: unknown[]): Promise<SqlRow[]>
  close(): Promise<void>
}

type SqlConstructor = new (url: string, options?: { max?: number }) => SqlClient

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function log(message: string): void {
  console.log(`==> ${message}`)
}

function fail(message: string): never {
  throw new Error(message)
}

function readEnvValue(content: string, key: string): string | undefined {
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line)
    if (!match || match[1] !== key) continue
    let value = match[2].trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    return value
  }
  return undefined
}

function setEnvValue(content: string, key: string, value: string): string {
  const eol = content.includes('\r\n') ? '\r\n' : '\n'
  const lines = content.split(/\r?\n/)
  const pattern = new RegExp(`^(\\s*(?:export\\s+)?)${key}\\s*=`)
  let replaced = false
  for (let index = 0; index < lines.length; index++) {
    const match = pattern.exec(lines[index])
    if (!match || replaced) continue
    lines[index] = `${match[1]}${key}=${value}`
    replaced = true
  }
  if (!replaced) {
    if (lines.length > 0 && lines[lines.length - 1] === '') {
      lines.splice(lines.length - 1, 0, `${key}=${value}`)
    } else {
      lines.push(`${key}=${value}`)
    }
  }
  return lines.join(eol)
}

function maskDatabaseUrl(databaseUrl: string): string {
  return databaseUrl.replace(/(:\/\/[^:/@]+):[^@/]*@/, '$1:***@')
}

function probePort(port: number, host: string): Promise<'free' | 'in-use' | 'unavailable'> {
  return new Promise((resolve) => {
    const server = createServer()
    server.unref()
    server.once('error', (error: NodeJS.ErrnoException) => {
      const code = error.code
      resolve(code === 'EADDRINUSE' || code === 'EACCES' ? 'in-use' : 'unavailable')
    })
    server.listen({ port, host, exclusive: true }, () => {
      server.close(() => resolve('free'))
    })
  })
}

async function isPortInUse(port: number): Promise<boolean> {
  const [ipv4, ipv6] = await Promise.all([
    probePort(port, '127.0.0.1'),
    probePort(port, '::1'),
  ])
  return ipv4 === 'in-use' || ipv6 === 'in-use'
}

async function assertAppPortsFree(): Promise<void> {
  const busy: number[] = []
  for (const app of APPS) {
    if (await isPortInUse(app.port)) busy.push(app.port)
  }
  if (busy.length > 0) {
    fail(
      `Port(s) already in use: ${busy.join(', ')}. Stop the process using them and run "bun run dev" again. ` +
        'No processes were killed.'
    )
  }
}

async function waitForAppPortsReleased(timeoutMs = 8000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const busy: number[] = []
    for (const app of APPS) {
      if (await isPortInUse(app.port)) busy.push(app.port)
    }
    if (busy.length === 0) {
      log('App ports released (8010, 8011, 8012, 8013)')
      return
    }
    await sleep(250)
  }
  console.warn('==> Warning: app ports still busy after shutdown')
}

function ensureApiEnv(): string {
  if (!existsSync(API_ENV)) {
    if (!existsSync(API_ENV_TEMPLATE)) {
      fail('Missing apps/api/.env and apps/api/.env.template')
    }
    copyFileSync(API_ENV_TEMPLATE, API_ENV)
    log('Created apps/api/.env from apps/api/.env.template')
  } else {
    log('Using existing apps/api/.env')
  }
  return readFileSync(API_ENV, 'utf8')
}

function resolveDatabaseUrl(apiEnvContent: string): string {
  const override = process.env.DATABASE_URL?.trim()
  const fromFile = readEnvValue(apiEnvContent, 'DATABASE_URL')?.trim()
  const databaseUrl = override || fromFile
  if (!databaseUrl) {
    fail('DATABASE_URL is not set in the environment or apps/api/.env')
  }
  return databaseUrl
}

function runDocker(args: string[], capture = false): { status: number | null; stdout: string } {
  const result = spawnSync('docker', args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  })
  if (result.error) {
    fail(`Failed to run docker: ${result.error.message}`)
  }
  return { status: result.status, stdout: result.stdout ?? '' }
}

function containerHealth(name: string): string {
  const result = runDocker(
    [
      'inspect',
      '--format',
      '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}',
      name,
    ],
    true
  )
  if (result.status !== 0) return 'missing'
  const [status, health] = result.stdout.trim().split(/\s+/)
  if (status === 'running') {
    if (!health) return 'healthy'
    return health
  }
  if (status === 'exited' || status === 'dead') return 'stopped'
  return 'starting'
}

function printContainerLogs(name: string): void {
  console.error(`--- last logs: ${name} ---`)
  runDocker(['logs', '--tail', '30', name])
}

async function startInfrastructure(): Promise<void> {
  log('Starting infrastructure: docker compose -p fox-mall up -d postgres redis meilisearch')
  const up = runDocker(['compose', '-p', 'fox-mall', 'up', '-d', 'postgres', 'redis', 'meilisearch'])
  if (up.status !== 0) {
    fail(
      'docker compose -p fox-mall up -d postgres redis meilisearch failed. Check that Docker is running and ports 8000-8002 are free.'
    )
  }

  log('Waiting for containers to be healthy: Postgres 8000, Redis 8001, Meilisearch 8002')
  const deadline = Date.now() + 120_000
  let previousSummary = ''
  while (true) {
    const states = CONTAINERS.map((container) => ({
      ...container,
      health: containerHealth(container.name),
    }))
    const blocked = states.find(
      (state) => state.health === 'unhealthy' || state.health === 'stopped'
    )
    if (blocked) {
      printContainerLogs(blocked.name)
      fail(`${blocked.label} container is ${blocked.health}. Check: docker compose -p fox-mall ps`)
    }
    if (states.every((state) => state.health === 'healthy')) {
      log('Containers healthy')
      return
    }
    const summary = states.map((state) => `${state.label}=${state.health}`).join(', ')
    if (summary !== previousSummary) {
      log(`Waiting for containers: ${summary}`)
      previousSummary = summary
    }
    if (Date.now() >= deadline) {
      fail(
        `Timed out waiting for containers to be healthy (${summary}). ` +
          'Check: docker compose -p fox-mall ps'
      )
    }
    await sleep(1000)
  }
}

function openSql(databaseUrl: string): SqlClient {
  const bun = (globalThis as { Bun?: { SQL?: SqlConstructor } }).Bun
  if (!bun?.SQL) {
    fail('scripts/dev.ts must be run with bun')
  }
  return new bun.SQL(databaseUrl, { max: 1 })
}

async function databaseIsInitialized(databaseUrl: string): Promise<boolean> {
  const sql = openSql(databaseUrl)
  try {
    const rows = await sql`SELECT to_regclass('public.seller')::text AS seller`
    if (!rows[0]?.seller) return false
    const sellers = await sql`SELECT 1 AS found FROM seller WHERE email = ${PRIMARY_SELLER_EMAIL} LIMIT 1`
    return sellers.length > 0
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    fail(
      `Cannot inspect database ${maskDatabaseUrl(databaseUrl)}. ` +
        `Create it first or check DATABASE_URL. (${message})`
    )
  } finally {
    await sql.close().catch(() => undefined)
  }
}

async function readPublishableKey(databaseUrl: string): Promise<string> {
  const sql = openSql(databaseUrl)
  try {
    const rows =
      await sql`SELECT token FROM api_key WHERE type = 'publishable' ORDER BY created_at ASC LIMIT 1`
    const token = rows[0]?.token
    if (typeof token !== 'string' || token.length === 0) {
      fail(`No publishable API key found in database ${maskDatabaseUrl(databaseUrl)}`)
    }
    return token
  } finally {
    await sql.close().catch(() => undefined)
  }
}

function runApiCommand(args: string[], databaseUrl: string): void {
  const result = spawnSync(process.execPath, args, {
    cwd: API_DIR,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'inherit',
  })
  if (result.error) {
    fail(`Failed to run ${args.join(' ')}: ${result.error.message}`)
  }
  if (result.status !== 0) {
    fail(`${args.join(' ')} failed with exit code ${result.status}`)
  }
}

async function ensureDatabaseInitialized(databaseUrl: string): Promise<void> {
  const initialized = await databaseIsInitialized(databaseUrl)
  if (initialized) {
    log('Database already initialized, skipping migrate and seed')
    return
  }
  log('Database is not initialized, running medusa db:migrate')
  runApiCommand(['x', 'medusa', 'db:migrate'], databaseUrl)
  log('Running seed (bun run seed)')
  runApiCommand(['run', 'seed'], databaseUrl)
  log('Database migrated and seeded')
}

async function ensureStorefrontEnv(databaseUrl: string): Promise<void> {
  if (!existsSync(STOREFRONT_ENV)) {
    if (!existsSync(STOREFRONT_ENV_TEMPLATE)) {
      fail('Missing apps/storefront/.env and apps/storefront/.env.template')
    }
    copyFileSync(STOREFRONT_ENV_TEMPLATE, STOREFRONT_ENV)
    log('Created apps/storefront/.env from apps/storefront/.env.template')
  } else {
    log('Using existing apps/storefront/.env')
  }

  let content = readFileSync(STOREFRONT_ENV, 'utf8')
  const current = readEnvValue(content, PUBLISHABLE_KEY_ENV)?.trim()
  if (current) {
    log(`Keeping existing ${PUBLISHABLE_KEY_ENV} in apps/storefront/.env`)
    return
  }

  const token = await readPublishableKey(databaseUrl)
  content = setEnvValue(content, PUBLISHABLE_KEY_ENV, token)
  writeFileSync(STOREFRONT_ENV, content, 'utf8')
  log(`Wrote ${PUBLISHABLE_KEY_ENV} to apps/storefront/.env (${token})`)
}

function buildWorkspacePackages(): void {
  log('Building workspace packages for the 4 apps (turbo)')
  const result = spawnSync(
    process.execPath,
    [
      'x',
      'turbo',
      'run',
      'build',
      '--ui=stream',
      '--output-logs=errors-only',
      '--filter=./apps/api...',
      '--filter=./apps/admin...',
      '--filter=./apps/vendor...',
      '--filter=./apps/storefront...',
      '--filter=!@acme/api',
      '--filter=!@acme/admin',
      '--filter=!@acme/vendor',
      '--filter=!@fox-mall/storefront',
    ],
    { cwd: REPO_ROOT, env: process.env, stdio: 'inherit' }
  )
  if (result.error) {
    fail(`Failed to run turbo build: ${result.error.message}`)
  }
  if (result.status !== 0) {
    fail(`Workspace package build failed with exit code ${result.status}`)
  }
}

let shuttingDown = false
let shutdownPromise: Promise<void> | undefined
const running: RunningApp[] = []

function stopApp(entry: RunningApp): Promise<void> {
  return new Promise((resolve) => {
    if (entry.exited) {
      resolve()
      return
    }
    let settled = false
    let forceTimer: ReturnType<typeof setTimeout> | undefined
    const finish = () => {
      if (settled) return
      settled = true
      if (forceTimer) clearTimeout(forceTimer)
      clearTimeout(timeoutTimer)
      resolve()
    }
    const timeoutTimer = setTimeout(finish, 8000)
    entry.child.once('exit', finish)
    const pid = entry.child.pid
    if (!pid) {
      finish()
      return
    }
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' })
      return
    }
    try {
      process.kill(-pid, 'SIGTERM')
    } catch {
      try {
        entry.child.kill('SIGTERM')
      } catch {
        finish()
      }
    }
    forceTimer = setTimeout(() => {
      try {
        process.kill(-pid, 'SIGKILL')
      } catch {
        try {
          entry.child.kill('SIGKILL')
        } catch {
          finish()
        }
      }
    }, 4000)
  })
}

async function stopApps(): Promise<void> {
  await Promise.all(running.map((entry) => stopApp(entry)))
}

function shutdown(code: number): Promise<void> {
  if (shutdownPromise) return shutdownPromise
  shuttingDown = true
  shutdownPromise = (async () => {
    if (running.length > 0) {
      console.log('')
      log('Stopping app processes (containers stay running)')
    }
    await stopApps()
    if (running.length > 0) {
      await waitForAppPortsReleased()
    }
    process.exit(code)
  })()
  return shutdownPromise
}

for (const signal of (
  process.platform === 'win32'
    ? ['SIGINT', 'SIGTERM', 'SIGBREAK']
    : ['SIGINT', 'SIGTERM', 'SIGHUP']
) as NodeJS.Signals[]) {
  try {
    process.on(signal, () => {
      void shutdown(0)
    })
  } catch {
    continue
  }
}

function startApps(databaseUrl: string): void {
  console.log('')
  log('Starting apps:')
  for (const app of APPS) {
    console.log(`    ${app.name.padEnd(10)} http://localhost:${app.port}`)
  }
  console.log('    Press Ctrl+C to stop the apps (containers stay running).')
  console.log('')

  for (const app of APPS) {
    const child = spawn(process.execPath, ['run', 'dev'], {
      cwd: app.dir,
      env: { ...process.env, ...app.env(databaseUrl) },
      stdio: 'inherit',
      detached: process.platform !== 'win32',
    })
    const entry: RunningApp = { app, child, exited: false }
    running.push(entry)
    child.once('error', (error) => {
      if (shuttingDown) return
      console.error(`[dev] Failed to start ${app.name}: ${error.message}`)
      void shutdown(1)
    })
    child.once('exit', (code, signal) => {
      entry.exited = true
      if (shuttingDown) return
      console.error(
        `[dev] ${app.name} exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'null'})`
      )
      void shutdown(1)
    })
  }
}

async function main(): Promise<void> {
  await assertAppPortsFree()
  const apiEnvContent = ensureApiEnv()
  const databaseUrl = resolveDatabaseUrl(apiEnvContent)
  log(`Database: ${maskDatabaseUrl(databaseUrl)}`)
  await startInfrastructure()
  await ensureDatabaseInitialized(databaseUrl)
  await ensureStorefrontEnv(databaseUrl)
  buildWorkspacePackages()
  startApps(databaseUrl)
  await new Promise<void>(() => undefined)
}

main().catch(async (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`[dev] ${message}`)
  await stopApps()
  process.exit(1)
})
