import { createHmac } from "node:crypto"
import { resolve } from "node:path"

export interface HttpResult<T = unknown> {
  readonly status: number
  readonly body: T
  readonly text: string
}

export interface Stack {
  readonly baseUrl: string
  readonly port: number
  readonly databaseUrl: string
  readonly appDatabaseUrl: string
  readonly webhookSecret: string
  readonly logs: () => string
  readonly stop: () => Promise<void>
}

export interface CallbackPayloadShape {
  readonly eventId: string
  readonly idempotencyKey: string
  readonly tenantId: string
  readonly paymentId: string
  readonly providerPaymentId: string
  readonly type: "payment.created" | "payment.paid" | "payment.captured"
  readonly amountCents: number
  readonly occurredAtMs: number
}

export interface LoginResponseShape {
  readonly token: string
  readonly expiresAtMs: number
  readonly actor: {
    readonly userId: string
    readonly tenantId: string
    readonly email: string
    readonly name: string
    readonly roles: ReadonlyArray<string>
  }
  readonly tenant: {
    readonly id: string
    readonly slug: string
    readonly name: string
    readonly kind: string
    readonly status: string
  }
}

export const SEED_ADMIN = {
  username: "admin@fox.dev",
  password: "Abcd1234"
} as const

export const SEED_SUPPORT = {
  username: "platform-support@foxmall.test",
  password: "Abcd1234"
} as const

export const SEED_CUSTOMER = {
  username: "13800000000",
  password: "Abcd1234"
} as const

export const SEED_MERCHANT_ADMIN = {
  username: "13900000000",
  password: "Abcd1234"
} as const

export const WEBHOOK_SECRET = "acceptance-webhook-secret"

const repoRoot = resolve(import.meta.dir, "../../..")
const packageDir = resolve(repoRoot, "packages/effect-ts")

export const sleep = (ms: number): Promise<void> =>
  new Promise((resolveSleep) => setTimeout(resolveSleep, ms))

export const runCommand = async (
  cmd: ReadonlyArray<string>,
  options?: { readonly cwd?: string; readonly env?: Record<string, string> }
): Promise<{ readonly exitCode: number; readonly stdout: string; readonly stderr: string }> => {
  const proc = Bun.spawn([...cmd], {
    cwd: options?.cwd,
    env: { ...process.env, ...options?.env },
    stdout: "pipe",
    stderr: "pipe"
  })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited
  ])
  return { exitCode, stdout, stderr }
}

export const pollUntil = async <T>(
  probe: () => Promise<T | undefined>,
  accept: (value: T) => boolean,
  options: { readonly timeoutMs: number; readonly intervalMs?: number; readonly label: string }
): Promise<T> => {
  const deadline = Date.now() + options.timeoutMs
  let lastValue: T | undefined
  while (Date.now() < deadline) {
    try {
      const value = await probe()
      if (value !== undefined) {
        lastValue = value
        if (accept(value)) return value
      }
    } catch {
      lastValue = undefined
    }
    await sleep(options.intervalMs ?? 100)
  }
  throw new Error(`timed out waiting for ${options.label}; last=${JSON.stringify(lastValue)}`)
}

const findFreePort = async (): Promise<number> => {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response("")
  })
  const port = server.port
  await server.stop(true)
  return port
}

const startDockerPostgres = async (): Promise<{
  readonly containerName: string
  readonly databaseUrl: string
  readonly appDatabaseUrl: string
}> => {
  const containerName = `fox-mall-acc-${process.pid}-${Math.random().toString(36).slice(2, 8)}`
  const started = await runCommand([
    "docker",
    "run",
    "--rm",
    "-d",
    "--name",
    containerName,
    "-p",
    "127.0.0.1::5432",
    "-e",
    "POSTGRES_PASSWORD=postgres",
    "-e",
    "POSTGRES_DB=fox_mall",
    "--health-cmd",
    "pg_isready -U postgres -h 127.0.0.1 -p 5432",
    "--health-interval",
    "1s",
    "--health-timeout",
    "3s",
    "--health-retries",
    "30",
    "postgres:16.13-alpine"
  ])
  if (started.exitCode !== 0) {
    throw new Error(`docker run failed: ${started.stderr}\n${started.stdout}`)
  }
  try {
    await pollUntil(
      async () => {
        const health = await runCommand([
          "docker",
          "inspect",
          "--format",
          "{{.State.Health.Status}}",
          containerName
        ])
        return health.stdout.trim()
      },
      (status) => status === "healthy",
      { timeoutMs: 90_000, intervalMs: 500, label: `postgres container ${containerName}` }
    )
    const portResult = await runCommand(["docker", "port", containerName, "5432/tcp"])
    if (portResult.exitCode !== 0) {
      throw new Error(`docker port failed: ${portResult.stderr}`)
    }
    const mapping = portResult.stdout.trim().split("\n")[0] ?? ""
    const port = mapping.slice(mapping.lastIndexOf(":") + 1)
    if (!/^\d+$/.test(port)) {
      throw new Error(`could not parse mapped port from "${mapping}"`)
    }
    return {
      containerName,
      databaseUrl: `postgres://postgres:postgres@127.0.0.1:${port}/fox_mall`,
      appDatabaseUrl: `postgres://app_user:app_user@127.0.0.1:${port}/fox_mall`
    }
  } catch (error) {
    await runCommand(["docker", "rm", "-f", containerName])
    throw error
  }
}

const externalDatabaseUrls = (): {
  readonly databaseUrl: string
  readonly appDatabaseUrl: string
} => {
  const databaseUrl = process.env["DATABASE_URL"]
  if (databaseUrl === undefined || databaseUrl.length === 0) {
    throw new Error("DATABASE_URL is empty")
  }
  const explicitApp = process.env["APP_DATABASE_URL"]
  const appDatabaseUrl =
    explicitApp !== undefined && explicitApp.length > 0
      ? explicitApp
      : databaseUrl.replace(/\/\/[^@]+@/, "//app_user:app_user@")
  return { databaseUrl, appDatabaseUrl }
}

export const startStack = async (): Promise<Stack> => {
  const external = process.env["DATABASE_URL"] !== undefined && process.env["DATABASE_URL"] !== ""
  const db = external
    ? { containerName: undefined, ...externalDatabaseUrls() }
    : await startDockerPostgres()
  const appPort = await findFreePort()
  const env: Record<string, string> = {
    DATABASE_URL: db.databaseUrl,
    APP_DATABASE_URL: db.appDatabaseUrl,
    HOST: "127.0.0.1",
    PORT: String(appPort),
    LOG_LEVEL: "Info",
    LOG_FORMAT: "json",
    PAYMENT_PROVIDER: "mock",
    PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
    MERCHANT_OF_RECORD: "platform",
    SESSION_SECRET: "acceptance-session-secret",
    SESSION_TTL_SECONDS: "86400",
    OUTBOX_POLL_MS: "25"
  }

  const cleanupContainer = async (): Promise<void> => {
    if (db.containerName !== undefined) {
      await runCommand(["docker", "rm", "-f", db.containerName])
    }
  }

  const seeded = await runCommand([process.execPath, "run", "scripts/seed.ts"], {
    cwd: packageDir,
    env
  })
  if (seeded.exitCode !== 0) {
    await cleanupContainer()
    throw new Error(`seed failed (${seeded.exitCode}):\n${seeded.stdout}\n${seeded.stderr}`)
  }

  const server = Bun.spawn([process.execPath, "run", "src/main.ts"], {
    cwd: packageDir,
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe"
  })
  let serverLogs = ""
  const drain = async (stream: ReadableStream<Uint8Array>): Promise<void> => {
    const reader = stream.getReader()
    const decoder = new TextDecoder()
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      serverLogs += decoder.decode(chunk.value, { stream: true })
    }
  }
  void drain(server.stdout)
  void drain(server.stderr)

  const baseUrl = `http://127.0.0.1:${appPort}`
  try {
    await pollUntil(
      async () => {
        if (server.exitCode !== null) {
          throw new Error(`server exited early with code ${server.exitCode}:\n${serverLogs}`)
        }
        const response = await fetch(`${baseUrl}/health/ready`)
        if (response.status !== 200) return undefined
        const body = await response.json()
        return body as { readonly status?: string }
      },
      (body) => body.status === "ready",
      { timeoutMs: 60_000, intervalMs: 150, label: `server ready at ${baseUrl}\n${serverLogs}` }
    )
  } catch (error) {
    server.kill()
    await cleanupContainer()
    throw new Error(`${error instanceof Error ? error.message : String(error)}\nserver logs:\n${serverLogs}`)
  }

  let stopped = false
  const stop = async (): Promise<void> => {
    if (stopped) return
    stopped = true
    try {
      server.kill()
      await Promise.race([server.exited, sleep(5000)])
      if (server.exitCode === null) {
        server.kill("SIGKILL")
      }
    } finally {
      await cleanupContainer()
    }
  }

  return {
    baseUrl,
    port: appPort,
    databaseUrl: db.databaseUrl,
    appDatabaseUrl: db.appDatabaseUrl,
    webhookSecret: WEBHOOK_SECRET,
    logs: () => serverLogs,
    stop
  }
}

export const api = async <T = unknown>(
  stack: Stack,
  method: string,
  path: string,
  options?: {
    readonly token?: string
    readonly tenant?: string
    readonly body?: unknown
    readonly headers?: Readonly<Record<string, string>>
  }
): Promise<HttpResult<T>> => {
  const headers: Record<string, string> = { ...(options?.headers ?? {}) }
  if (options?.token !== undefined) headers["authorization"] = `Bearer ${options.token}`
  if (options?.tenant !== undefined) headers["x-tenant"] = options.tenant
  let bodyText: string | undefined
  if (options?.body !== undefined) {
    headers["content-type"] = "application/json"
    bodyText = JSON.stringify(options.body)
  }
  const response = await fetch(`${stack.baseUrl}${path}`, {
    method,
    headers,
    body: bodyText
  })
  const text = await response.text()
  let body: unknown = text
  if (text.length > 0) {
    try {
      body = JSON.parse(text)
    } catch {
      body = text
    }
  }
  return { status: response.status, body: body as T, text }
}

export const assertCondition = (condition: unknown, message: string): asserts condition => {
  if (!condition) {
    throw new Error(`assertion failed: ${message}`)
  }
}

export const expectStatus = (result: HttpResult, expected: number, label: string): void => {
  if (result.status !== expected) {
    throw new Error(`${label}: expected HTTP ${expected} got ${result.status}: ${result.text}`)
  }
}

export const expectStatusIn = (
  result: HttpResult,
  expected: ReadonlyArray<number>,
  label: string
): void => {
  if (!expected.includes(result.status)) {
    throw new Error(
      `${label}: expected HTTP ${expected.join("|")} got ${result.status}: ${result.text}`
    )
  }
}

export const expectOk = (result: HttpResult, label: string): void => {
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`${label}: expected HTTP 2xx got ${result.status}: ${result.text}`)
  }
}

export const login = async (
  stack: Stack,
  username: string,
  password: string
): Promise<LoginResponseShape> => {
  const result = await api<LoginResponseShape>(stack, "POST", "/auth/login", {
    body: { username, password }
  })
  expectStatus(result, 200, `login ${username}`)
  return result.body
}

export const callbackCanonicalJson = (payload: CallbackPayloadShape): string =>
  JSON.stringify({
    eventId: payload.eventId,
    idempotencyKey: payload.idempotencyKey,
    tenantId: payload.tenantId,
    paymentId: payload.paymentId,
    providerPaymentId: payload.providerPaymentId,
    type: payload.type,
    amountCents: payload.amountCents,
    occurredAtMs: payload.occurredAtMs
  })

export const signWebhook = (secret: string, payload: CallbackPayloadShape): string =>
  createHmac("sha256", secret).update(callbackCanonicalJson(payload)).digest("hex")

export const mockCallbackPayloads = (input: {
  readonly tenantId: string
  readonly paymentId: string
  readonly providerPaymentId: string
  readonly amountCents: number
  readonly occurredAtMs: number
}): ReadonlyArray<CallbackPayloadShape> => {
  const specs: ReadonlyArray<{ readonly suffix: string; readonly type: CallbackPayloadShape["type"] }> = [
    { suffix: "created", type: "payment.created" },
    { suffix: "paid", type: "payment.paid" },
    { suffix: "captured", type: "payment.captured" }
  ]
  return specs.map((spec) => ({
    eventId: `evt_${input.paymentId}_${spec.suffix}`,
    idempotencyKey: `idem_${input.paymentId}_${spec.suffix}`,
    tenantId: input.tenantId,
    paymentId: input.paymentId,
    providerPaymentId: input.providerPaymentId,
    type: spec.type,
    amountCents: input.amountCents,
    occurredAtMs: input.occurredAtMs
  }))
}

export const uniqueSuffix = (): string =>
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

export const archiveResult = async (
  name: string,
  result: Readonly<Record<string, unknown>>
): Promise<void> => {
  const dir = resolve(repoRoot, "docs/adr/evidence/phase1")
  await Bun.write(resolve(dir, `${name}.json`), `${JSON.stringify({ name, ...result }, null, 2)}\n`)
  console.log(`ACCEPTANCE_RESULT ${name} ${JSON.stringify(result)}`)
}
