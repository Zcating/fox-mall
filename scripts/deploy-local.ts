import {
  ensureDocker,
  parseDotEnv,
  printComposeDiagnostics,
  repoRoot,
  resolvePorts,
  resolveProjectName,
  runStreaming,
  type DeployPorts
} from "./deploy-compose.ts"

const PREFIX = "[deploy]"
const HTTP_READY_TIMEOUT_MS = 180_000
const HTTP_POLL_INTERVAL_MS = 500
const HTTP_PROBE_TIMEOUT_MS = 3000
const PROGRESS_INTERVAL_MS = 5000

const usage = `用法: bun run deploy:local -- [选项]
       bun run scripts/deploy-local.ts [选项]

启动 fox-mall 本地 Docker Compose 栈（Postgres 16.13 + API 迁移/seed/main + 运营端/商户端/消费者商城），
等待容器健康检查与 HTTP 服务就绪后，输出访问地址与演示账号。

选项:
  --no-build   跳过镜像构建（使用已有镜像）
  --help       显示本帮助并退出

环境变量（优先级: 非空环境变量 > 仓库根目录 .env > 默认值）:
  FOX_COMPOSE_PROJECT    Compose 项目名，默认 fox-mall
  FOX_POSTGRES_PORT      Postgres 映射端口，默认 8000
  FOX_API_PORT           API 映射端口，默认 8010
  FOX_OPERATOR_PORT      运营端映射端口，默认 8011
  FOX_TENANT_PORT        商户端映射端口，默认 8012
  FOX_STOREFRONT_PORT    消费者商城映射端口，默认 8013

说明:
  数据卷 <project>_foxmall_pgdata 持久化，重复执行不会重置或删除数据；脚本从不使用 down -v。
  停止（保留数据卷）: bun run deploy:local:stop
`

interface DeployArgs {
  readonly help: boolean
  readonly noBuild: boolean
}

const parseArgs = (argv: ReadonlyArray<string>): DeployArgs => {
  let help = false
  let noBuild = false
  for (const arg of argv) {
    if (arg === "--help") {
      help = true
      continue
    }
    if (arg === "--no-build") {
      noBuild = true
      continue
    }
    throw new Error(`未知参数: ${arg}（支持 --help、--no-build，使用 --help 查看用法）`)
  }
  return { help, noBuild }
}

interface ProbeResult {
  readonly ok: boolean
  readonly detail: string
}

interface ReadyTarget {
  readonly name: string
  readonly url: string
  readonly probe: () => Promise<ProbeResult>
  ready: boolean
  lastDetail: string
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

const isApiReadyBody = (value: unknown): boolean => {
  if (typeof value !== "object" || value === null) return false
  if (!("status" in value) || !("database" in value)) return false
  return value.status === "ready" && value.database === true
}

const probeApiReady = async (port: number): Promise<ProbeResult> => {
  const url = `http://127.0.0.1:${port}/health/ready`
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(HTTP_PROBE_TIMEOUT_MS) })
    const text = await response.text()
    if (response.status !== 200) {
      return { ok: false, detail: `HTTP ${response.status}: ${text.slice(0, 200)}` }
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      return { ok: false, detail: `响应不是有效 JSON: ${text.slice(0, 200)}` }
    }
    if (!isApiReadyBody(parsed)) {
      return { ok: false, detail: `响应未满足 status="ready" 且 database=true: ${text.slice(0, 200)}` }
    }
    return { ok: true, detail: "HTTP 200 ready" }
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) }
  }
}

const probeFrontend = async (url: string): Promise<ProbeResult> => {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(HTTP_PROBE_TIMEOUT_MS) })
    await response.arrayBuffer()
    if (response.status === 200) return { ok: true, detail: "HTTP 200" }
    return { ok: false, detail: `HTTP ${response.status}` }
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) }
  }
}

const createTargets = (ports: DeployPorts): ReadyTarget[] => {
  const apiUrl = `http://127.0.0.1:${ports.api}/health/ready`
  const operatorUrl = `http://127.0.0.1:${ports.operator}/`
  const tenantUrl = `http://127.0.0.1:${ports.tenant}/`
  const storefrontUrl = `http://127.0.0.1:${ports.storefront}/`
  return [
    {
      name: "API",
      url: apiUrl,
      probe: () => probeApiReady(ports.api),
      ready: false,
      lastDetail: "尚未检查"
    },
    {
      name: "运营端",
      url: operatorUrl,
      probe: () => probeFrontend(operatorUrl),
      ready: false,
      lastDetail: "尚未检查"
    },
    {
      name: "商户端",
      url: tenantUrl,
      probe: () => probeFrontend(tenantUrl),
      ready: false,
      lastDetail: "尚未检查"
    },
    {
      name: "消费者商城",
      url: storefrontUrl,
      probe: () => probeFrontend(storefrontUrl),
      ready: false,
      lastDetail: "尚未检查"
    }
  ]
}

const waitForTargets = async (targets: ReadonlyArray<ReadyTarget>): Promise<boolean> => {
  const startedAt = Date.now()
  const deadline = startedAt + HTTP_READY_TIMEOUT_MS
  let lastProgressAt = startedAt
  while (Date.now() < deadline) {
    await Promise.all(
      targets.map(async (target) => {
        if (target.ready) return
        const result = await target.probe()
        target.lastDetail = result.detail
        if (result.ok) {
          target.ready = true
          process.stdout.write(`${PREFIX} ${target.name} 已就绪: ${target.url}\n`)
        }
      })
    )
    if (targets.every((target) => target.ready)) return true
    const now = Date.now()
    if (now - lastProgressAt >= PROGRESS_INTERVAL_MS) {
      lastProgressAt = now
      const elapsedSeconds = Math.round((now - startedAt) / 1000)
      const pending = targets
        .filter((target) => !target.ready)
        .map((target) => `${target.name}（${target.lastDetail}）`)
        .join("，")
      process.stdout.write(`${PREFIX} 等待 HTTP 服务就绪 ${elapsedSeconds}s，未就绪: ${pending}\n`)
    }
    const remaining = deadline - now
    if (remaining <= 0) break
    await sleep(Math.min(HTTP_POLL_INTERVAL_MS, remaining))
  }
  return targets.every((target) => target.ready)
}

const printBanner = (project: string, ports: DeployPorts): void => {
  const volume = `${project}_foxmall_pgdata`
  const lines = [
    "",
    "============================================================",
    " fox-mall 本地 Docker Compose 栈已就绪",
    "============================================================",
    ` Compose 项目: ${project}`,
    ` 运营端:       http://127.0.0.1:${ports.operator}`,
    ` 商户端:       http://127.0.0.1:${ports.tenant}`,
    ` 消费者商城:   http://127.0.0.1:${ports.storefront}`,
    ` API:          http://127.0.0.1:${ports.api}（health ready）`,
    ` Postgres:     127.0.0.1:${ports.postgres}`,
    "",
    " 演示账号:",
    "  平台管理员  admin@fox.dev / Abcd1234（运营端登录）",
    "  平台客服    platform-support@foxmall.test / Abcd1234（运营端只读）",
    "  测试商户管理员 13900000000 / Abcd1234（商户端登录，商户 test-merchant）",
    "  测试消费者  13800000000 / Abcd1234（商城登录）",
    "  商户也可通过 商户端 /apply 提交入驻申请 → 运营端 /onboarding 审核通过后登录",
    "  消费者也可在 商城 /register 自助注册（角色 customer）",
    "",
    ` 数据卷: ${volume} 持久化，重复执行 bun run deploy:local 不会重置/删除数据（脚本从不使用 down -v）。`,
    " 停止（保留数据卷）: bun run deploy:local:stop",
    "============================================================",
    ""
  ]
  process.stdout.write(`${lines.join("\n")}\n`)
}

const run = async (args: DeployArgs): Promise<number> => {
  const fileEnv = parseDotEnv(repoRoot)
  const project = resolveProjectName(fileEnv)
  const ports = resolvePorts(fileEnv)

  const versions = ensureDocker()
  process.stdout.write(`${PREFIX} ${versions.docker}\n`)
  process.stdout.write(`${PREFIX} ${versions.compose}\n`)
  process.stdout.write(`${PREFIX} Compose 项目: ${project}\n`)
  process.stdout.write(
    `${PREFIX} 端口: Postgres ${ports.postgres}，API ${ports.api}，运营端 ${ports.operator}，商户端 ${ports.tenant}，消费者商城 ${ports.storefront}\n`
  )

  const upArgs = [
    "compose",
    "-p",
    project,
    "up",
    "-d",
    args.noBuild ? "--no-build" : "--build",
    "--wait",
    "--wait-timeout",
    "300"
  ]
  process.stdout.write(`${PREFIX} 执行: docker ${upArgs.join(" ")}\n`)
  process.stdout.write(`${PREFIX} 正在启动容器并等待健康检查（首次构建可能较久）...\n`)

  const up = await runStreaming("docker", upArgs)
  if (up.spawnError !== undefined) {
    process.stderr.write(`${PREFIX} 无法启动 docker 命令: ${up.spawnError.message}\n`)
    return 1
  }
  if (up.exitCode !== 0) {
    process.stderr.write(`${PREFIX} docker compose up 失败 (exit code ${String(up.exitCode ?? "null")})\n`)
    await printComposeDiagnostics(PREFIX, project, up.tail)
    return 1
  }

  process.stdout.write(`${PREFIX} 容器已启动并通过健康检查，等待 HTTP 服务就绪（最多 ${HTTP_READY_TIMEOUT_MS / 1000}s）...\n`)
  const targets = createTargets(ports)
  const ready = await waitForTargets(targets)
  if (!ready) {
    process.stderr.write(`${PREFIX} 等待 HTTP 服务就绪超时（${HTTP_READY_TIMEOUT_MS / 1000}s），以下目标未就绪:\n`)
    for (const target of targets) {
      if (target.ready) continue
      process.stderr.write(`  - ${target.name} ${target.url}: ${target.lastDetail}\n`)
    }
    await printComposeDiagnostics(PREFIX, project, up.tail)
    return 1
  }

  printBanner(project, ports)
  return 0
}

const main = async (): Promise<number> => {
  let args: DeployArgs
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (error) {
    process.stderr.write(`${PREFIX} ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
  if (args.help) {
    process.stdout.write(`${usage}\n`)
    return 0
  }
  try {
    return await run(args)
  } catch (error) {
    process.stderr.write(`${PREFIX} ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

process.exitCode = await main()
