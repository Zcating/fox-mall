import { mkdirSync, writeFileSync } from "node:fs"
import { cpus, totalmem, platform, release, arch, hostname } from "node:os"
import { join } from "node:path"
import { freePort, sleep, summarize, waitForPort } from "./util.ts"

const experimentRoot = join(import.meta.dir, "..")
const repoRoot = join(experimentRoot, "..", "..")
const evidenceDir = join(repoRoot, "docs", "adr", "evidence", "e1-version-compat")
const openapiDir = join(evidenceDir, "openapi")
const clientDir = join(evidenceDir, "clients")
const logsDir = join(evidenceDir, "logs")
mkdirSync(openapiDir, { recursive: true })
mkdirSync(clientDir, { recursive: true })
mkdirSync(logsDir, { recursive: true })

const SAMPLES = 200
const WARMUP = 20
const CONCURRENCY = 1
const READY_TIMEOUT_MS = 60_000

interface VariantSpec {
  id: string
  dir: string
  db: string | null
  typedClient?: string
}

const variants: VariantSpec[] = [
  { id: "effect-v4-sql", dir: "effect-v4-sql", db: "e1_sql", typedClient: "test/typed-client.check.ts" },
  { id: "effect-v4-drizzle", dir: "effect-v4-drizzle", db: "e1_drizzle" },
  { id: "effect-v4-pglite", dir: "effect-v4-pglite", db: null },
  { id: "fastify-pg", dir: "fastify-pg", db: "e1_fastify" },
  { id: "effect-v3", dir: "effect-v3", db: "e1_v3", typedClient: "test/typed-client.check.ts" }
]

function runSync(cmd: string[], cwd?: string) {
  const result = Bun.spawnSync(cmd, { cwd, stdout: "pipe", stderr: "pipe" })
  return {
    code: result.exitCode,
    stdout: result.stdout.toString().trim(),
    stderr: result.stderr.toString().trim()
  }
}

function requireOk(cmd: string[], cwd?: string): string {
  const result = runSync(cmd, cwd)
  if (result.code !== 0) {
    throw new Error(`command failed (${result.code}): ${cmd.join(" ")}\n${result.stdout}\n${result.stderr}`)
  }
  return result.stdout
}

async function waitForDocker() {
  const name = `e1-bench-pg-${process.pid}`
  const id = requireOk([
    "docker", "run", "-d", "--rm", "--name", name,
    "-e", "POSTGRES_PASSWORD=e1", "-e", "POSTGRES_USER=e1", "-e", "POSTGRES_DB=e1",
    "-p", "127.0.0.1::5432", "postgres:16.13-alpine"
  ])
  const portLine = requireOk(["docker", "port", name, "5432/tcp"])
  const match = /^127\.0\.0\.1:(\d+)$/m.exec(portLine)
  if (match === null) throw new Error(`unexpected docker port output: ${portLine}`)
  const port = Number(match[1])
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    const logs = runSync(["docker", "logs", name])
    const combined = `${logs.stdout}\n${logs.stderr}`
    const readyCount = combined.split("database system is ready to accept connections").length - 1
    if (readyCount >= 2) return { name, id, port }
    await sleep(250)
  }
  throw new Error("postgres container did not become ready")
}

async function requestJson(url: string, init?: RequestInit) {
  const started = performance.now()
  const response = await fetch(url, init)
  const text = await response.text()
  const elapsedMs = performance.now() - started
  let json: unknown = undefined
  try {
    json = JSON.parse(text)
  } catch {
    json = undefined
  }
  return { status: response.status, text, json, elapsedMs }
}

async function fetchOpenApiWhenReady(baseUrl: string) {
  const started = performance.now()
  let attempts = 0
  let lastProblem = ""
  while (performance.now() - started < 30_000) {
    attempts += 1
    const attemptStarted = performance.now()
    try {
      const response = await fetch(`${baseUrl}/openapi.json`, { signal: AbortSignal.timeout(2000) })
      const text = await response.text()
      const attemptMs = performance.now() - attemptStarted
      if (response.status === 200) {
        return {
          text,
          status: response.status,
          attempts,
          attemptMs,
          readinessWaitMs: Number((performance.now() - started - attemptMs).toFixed(2))
        }
      }
      lastProblem = `status ${response.status}: ${text.slice(0, 160)}`
    } catch (error) {
      lastProblem = String(error)
    }
    await sleep(50)
  }
  throw new Error(`openapi not ready: ${lastProblem}`)
}

async function runChild(cmd: string[], cwd: string, env: Record<string, string>, timeoutMs: number) {
  const started = performance.now()
  const proc = Bun.spawn(cmd, { cwd, env, stdout: "pipe", stderr: "pipe" })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    proc.kill("SIGKILL")
  }, timeoutMs)
  try {
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited
    ])
    return {
      code: timedOut ? -1 : code,
      timedOut,
      stdout: stdout.trim(),
      stderr: stderr.trim(),
      elapsedMs: Number((performance.now() - started).toFixed(1))
    }
  } finally {
    clearTimeout(timer)
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

async function measureEndpoint(url: string, init?: RequestInit) {
  for (let i = 0; i < WARMUP; i += 1) {
    const res = await requestJson(url, init)
    assert(res.status === 200, `warmup failed for ${url}: ${res.status} ${res.text}`)
  }
  const latencies: number[] = []
  for (let i = 0; i < SAMPLES; i += 1) {
    const res = await requestJson(url, init)
    assert(res.status === 200, `sample failed for ${url}: ${res.status} ${res.text}`)
    latencies.push(res.elapsedMs)
  }
  return { summary: summarize(latencies), latencies: latencies.map((n) => Number(n.toFixed(3))) }
}

async function readStream(stream: ReadableStream<Uint8Array> | null, append: (chunk: string) => void) {
  if (stream === null) return
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    append(decoder.decode(value, { stream: true }))
  }
}

async function stopProcess(proc: ReturnType<typeof Bun.spawn>) {
  if (proc.exitCode !== null) return
  proc.kill()
  const exited = await Promise.race([
    proc.exited.then(() => true),
    sleep(3000).then(() => false)
  ])
  if (!exited) {
    proc.kill("SIGKILL")
    await proc.exited
  }
}

const environment = {
  date: "2026-12-24",
  measuredAt: new Date().toISOString(),
  os: `${platform()} ${release()} ${arch()}`,
  hostname: hostname(),
  cpu: cpus()[0]?.model ?? "unknown",
  cpuCount: cpus().length,
  totalMemGB: Number((totalmem() / 1024 / 1024 / 1024).toFixed(1)),
  bun: Bun.version,
  node: (() => {
    const r = runSync(["node", "--version"])
    return r.code === 0 ? r.stdout : "unavailable"
  })(),
  docker: (() => {
    const r = runSync(["docker", "--version"])
    return r.code === 0 ? r.stdout : "unavailable"
  })(),
  gitHead: (() => {
    const r = runSync(["git", "rev-parse", "HEAD"], repoRoot)
    return r.code === 0 ? r.stdout : "unavailable"
  })(),
  postgresImage: "postgres:16.13-alpine",
  samplesPerEndpoint: SAMPLES,
  warmupPerEndpoint: WARMUP,
  concurrency: CONCURRENCY,
  method: "Sequential (concurrency=1) HTTP/1.1 requests over loopback 127.0.0.1 using Bun fetch, timing performance.now() around fetch + full body text read; for each endpoint 20 warmup then 200 measured requests; percentile = nearest-rank (sorted[ceil(p/100*n)-1]). OpenAPI: TCP readiness poll, then first cold GET /openapi.json timed with fetch + text read, bytes = UTF-8 buffer length. POST benchmark creates a new order per request; GET /orders/:id reuses one seeded order; GET /tenants/bench-tenant/orders returns all 220 orders created during warmup+measurement of POST."
}

const results: Record<string, unknown> = {
  environment,
  variants: {}
}

let container: { name: string; id: string; port: number } | null = null

try {
  container = await waitForDocker()
  console.log(`postgres container ${container.name} on 127.0.0.1:${container.port}`)

  for (const spec of variants) {
    const variantDir = join(experimentRoot, "variants", spec.dir)
    if (spec.db !== null) {
      requireOk(["docker", "exec", container.name, "createdb", "-U", "e1", spec.db])
    }
    const port = await freePort()
    const baseUrl = `http://127.0.0.1:${port}`
    const env: Record<string, string> = {
      ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)),
      HOST: "127.0.0.1",
      PORT: String(port)
    }
    if (spec.db !== null) {
      env.DATABASE_URL = `postgres://e1:e1@127.0.0.1:${container.port}/${spec.db}`
    }
    const spawnStarted = performance.now()
    const proc = Bun.spawn([process.execPath, "run", "src/main.ts"], {
      cwd: variantDir,
      env,
      stdout: "pipe",
      stderr: "pipe"
    })
    let logs = ""
    const outDone = readStream(proc.stdout, (chunk) => { logs += chunk })
    const errDone = readStream(proc.stderr, (chunk) => { logs += chunk })

    try {
      const startupMs = await waitForPort(port, READY_TIMEOUT_MS)
      const coldReadyMs = performance.now() - spawnStarted
      console.log(`${spec.id}: listening on ${port} after ${coldReadyMs.toFixed(0)}ms`)

      const openapiResult = await fetchOpenApiWhenReady(baseUrl)
      const openapi = { status: openapiResult.status, text: openapiResult.text }
      const openapiColdMs = Number(openapiResult.attemptMs.toFixed(2))
      const openapiAttempts = openapiResult.attempts
      const openapiReadinessWaitMs = openapiResult.readinessWaitMs
      writeFileSync(join(openapiDir, `${spec.id}.json`), openapi.text)
      const openapiDoc = JSON.parse(openapi.text) as { paths?: Record<string, unknown>; openapi?: string; swagger?: string }
      const openapiPaths = Object.keys(openapiDoc.paths ?? {}).sort()

      const createBody = JSON.stringify({ tenantId: "acme", amount: 1299, items: [{ sku: "sku-1", qty: 2 }] })
      const create = await requestJson(`${baseUrl}/orders`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: createBody
      })
      assert(create.status === 200, `${spec.id} create status ${create.status} ${create.text}`)
      const created = create.json as { id: string; tenantId: string; amount: number; items: Array<{ sku: string; qty: number }> }
      assert(typeof created.id === "string" && created.tenantId === "acme" && created.amount === 1299, `${spec.id} create body`)
      assert(Array.isArray(created.items) && created.items[0]?.sku === "sku-1" && created.items[0]?.qty === 2, `${spec.id} create items`)

      const read = await requestJson(`${baseUrl}/orders/${created.id}`)
      assert(read.status === 200 && (read.json as { id: string }).id === created.id, `${spec.id} read status ${read.status}`)

      const list = await requestJson(`${baseUrl}/tenants/acme/orders`)
      const listOrders = (list.json as { orders?: Array<{ id: string }> }).orders
      assert(list.status === 200 && Array.isArray(listOrders) && listOrders.some((o) => o.id === created.id), `${spec.id} list`)

      const missing = await requestJson(`${baseUrl}/orders/does-not-exist`)
      assert(missing.status === 404, `${spec.id} missing expected 404 got ${missing.status}`)

      const invalid = await requestJson(`${baseUrl}/orders`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tenantId: "acme", amount: 1.5, items: [] })
      })
      assert(invalid.status === 400, `${spec.id} invalid expected 400 got ${invalid.status}`)

      const seed = await requestJson(`${baseUrl}/orders`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tenantId: "bench-read", amount: 2500, items: [{ sku: "sku-9", qty: 1 }] })
      })
      assert(seed.status === 200, `${spec.id} seed order failed ${seed.status} ${seed.text}`)
      const seedId = (seed.json as { id: string }).id

      const postMeasure = await measureEndpoint(`${baseUrl}/orders`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tenantId: "bench-tenant", amount: 1000, items: [{ sku: "sku-1", qty: 1 }] })
      })
      const getMeasure = await measureEndpoint(`${baseUrl}/orders/${seedId}`)
      const listMeasure = await measureEndpoint(`${baseUrl}/tenants/bench-tenant/orders`)

      const checkResult = { create: create.status, read: read.status, list: list.status, missing: missing.status, invalid: invalid.status }

      let typedClient: unknown = null
      if (spec.typedClient !== undefined) {
        const clientEnv: Record<string, string> = {
          ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)),
          BASE_URL: baseUrl
        }
        const clientResult = await runChild([process.execPath, "run", spec.typedClient], variantDir, clientEnv, 20_000)
        typedClient = {
          kind: "HttpApiClient.make(Api, { baseUrl }) built from same API definition, zero generated files",
          script: `variants/${spec.dir}/${spec.typedClient}`,
          ...clientResult
        }
        assert(clientResult.code === 0, `${spec.id} typed client check failed: ${JSON.stringify(clientResult)}`)
      }

      let codegen: unknown = null
      if (spec.id === "fastify-pg") {
        const cli = join(variantDir, "node_modules", "openapi-typescript", "bin", "cli.js")
        const output = join(clientDir, "fastify-openapi.d.ts")
        const started = performance.now()
        const gen = Bun.spawnSync([process.execPath, cli, join(openapiDir, "fastify-pg.json"), "-o", output], {
          cwd: variantDir,
          stdout: "pipe",
          stderr: "pipe"
        })
        const elapsedMs = Number((performance.now() - started).toFixed(1))
        assert(gen.exitCode === 0, `openapi-typescript failed: ${gen.stderr.toString()}`)
        const generated = await Bun.file(output).text()
        codegen = {
          tool: "openapi-typescript@7.13.0",
          command: `bun node_modules/openapi-typescript/bin/cli.js openapi/fastify-pg.json -o clients/fastify-openapi.d.ts`,
          elapsedMs,
          generatedBytes: Buffer.byteLength(generated),
          generatedLines: generated.split(/\r?\n/).length,
          nonEmptyLines: generated.split(/\r?\n/).filter((line) => line.trim().length > 0).length,
          note: "types only; no ready-made runtime typed client in Fastify 5 core; runtime client still hand-written"
        }
      }

      ;(results.variants as Record<string, unknown>)[spec.id] = {
        port,
        startupMs: Number(coldReadyMs.toFixed(1)),
        openapi: {
          method: "TCP-ready poll, then GET /openapi.json with 2s request timeout retried every 50ms until 200; coldFetchMs = duration of the successful request only (server wiring wait excluded), fetch + text; notes on readiness",
          status: openapi.status,
          bytes: Buffer.byteLength(openapi.text),
          coldFetchMs: openapiColdMs,
          attempts: openapiAttempts,
          readinessWaitMs: openapiReadinessWaitMs,
          paths: openapiPaths,
          specVersion: openapiDoc.openapi ?? openapiDoc.swagger ?? "unknown"
        },
        checks: checkResult,
        benchmark: {
          create: postMeasure,
          get: getMeasure,
          listByTenant: listMeasure
        },
        typedClient,
        codegen
      }
      console.log(`${spec.id}: checks ok; p95 create=${postMeasure.summary.p95Ms}ms get=${getMeasure.summary.p95Ms}ms list=${listMeasure.summary.p95Ms}ms; openapi=${Buffer.byteLength(openapi.text)}B`)
    } catch (error) {
      await stopProcess(proc)
      await outDone
      await errDone
      writeFileSync(join(logsDir, `${spec.id}.log`), logs)
      throw error
    }

    await stopProcess(proc)
    await outDone
    await errDone
    writeFileSync(join(logsDir, `${spec.id}.log`), logs)
  }

  writeFileSync(join(evidenceDir, "bench-results.json"), `${JSON.stringify(results, null, 2)}\n`)
  const header = ["variant", "startupMs", "openapiBytes", "openapiColdMs", "post_p50", "post_p95", "get_p50", "get_p95", "list_p50", "list_p95"]
  const rows = variants.map((spec) => {
    const v = (results.variants as Record<string, {
      startupMs: number
      openapi: { bytes: number; coldFetchMs: number }
      benchmark: { create: { summary: { p50Ms: number; p95Ms: number } }; get: { summary: { p50Ms: number; p95Ms: number } }; listByTenant: { summary: { p50Ms: number; p95Ms: number } } }
    }>)[spec.id]
    if (v === undefined) return [spec.id, ...Array(9).fill("")]
    return [
      spec.id,
      String(v.startupMs),
      String(v.openapi.bytes),
      String(v.openapi.coldFetchMs),
      String(v.benchmark.create.summary.p50Ms),
      String(v.benchmark.create.summary.p95Ms),
      String(v.benchmark.get.summary.p50Ms),
      String(v.benchmark.get.summary.p95Ms),
      String(v.benchmark.listByTenant.summary.p50Ms),
      String(v.benchmark.listByTenant.summary.p95Ms)
    ]
  })
  writeFileSync(join(evidenceDir, "bench-summary.csv"), `${[header, ...rows].map((row) => row.join(",")).join("\n")}\n`)
  console.log(`wrote ${join(evidenceDir, "bench-results.json")}`)
} finally {
  if (container !== null) {
    runSync(["docker", "rm", "-f", container.name])
  }
}
