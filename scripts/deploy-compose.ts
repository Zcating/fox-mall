import { spawn, spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

const currentDir = (import.meta as ImportMeta & { readonly dir: string }).dir

export const repoRoot = path.resolve(currentDir, "..")

export const DEFAULT_TAIL_LINES = 80

export type EnvFile = Readonly<Record<string, string>>

export const parseDotEnv = (rootDir: string): EnvFile => {
  const filePath = path.join(rootDir, ".env")
  let content: string
  try {
    content = fs.readFileSync(filePath, "utf8")
  } catch {
    return {}
  }
  const result: Record<string, string> = {}
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (line === "" || line.startsWith("#")) continue
    const withoutExport = line.startsWith("export ") ? line.slice("export ".length).trim() : line
    const eq = withoutExport.indexOf("=")
    if (eq <= 0) continue
    const key = withoutExport.slice(0, eq).trim()
    if (key === "") continue
    let value = withoutExport.slice(eq + 1).trim()
    if (value.length >= 2) {
      const first = value.at(0)
      const last = value.at(-1)
      if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
        value = value.slice(1, -1)
      }
    }
    result[key] = value
  }
  return result
}

interface PickedSetting {
  readonly value: string
  readonly fromProcessEnv: boolean
  readonly fromFile: boolean
}

const pickSetting = (key: string, fileEnv: EnvFile, fallback: string): PickedSetting => {
  const fromEnv = process.env[key]
  if (fromEnv !== undefined && fromEnv.trim() !== "") {
    return { value: fromEnv.trim(), fromProcessEnv: true, fromFile: false }
  }
  const fromFile = fileEnv[key]
  if (fromFile !== undefined && fromFile.trim() !== "") {
    return { value: fromFile.trim(), fromProcessEnv: false, fromFile: true }
  }
  return { value: fallback, fromProcessEnv: false, fromFile: false }
}

const describeSource = (picked: PickedSetting): string => {
  if (picked.fromProcessEnv) return "环境变量"
  if (picked.fromFile) return ".env"
  return "默认值"
}

const PROJECT_NAME_PATTERN = /^[a-z0-9][a-z0-9_-]*$/

export const resolveProjectName = (fileEnv: EnvFile): string => {
  const picked = pickSetting("FOX_COMPOSE_PROJECT", fileEnv, "fox-mall")
  if (!PROJECT_NAME_PATTERN.test(picked.value)) {
    throw new Error(
      `FOX_COMPOSE_PROJECT 无效: "${picked.value}"（来自${describeSource(picked)}，需以小写字母或数字开头，仅包含小写字母、数字、- 或 _）`
    )
  }
  return picked.value
}

export interface DeployPorts {
  readonly postgres: number
  readonly api: number
  readonly operator: number
  readonly tenant: number
  readonly storefront: number
}

export const resolvePort = (key: string, fileEnv: EnvFile, defaultPort: number): number => {
  const picked = pickSetting(key, fileEnv, String(defaultPort))
  const invalid = (): Error =>
    new Error(`${key} 无效: "${picked.value}"（来自${describeSource(picked)}，需要 1-65535 的整数）`)
  if (!/^[0-9]+$/.test(picked.value)) throw invalid()
  const value = Number(picked.value)
  if (!Number.isInteger(value) || value < 1 || value > 65535) throw invalid()
  return value
}

export const resolvePorts = (fileEnv: EnvFile): DeployPorts => ({
  postgres: resolvePort("FOX_POSTGRES_PORT", fileEnv, 8000),
  api: resolvePort("FOX_API_PORT", fileEnv, 8010),
  operator: resolvePort("FOX_OPERATOR_PORT", fileEnv, 8011),
  tenant: resolvePort("FOX_TENANT_PORT", fileEnv, 8012),
  storefront: resolvePort("FOX_STOREFRONT_PORT", fileEnv, 8013)
})

export interface DockerVersions {
  readonly docker: string
  readonly compose: string
}

const isErrnoException = (error: Error): error is NodeJS.ErrnoException => "code" in error

const combineOutput = (stdout: string, stderr: string): string => {
  const parts = [stdout.trim(), stderr.trim()].filter((part) => part.length > 0)
  return parts.length === 0 ? "(无输出)" : parts.join(" | ")
}

const checkDockerCommand = (
  args: ReadonlyArray<string>,
  missingDetail: string,
  failureLabel: string
): string => {
  const result = spawnSync("docker", [...args], {
    cwd: repoRoot,
    env: process.env,
    encoding: "utf8",
    windowsHide: true
  })
  if (result.error !== undefined) {
    const code = isErrnoException(result.error) ? result.error.code : undefined
    const detail = code === "ENOENT" ? missingDetail : result.error.message
    throw new Error(`${failureLabel}: ${detail}`)
  }
  if (result.status !== 0) {
    throw new Error(
      `${failureLabel}: docker ${args.join(" ")} 退出码 ${String(result.status ?? "null")}: ${combineOutput(result.stdout, result.stderr)}`
    )
  }
  return result.stdout.trim()
}

export const ensureDocker = (): DockerVersions => {
  const docker = checkDockerCommand(
    ["--version"],
    "未安装 Docker 或 docker 不在 PATH 中，请先安装并启动 Docker Desktop",
    "Docker 预检失败"
  )
  const compose = checkDockerCommand(
    ["compose", "version"],
    "未找到 docker compose 命令，需要 Docker Compose v2 插件",
    "Docker Compose v2 不可用"
  )
  return { docker, compose }
}

export interface RunResult {
  readonly exitCode: number | null
  readonly spawnError: Error | undefined
  readonly tail: ReadonlyArray<string>
}

export const runStreaming = (
  command: string,
  args: ReadonlyArray<string>,
  tailLimit: number = DEFAULT_TAIL_LINES
): Promise<RunResult> =>
  new Promise((resolve) => {
    const child = spawn(command, [...args], {
      cwd: repoRoot,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    })
    const tail: string[] = []
    let settled = false
    const finish = (exitCode: number | null, spawnError: Error | undefined): void => {
      if (settled) return
      settled = true
      resolve({ exitCode, spawnError, tail: [...tail] })
    }
    const attach = (stream: NodeJS.ReadableStream | null, sink: NodeJS.WriteStream): void => {
      if (stream === null) return
      let buffer = ""
      const handleLine = (line: string): void => {
        if (line.trim() !== "") {
          tail.push(line)
          if (tail.length > tailLimit) tail.shift()
        }
        sink.write(`${line}\n`)
      }
      stream.setEncoding("utf8")
      stream.on("data", (chunk: string) => {
        buffer += chunk
        const parts = buffer.split(/\r?\n/)
        buffer = parts.pop() ?? ""
        for (const part of parts) handleLine(part)
      })
      stream.on("end", () => {
        if (buffer.length > 0) handleLine(buffer)
        buffer = ""
      })
    }
    attach(child.stdout, process.stdout)
    attach(child.stderr, process.stderr)
    child.on("error", (error) => {
      finish(null, error)
    })
    child.on("close", (code) => {
      finish(code, undefined)
    })
  })

export interface CapturedResult {
  readonly exitCode: number | null
  readonly spawnError: Error | undefined
  readonly stdout: string
  readonly stderr: string
}

const runCaptured = (command: string, args: ReadonlyArray<string>): Promise<CapturedResult> =>
  new Promise((resolve) => {
    const child = spawn(command, [...args], {
      cwd: repoRoot,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    })
    let stdout = ""
    let stderr = ""
    let settled = false
    const finish = (result: CapturedResult): void => {
      if (settled) return
      settled = true
      resolve(result)
    }
    child.stdout?.setEncoding("utf8")
    child.stderr?.setEncoding("utf8")
    child.stdout?.on("data", (chunk: string) => {
      stdout += chunk
    })
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk
    })
    child.on("error", (error) => {
      finish({ exitCode: null, spawnError: error, stdout: "", stderr: "" })
    })
    child.on("close", (code) => {
      finish({ exitCode: code, spawnError: undefined, stdout, stderr })
    })
  })

export const formatTail = (tail: ReadonlyArray<string>): string =>
  tail.length === 0 ? "  (无输出)" : tail.map((line) => `  ${line}`).join("\n")

const describeCapturedFailure = (result: CapturedResult): string | undefined => {
  if (result.spawnError !== undefined) return `无法启动 docker 命令: ${result.spawnError.message}`
  if (result.exitCode !== 0) {
    const detail = combineOutput(result.stdout, result.stderr)
    return `退出码 ${String(result.exitCode ?? "null")}: ${detail}`
  }
  return undefined
}

const formatCapturedOutput = (result: CapturedResult): string => {
  const parts = [result.stdout.trimEnd(), result.stderr.trimEnd()].filter((part) => part.trim() !== "")
  return parts.join("\n")
}

export const printComposeDiagnostics = async (
  prefix: string,
  project: string,
  fallbackTail: ReadonlyArray<string>
): Promise<void> => {
  const ps = await runCaptured("docker", ["compose", "-p", project, "ps", "-a"])
  const psFailure = describeCapturedFailure(ps)
  if (psFailure !== undefined) {
    process.stderr.write(`${prefix} 无法获取 docker compose ps -a 输出: ${psFailure}\n`)
  } else {
    const output = formatCapturedOutput(ps)
    process.stderr.write(`${prefix} docker compose -p ${project} ps -a:\n${output === "" ? "  (无输出)" : output}\n`)
  }
  const logs = await runCaptured("docker", ["compose", "-p", project, "logs", "--tail=60", "--no-color"])
  const logsFailure = describeCapturedFailure(logs)
  if (logsFailure !== undefined) {
    process.stderr.write(`${prefix} 无法获取 docker compose logs 输出: ${logsFailure}\n`)
    process.stderr.write(`${prefix} docker compose up 最后输出:\n${formatTail(fallbackTail)}\n`)
    return
  }
  const logsOutput = formatCapturedOutput(logs)
  if (logsOutput === "") {
    process.stderr.write(`${prefix} docker compose logs 无输出，docker compose up 最后输出:\n${formatTail(fallbackTail)}\n`)
    return
  }
  process.stderr.write(`${prefix} docker compose -p ${project} logs --tail=60:\n${logsOutput}\n`)
}
