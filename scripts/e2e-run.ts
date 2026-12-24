import { spawn, spawnSync, type ChildProcess } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"

const root = path.resolve(import.meta.dir, "..")
const evidenceDir = path.join(root, "docs", "adr", "evidence", "closed-loop")
const dataDir = process.env["PGLITE_DATA_DIR"] !== undefined && process.env["PGLITE_DATA_DIR"].length > 0
  ? path.resolve(root, process.env["PGLITE_DATA_DIR"])
  : path.join(root, ".data", "pglite")
const apiPort = Number(process.env["PORT"] ?? "8010")
const apiBase = `http://127.0.0.1:${apiPort}`
const frontends = [
  { name: "operator", url: "http://localhost:8011/" },
  { name: "tenant", url: "http://localhost:8012/" },
  { name: "storefront", url: "http://localhost:8013/" }
] as const
const reuseStack = process.env["E2E_REUSE_STACK"] === "1"

const ensureDir = (dir: string): void => {
  fs.mkdirSync(dir, { recursive: true })
}

const generatedPaths = [
  "screenshots",
  "html-report",
  "test-results",
  "export",
  "playwright-report.json",
  "run-events.log",
  "state.json",
  "run.log",
  "dev-stack.log",
  "run-meta.json"
]

const cleanGenerated = (): void => {
  ensureDir(evidenceDir)
  for (const relative of generatedPaths) {
    fs.rmSync(path.join(evidenceDir, relative), { recursive: true, force: true })
  }
}

const killTree = (child: ChildProcess | undefined): void => {
  if (child === undefined || child.pid === undefined) return
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" })
  } else {
    try {
      child.kill("SIGTERM")
    } catch {
      return
    }
  }
}

const isAlive = (child: ChildProcess): boolean => child.exitCode === null && child.signalCode === null

const waitFor = async (label: string, check: () => Promise<boolean>, timeoutMs: number, failFast: () => string | undefined): Promise<void> => {
  const started = Date.now()
  let lastError = "no response"
  while (Date.now() - started < timeoutMs) {
    const failure = failFast()
    if (failure !== undefined) throw new Error(failure)
    try {
      if (await check()) return
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }
    await sleep(250)
  }
  throw new Error(`timeout waiting for ${label} (${timeoutMs}ms): ${lastError}`)
}

const httpOk = async (url: string): Promise<boolean> => {
  const response = await fetch(url, { signal: AbortSignal.timeout(3000) })
  await response.arrayBuffer()
  return response.status === 200
}

const readyOk = async (): Promise<boolean> => {
  const response = await fetch(`${apiBase}/health/ready`, { signal: AbortSignal.timeout(3000) })
  const text = await response.text()
  if (response.status !== 200) return false
  const body = JSON.parse(text) as { status?: string; database?: boolean }
  return body.status === "ready" && body.database === true
}

const main = async (): Promise<number> => {
  cleanGenerated()
  const startedAt = Date.now()
  let devChild: ChildProcess | undefined
  let devLog: fs.WriteStream | undefined

  const stopDev = (): void => {
    killTree(devChild)
    devLog?.end()
  }

  process.once("SIGINT", () => {
    stopDev()
    process.exit(130)
  })
  process.once("SIGTERM", () => {
    stopDev()
    process.exit(143)
  })

  try {
    if (!reuseStack) {
      fs.rmSync(dataDir, { recursive: true, force: true })
      console.log(`[e2e] reset PGlite data dir: ${dataDir}`)
      devLog = fs.createWriteStream(path.join(evidenceDir, "dev-stack.log"))
      const devEnv: Record<string, string> = {}
      for (const [key, value] of Object.entries(process.env)) {
        if (value !== undefined) devEnv[key] = value
      }
      devEnv["PORT"] = String(apiPort)
      devChild = spawn(process.execPath, ["run", "scripts/dev.ts"], {
        cwd: root,
        env: devEnv,
        stdio: ["ignore", "pipe", "pipe"]
      })
      devChild.stdout?.on("data", (chunk: Buffer) => devLog?.write(chunk))
      devChild.stderr?.on("data", (chunk: Buffer) => devLog?.write(chunk))
      devChild.on("exit", (code) => {
        devLog?.write(`\n[dev-stack exited code=${String(code)}]\n`)
      })

      console.log("[e2e] starting dev stack (PGlite, ports 8010/8011/8012/8013)...")
      const tail = (): string => {
        if (devChild !== undefined && !isAlive(devChild)) {
          return `dev stack exited early with code ${String(devChild.exitCode)}`
        }
        return undefined as unknown as string
      }
      await waitFor("api /health/ready", readyOk, 180_000, () => {
        if (devChild !== undefined && !isAlive(devChild)) {
          return `dev stack exited early with code ${String(devChild.exitCode)}`
        }
        return undefined
      })
      for (const frontend of frontends) {
        await waitFor(`${frontend.name} ${frontend.url}`, () => httpOk(frontend.url), 120_000, () => {
          if (devChild !== undefined && !isAlive(devChild)) {
            return `dev stack exited early with code ${String(devChild.exitCode)}`
          }
          return undefined
        })
      }
      console.log("[e2e] dev stack ready: api 8010 + operator 8011 + tenant 8012 + storefront 8013")
    } else {
      console.log("[e2e] E2E_REUSE_STACK=1: using already running local stack")
    }

    const runLog = fs.createWriteStream(path.join(evidenceDir, "run.log"))
    const playwright = spawn(process.execPath, ["run", "e2e:blackbox:only"], {
      cwd: root,
      env: { ...process.env, PORT: String(apiPort) },
      stdio: ["ignore", "pipe", "pipe"]
    })
    playwright.stdout?.on("data", (chunk: Buffer) => {
      runLog.write(chunk)
      process.stdout.write(chunk)
    })
    playwright.stderr?.on("data", (chunk: Buffer) => {
      runLog.write(chunk)
      process.stderr.write(chunk)
    })
    const exitCode = await new Promise<number>((resolve, reject) => {
      playwright.on("error", reject)
      playwright.on("exit", (code, signal) => {
        resolve(code ?? (signal === null ? 1 : 1))
      })
    })
    runLog.end()

    const meta = {
      exitCode,
      startedAtMs: startedAt,
      durationMs: Date.now() - startedAt,
      reuseStack,
      apiPort,
      dataDir,
      node: process.version,
      bun: process.versions["bun"] ?? ""
    }
    fs.writeFileSync(path.join(evidenceDir, "run-meta.json"), `${JSON.stringify(meta, null, 2)}\n`)
    console.log(`[e2e] playwright exit code ${exitCode} in ${Math.round(meta.durationMs / 1000)}s`)
    return exitCode
  } catch (error) {
    console.error(`[e2e] FAILED: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  } finally {
    stopDev()
    if (!reuseStack) {
      await sleep(1200)
    }
  }
}

const code = await main()
process.exit(code)
