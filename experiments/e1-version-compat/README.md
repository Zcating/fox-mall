# E1 版本与生态兼容实验

对应 `docs/adr/0002-version-and-ecosystem.md`。同一组 3 个订单端点（`POST /orders`、`GET /orders/:id`、`GET /tenants/:tenantId/orders`）在 5 个候选栈中的最小真实实现 + 可复现测量。

本目录是独立 Bun 包，不在根 `package.json` 的 `workspaces`（根只包含 `packages/*`）；在根目录跑 `bun install` / `bun run ci` 不会安装或运行本实验。每个变体各自有 `package.json`、`bun.lock`、`node_modules`（`node_modules` 被根 `.gitignore` 的 `experiments/**/node_modules` 忽略，`bun.lock` 提交用于复现）。

## 目录

- `variants/effect-v4-sql/` —— (a) Effect 4.2.2 + `effect/http` + `effect/http-api` + `effect/sql` + `@effect/sql-pg` 4.2.2 + `@effect/platform-bun`（真实 Postgres）
- `variants/effect-v4-drizzle/` —— (b) Effect 4.2.2 + `http-api` + `drizzle-orm` 0.45.4 + `pg` 8.23.1（真实 Postgres）
- `variants/effect-v4-pglite/` —— (c) Effect 4.2.2 + `http-api` + `@effect/sql-pglite` 4.2.2 + `@electric-sql/pglite` 0.6.4（进程内 PGlite）
- `variants/fastify-pg/` —— (d) Fastify 5.12.10 + `pg` 8.23.1 + `@fastify/swagger` 9.10.0（真实 Postgres）
- `variants/effect-v3/` —— (e) Effect 3.22.6 + `@effect/platform` 0.97.4 + `@effect/platform-node` 0.108.5 + `@effect/sql` 0.52.2 + `@effect/sql-pg` 0.53.1 + `@effect/experimental` 0.61.3（真实 Postgres；与 v4 依赖冲突，故单独成包）
- `bench/` —— 基准与证据脚本（无第三方依赖，用 Bun 内置 API）
  - `collect-versions.ts`：`bun pm view` 版本与 peer 核对
  - `count-lines.ts`：生产代码行数统计（`variants/*/src/**/*.ts`，非空非注释行）
  - `run-bench.ts`：起临时 Postgres 容器与各变体服务，做正确性检查、真实 HTTP 延迟、OpenAPI、typed client / 类型生成测量
  - `test-compat.ts`：实测 `vitest` / `@effect/vitest` / `bun test` 兼容性
- 证据输出：`../../docs/adr/evidence/e1-version-compat/`（`registry-versions.txt`、`line-counts.json`、`bench-results.json`、`bench-summary.csv`、`test-compat.json`、`openapi/*.json`、`clients/fastify-openapi.d.ts`、`logs/*.log`）

## 环境前置

- Bun 1.4.5（每个 `package.json` 都有 `"packageManager": "bun@1.4.5"`，在对应目录运行 `bun install` 会切到 1.4.5）
- Node `v26.15.1`（`vitest` 在 Node 上跑；`bun run` 也可执行 `vitest` bin）
- Docker 可用，已缓存镜像 `postgres:16.13-alpine`
- Windows 注意：连接串一律用 `127.0.0.1:<mapped>`，不要用 `localhost`（可能解析到 `::1` 导致 `ECONNRESET`）
- 基准脚本自己用随机映射端口 `docker run -p 127.0.0.1::5432` 启动临时容器 `e1-bench-pg-<pid>`，每个 Postgres 变体一个独立 database，结束时 `docker rm -f` 清理；不占用固定端口 7000/7030/9000/9020/9230，也不动已有容器。脚本只操作自己创建的容器/进程。

## 安装

在 `experiments/e1-version-compat` 下逐个变体安装（5 个独立 `node_modules`）：

```powershell
# PowerShell
Get-ChildItem variants -Directory | ForEach-Object {
  Push-Location $_.FullName
  bun install
  Pop-Location
}
```

```bash
# git-bash
for d in variants/*/; do (cd "$d" && bun install); done
```

本目录根 `package.json` 没有依赖，无需在根执行 `bun install`。

## 一键运行与重跑证据

```powershell
cd experiments/e1-version-compat
bun run all
# 等价于依次执行：
# bun run bench/collect-versions.ts
# bun run bench/count-lines.ts
# bun run bench/run-bench.ts
# bun run bench/test-compat.ts
```

单项运行：

```powershell
bun run bench/collect-versions.ts   # 只刷新 registry-versions.txt
bun run bench/count-lines.ts        # 只刷新 line-counts.json
bun run bench/run-bench.ts          # 只重跑 5 个变体服务 + 基准 + OpenAPI/client
bun run bench/test-compat.ts        # 只重跑测试工具兼容矩阵
```

`run-bench.ts` 每次会覆盖 `docs/adr/evidence/e1-version-compat/` 下的 `bench-results.json`、`bench-summary.csv`、`openapi/*.json`、`clients/fastify-openapi.d.ts`、`logs/<variant>.log`；`test-compat.ts` 覆盖 `test-compat.json` 与 `logs/test-*.log`。预期耗时（视主机并行负载而变）：`run-bench.ts` 约 20–90 秒（含 5 次 Bun 启动、每端点 220 次请求、1 次 `openapi-typescript`），`test-compat.ts` 约 20–60 秒（含一次 `bun x vitest@5.1.2` 探针，首次会解析/下载缓存）。`test-compat.ts` 的 v3 vitest5 探针用 `bun x vitest@5.1.2 run` 临时执行，不改 `variants/effect-v3/package.json` 里 pin 的 `vitest@4.1.12`。

## 单独启动变体

Postgres 类变体（a/b/d/e）：

```powershell
$env:DATABASE_URL = "postgres://e1:e1@127.0.0.1:<mapped-port>/<db>"
$env:HOST = "127.0.0.1"
$env:PORT = "18081"   # 自选空闲端口，避免固定端口
bun run src/main.ts   # 在对应 variants/<variant> 目录下
```

PGlite（c）不需要 `DATABASE_URL`：

```powershell
$env:HOST = "127.0.0.1"; $env:PORT = "18083"
bun run src/main.ts   # 在 variants/effect-v4-pglite 下
```

手动起 Postgres 容器可用（随机映射端口，结束后删除自己创建的容器）：

```powershell
docker run -d --rm --name e1-manual-pg -e POSTGRES_PASSWORD=e1 -e POSTGRES_USER=e1 -e POSTGRES_DB=e1 -p 127.0.0.1::5432 postgres:16.13-alpine
docker port e1-manual-pg 5432/tcp
# 等日志出现两次 "database system is ready to accept connections" 后再连接
docker rm -f e1-manual-pg
```

## 测试兼容性注意事项

- v4 变体：`@effect/vitest@4.2.2` + `vitest@5.1.2`，在变体目录 `bun run test` 通过。
- v3 变体：`@effect/vitest@0.30.1` peer 要求 `vitest ^3.2.0 || ^4.0.0`，固定 `vitest@4.1.12`，`bun run test` 通过；用 vitest 5.1.2 会报错（见 `test-compat.json`）。
- `bun test` 不能直接运行 `@effect/vitest` 风格测试（实测 `Export named 'assert' not found`）；`fastify-pg` 的 `test/bun.test.ts` 用 `bun:test` 可跑。
- 详细原始输出：`docs/adr/evidence/e1-version-compat/test-compat.json` 与 `logs/test-*.log`。

## 清理检查

`run-bench.ts` 在 `finally` 中删除它启动的容器；如异常中断，可检查并只删除自己的容器：

```powershell
docker ps --filter "name=e1-" --format "{{.Names}}"
```
