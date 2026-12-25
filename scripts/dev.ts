import { spawn, spawnSync, type ChildProcess } from "node:child_process"
import { createServer } from "node:net"
import path from "node:path"

const currentDir = (import.meta as ImportMeta & { readonly dir: string }).dir
const root = path.resolve(currentDir, "..")
const backendDir = path.join(root, "packages", "effect-ts")

const parsePortEnv = (name: string, fallback: number): number => {
  const raw = process.env[name]
  if (raw === undefined || raw.trim() === "") return fallback
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    console.error(`[dev] ${name} 无效: ${raw}`)
    process.exit(1)
  }
  return value
}

const OPERATOR_PORT = parsePortEnv("FOX_OPERATOR_PORT", 8011)
const TENANT_PORT = parsePortEnv("FOX_TENANT_PORT", 8012)
const STOREFRONT_PORT = parsePortEnv("FOX_STOREFRONT_PORT", 8013)
const READY_TIMEOUT_MS = 120_000
const POLL_INTERVAL_MS = 250
const TAIL_LINES = 20

const resolveDataDir = (): string => {
  const raw = process.env.PGLITE_DATA_DIR
  if (raw === undefined || raw.trim() === "") {
    return path.join(root, ".data", "pglite")
  }
  return path.isAbsolute(raw) ? raw : path.resolve(root, raw)
}

const parseApiPort = (): number => {
  const raw = process.env.FOX_API_PORT ?? process.env.PORT
  if (raw === undefined || raw.trim() === "") return 8010
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    console.error(`[dev] PORT 无效: ${raw}`)
    process.exit(1)
  }
  return value
}

const dataDir = resolveDataDir()
const apiPort = parseApiPort()

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

type PortProbe = "free" | "occupied" | "unsupported"

const probePortOnHost = (port: number, host: string): Promise<PortProbe> =>
  new Promise((resolve) => {
    const server = createServer()
    let settled = false
    const finish = (result: PortProbe) => {
      if (settled) return
      settled = true
      resolve(result)
    }
    server.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "EADDRNOTAVAIL" || error.code === "EAFNOSUPPORT") {
        finish("unsupported")
        return
      }
      finish("occupied")
    })
    server.listen({ port, host, exclusive: true }, () => {
      server.close(() => finish("free"))
    })
  })

const isPortFree = async (port: number): Promise<boolean> => {
  const ipv4 = await probePortOnHost(port, "127.0.0.1")
  if (ipv4 === "occupied") return false
  const ipv6 = await probePortOnHost(port, "::1")
  return ipv6 !== "occupied"
}

const backendEnv = (): NodeJS.ProcessEnv => {
  const env: NodeJS.ProcessEnv = { ...process.env }
  delete env.DATABASE_URL
  delete env.APP_DATABASE_URL
  env.DB_DRIVER = "pglite"
  env.PGLITE_DATA_DIR = dataDir
  env.PORT = String(apiPort)
  env.HOST = "127.0.0.1"
  return env
}

const frontendEnv = (): NodeJS.ProcessEnv => ({
  ...process.env,
  VITE_API_PROXY_TARGET: `http://127.0.0.1:${apiPort}`,
  FOX_API_PORT: String(apiPort),
  FOX_OPERATOR_PORT: String(OPERATOR_PORT),
  FOX_TENANT_PORT: String(TENANT_PORT),
  FOX_STOREFRONT_PORT: String(STOREFRONT_PORT)
})

const forwardLines = (
  stream: NodeJS.ReadableStream | null,
  prefix: string,
  tail: string[] | undefined,
  sink: NodeJS.WriteStream
): void => {
  if (stream === null) return
  let buffer = ""
  const emit = (line: string) => {
    if (tail !== undefined) {
      tail.push(line)
      if (tail.length > TAIL_LINES) tail.shift()
    }
    sink.write(`[${prefix}] ${line}\n`)
  }
  stream.setEncoding("utf8")
  stream.on("data", (chunk: string) => {
    buffer += chunk
    const parts = buffer.split(/\r?\n/)
    buffer = parts.pop() ?? ""
    for (const part of parts) emit(part)
  })
  stream.on("end", () => {
    if (buffer.length > 0) emit(buffer)
    buffer = ""
  })
}

const attachOutput = (proc: ChildProcess, prefix: string, tail: string[]): void => {
  forwardLines(proc.stdout, prefix, tail, process.stdout)
  forwardLines(proc.stderr, prefix, tail, process.stderr)
}

const formatTail = (tail: ReadonlyArray<string>): string =>
  tail.length === 0 ? "(无输出)" : tail.map((line) => `  ${line}`).join("\n")

const isDetached = process.platform !== "win32"

const isAlive = (proc: ChildProcess): boolean =>
  proc.exitCode === null && proc.signalCode === null

const killTree = (proc: ChildProcess): void => {
  if (!isAlive(proc)) return
  const pid = proc.pid
  if (pid === undefined) return
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true
    })
    return
  }
  if (isDetached) {
    try {
      process.kill(-pid, "SIGTERM")
      return
    } catch {
      try {
        proc.kill("SIGTERM")
      } catch {
        return
      }
      return
    }
  }
  try {
    proc.kill("SIGTERM")
  } catch {
    return
  }
}

interface ManagedChild {
  readonly name: string
  readonly proc: ChildProcess
  readonly tail: string[]
  exited: boolean
  exitCode: number | null
}

const children = new Map<string, ManagedChild>()
let seedProc: ChildProcess | undefined
let shuttingDown = false

const cleanup = (): void => {
  if (seedProc !== undefined) {
    killTree(seedProc)
    seedProc = undefined
  }
  for (const child of children.values()) {
    killTree(child.proc)
  }
}

const shutdown = (code: number): void => {
  if (shuttingDown) return
  shuttingDown = true
  cleanup()
  process.exit(code)
}

process.on("SIGINT", () => shutdown(0))
process.on("SIGTERM", () => shutdown(0))
process.on("exit", () => {
  if (!shuttingDown) {
    shuttingDown = true
    cleanup()
  }
})
process.on("uncaughtException", (error) => {
  console.error(`[dev] 未捕获异常: ${error.stack ?? error.message}`)
  shutdown(1)
})
process.on("unhandledRejection", (reason) => {
  console.error(`[dev] 未处理的 Promise 拒绝: ${reason instanceof Error ? reason.stack ?? reason.message : String(reason)}`)
  shutdown(1)
})

const spawnManaged = (name: string, args: ReadonlyArray<string>, cwd: string, env: NodeJS.ProcessEnv): ManagedChild => {
  const proc = spawn(process.execPath, [...args], {
    cwd,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    detached: isDetached
  })
  const tail: string[] = []
  const child: ManagedChild = {
    name,
    proc,
    tail,
    exited: false,
    exitCode: null
  }
  attachOutput(proc, name, tail)
  const markExited = (code: number | null) => {
    if (child.exited) return
    child.exited = true
    child.exitCode = code
  }
  proc.on("exit", (code) => {
    markExited(code)
    if (shuttingDown) return
    console.error(`[dev] 服务 ${name} 意外退出 (exit code ${code ?? "null"})，最后输出:`)
    console.error(formatTail(tail))
    shutdown(1)
  })
  proc.on("error", (error) => {
    markExited(null)
    if (shuttingDown) return
    console.error(`[dev] 服务 ${name} 启动失败: ${error.message}`)
    shutdown(1)
  })
  children.set(name, child)
  return child
}

const runSeed = async (): Promise<boolean> => {
  console.log(`[dev] 数据目录: ${dataDir}`)
  console.log("[dev] 运行迁移 + seed...")
  const env = backendEnv()
  const proc = spawn(process.execPath, ["run", "scripts/seed.ts"], {
    cwd: backendDir,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    detached: isDetached
  })
  seedProc = proc
  const tail: string[] = []
  attachOutput(proc, "seed", tail)
  const result = await new Promise<{ code: number | null; error?: Error }>((resolve) => {
    let settled = false
    proc.on("error", (error) => {
      if (settled) return
      settled = true
      resolve({ code: null, error })
    })
    proc.on("exit", (code) => {
      if (settled) return
      settled = true
      resolve({ code })
    })
  })
  if (seedProc === proc) seedProc = undefined
  if (shuttingDown) return false
  if (result.error !== undefined) {
    console.error(`[dev] seed/migrate 启动失败: ${result.error.message}`)
    return false
  }
  if (result.code !== 0) {
    console.error(`[dev] seed/migrate 失败 (exit code ${result.code ?? "null"})，最后输出:`)
    console.error(formatTail(tail))
    return false
  }
  console.log("[dev] 迁移 + seed 完成")
  return true
}

interface ProbeResult {
  readonly ok: boolean
  readonly detail: string
}

const probeApi = async (): Promise<ProbeResult> => {
  try {
    const response = await fetch(`http://127.0.0.1:${apiPort}/health/ready`, {
      signal: AbortSignal.timeout(2000)
    })
    const text = await response.text()
    if (response.status !== 200) {
      return { ok: false, detail: `HTTP ${response.status}: ${text}` }
    }
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed === "object" && parsed !== null) {
      const body = parsed as { status?: unknown; database?: unknown }
      if (body.status === "ready" && body.database === true) {
        return { ok: true, detail: "HTTP 200 ready" }
      }
    }
    return { ok: false, detail: `unexpected body: ${text}` }
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) }
  }
}

const probeFrontend = async (port: number): Promise<ProbeResult> => {
  try {
    const response = await fetch(`http://localhost:${port}/`, {
      signal: AbortSignal.timeout(2000)
    })
    if (response.status !== 200) {
      return { ok: false, detail: `HTTP ${response.status}` }
    }
    await response.arrayBuffer()
    return { ok: true, detail: "HTTP 200" }
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) }
  }
}

interface WatchTarget {
  readonly name: string
  readonly probe: () => Promise<ProbeResult>
  ready: boolean
  last: ProbeResult
}

const waitForReady = async (targets: ReadonlyArray<WatchTarget>): Promise<boolean> => {
  const deadline = Date.now() + READY_TIMEOUT_MS
  while (Date.now() < deadline) {
    if (shuttingDown) return false
    await Promise.all(
      targets.map(async (target) => {
        if (target.ready) return
        const result = await target.probe()
        target.last = result
        if (result.ok) target.ready = true
      })
    )
    if (shuttingDown) return false
    if (targets.every((target) => target.ready)) return true
    await sleep(POLL_INTERVAL_MS)
  }
  return targets.every((target) => target.ready)
}

const printBanner = (): void => {
  const lines = [
    "",
    "============================================================",
    " fox-mall 本地开发栈已就绪",
    "============================================================",
    ` 数据目录: ${dataDir}`,
    ` API:      http://127.0.0.1:${apiPort}`,
    ` 运营端:   http://localhost:${OPERATOR_PORT}`,
    ` 商户端:   http://localhost:${TENANT_PORT}`,
    ` 消费者商城: http://localhost:${STOREFRONT_PORT}`,
    "",
    " 演示账号:",
    "  平台管理员  admin@fox.dev / Abcd1234（运营端登录）",
    "  平台客服    platform-support@foxmall.test / Abcd1234（运营端只读）",
    "  测试商户管理员 13900000000 / Abcd1234（商户端登录，商户 test-merchant）",
    "  测试消费者  13800000000 / Abcd1234（商城登录）",
    "  商户也可通过 商户端 /apply 提交入驻申请 → 运营端 /onboarding 审核通过后登录",
    "  消费者也可在 商城 /register 自助注册（角色 customer）",
    "",
    " Ctrl+C 可干净关闭全部进程",
    "============================================================",
    ""
  ]
  process.stdout.write(`${lines.join("\n")}\n`)
}

const main = async (): Promise<void> => {
  const ports = [apiPort, OPERATOR_PORT, TENANT_PORT, STOREFRONT_PORT]
  const uniquePorts = [...new Set(ports)]
  const checks = await Promise.all(uniquePorts.map(async (port) => ({ port, free: await isPortFree(port) })))
  const occupied = checks.filter((entry) => !entry.free).map((entry) => entry.port)
  if (occupied.length > 0) {
    console.error(`[dev] 端口已被占用: ${occupied.join(", ")}。请先停止占用进程（例如旧 dev 栈或 docker compose 前端容器）后重试。`)
    process.exit(1)
  }

  const seeded = await runSeed()
  if (!seeded) {
    cleanup()
    process.exit(1)
  }

  spawnManaged("api", ["run", "src/main.ts"], backendDir, backendEnv())
  spawnManaged("operator", ["run", "--cwd", "packages/web-operator", "dev"], root, frontendEnv())
  spawnManaged("tenant", ["run", "--cwd", "packages/web-tenant", "dev"], root, frontendEnv())
  spawnManaged("storefront", ["run", "--cwd", "packages/web-storefront", "dev"], root, frontendEnv())

  const targets: WatchTarget[] = [
    { name: "api", probe: probeApi, ready: false, last: { ok: false, detail: "未检查" } },
    { name: "operator", probe: () => probeFrontend(OPERATOR_PORT), ready: false, last: { ok: false, detail: "未检查" } },
    { name: "tenant", probe: () => probeFrontend(TENANT_PORT), ready: false, last: { ok: false, detail: "未检查" } },
    { name: "storefront", probe: () => probeFrontend(STOREFRONT_PORT), ready: false, last: { ok: false, detail: "未检查" } }
  ]

  console.log("[dev] 等待服务就绪...")
  const ready = await waitForReady(targets)
  if (shuttingDown) return
  if (!ready) {
    const failed = targets.filter((target) => !target.ready)
    console.error(`[dev] 等待服务就绪超时（${READY_TIMEOUT_MS / 1000}s）:`)
    for (const target of failed) {
      console.error(`  - ${target.name}: ${target.last.detail}`)
    }
    cleanup()
    process.exit(1)
  }

  printBanner()
  await new Promise<void>(() => undefined)
}

main().catch((error: unknown) => {
  console.error(`[dev] 启动失败: ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
  shutdown(1)
})
