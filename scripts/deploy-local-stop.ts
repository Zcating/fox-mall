import {
  ensureDocker,
  formatTail,
  parseDotEnv,
  repoRoot,
  resolveProjectName,
  runStreaming
} from "./deploy-compose.ts"

const PREFIX = "[deploy:stop]"

const usage = `用法: bun run deploy:local:stop
       bun run scripts/deploy-local-stop.ts

停止 fox-mall 本地 Docker Compose 栈（执行 docker compose -p <project> down）。
不会删除数据卷 <project>_foxmall_pgdata，也不使用 down -v。

选项:
  --help   显示本帮助并退出

环境变量（优先级: 非空环境变量 > 仓库根目录 .env > 默认值）:
  FOX_COMPOSE_PROJECT    Compose 项目名，默认 fox-mall

重新启动（数据保留）: bun run deploy:local
`

interface StopArgs {
  readonly help: boolean
}

const parseArgs = (argv: ReadonlyArray<string>): StopArgs => {
  let help = false
  for (const arg of argv) {
    if (arg === "--help") {
      help = true
      continue
    }
    throw new Error(`未知参数: ${arg}（支持 --help，使用 --help 查看用法）`)
  }
  return { help }
}

const printBanner = (project: string): void => {
  const volume = `${project}_foxmall_pgdata`
  const lines = [
    "",
    "============================================================",
    " fox-mall 本地 Docker Compose 栈已停止",
    "============================================================",
    ` Compose 项目: ${project}`,
    ` 容器与网络已停止并移除，数据卷 ${volume} 已保留（未删除）。`,
    " 重新启动（数据保留）: bun run deploy:local",
    "============================================================",
    ""
  ]
  process.stdout.write(`${lines.join("\n")}\n`)
}

const run = async (): Promise<number> => {
  const fileEnv = parseDotEnv(repoRoot)
  const project = resolveProjectName(fileEnv)

  const versions = ensureDocker()
  process.stdout.write(`${PREFIX} ${versions.docker}\n`)
  process.stdout.write(`${PREFIX} ${versions.compose}\n`)
  process.stdout.write(`${PREFIX} Compose 项目: ${project}\n`)

  const downArgs = ["compose", "-p", project, "down"]
  process.stdout.write(`${PREFIX} 执行: docker ${downArgs.join(" ")}\n`)
  process.stdout.write(`${PREFIX} 正在停止并移除容器（保留数据卷）...\n`)

  const down = await runStreaming("docker", downArgs)
  if (down.spawnError !== undefined) {
    process.stderr.write(`${PREFIX} 无法启动 docker 命令: ${down.spawnError.message}\n`)
    return 1
  }
  if (down.exitCode !== 0) {
    process.stderr.write(`${PREFIX} docker compose down 失败 (exit code ${String(down.exitCode ?? "null")})\n`)
    process.stderr.write(`${PREFIX} 最后输出:\n${formatTail(down.tail)}\n`)
    return 1
  }

  printBanner(project)
  return 0
}

const main = async (): Promise<number> => {
  let args: StopArgs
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
    return await run()
  } catch (error) {
    process.stderr.write(`${PREFIX} ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

process.exitCode = await main()
