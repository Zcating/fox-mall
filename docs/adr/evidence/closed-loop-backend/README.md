# W4 PGlite 本地开发冒烟证据（closed-loop-backend）

> **历史归档说明**：本目录是 W4（2026-12-24）的历史验收归档，原始输出仍包含旧凭据（`platform-admin@foxmall.test` / `platform-admin-pass` 等）。这些**不是**当前凭据，也不应再使用；当前账号见根 `README.md`「演示/测试账号」与 `docs/runbook.md`。原始输出文件保持原样，不做改写。

- 日期：2026-12-24
- 环境：Windows，Bun 1.4.5，Node 26.15.1；未设置 `DATABASE_URL`/`APP_DATABASE_URL`，`DB_DRIVER=pglite`，`PORT=8010`；`PGLITE_DATA_DIR` 使用默认值（`packages/effect-ts/.data/pglite`，相对 `packages/effect-ts` cwd 解析，已加入 `.gitignore`）。
- 相关 ADR：`docs/adr/0009-closed-loop.md`（对 ADR-0003 的追加修订）、`docs/adr/0006-ledger.md`、`docs/runbook.md` 第 0/7.1/7.2/8 节。

## 执行步骤与结果

| 步骤 | 命令 | 结果 | 原始输出 |
|---|---|---|---|
| 1 | `bun run --cwd packages/effect-ts seed`（首次，空 `PGLITE_DATA_DIR` 上在先前 `dev` 已应用 0001–0003 迁移） | exit 0；`seed: platform tenant + admin + support + 4 settings ready (migrations applied: 0)` | `pglite-seed-run1.txt` |
| 2 | 重复 `seed` | exit 0；同输出（幂等，无重复/覆盖） | `pglite-seed-run2.txt` |
| 3 | `bun run --cwd packages/effect-ts dev`（后台，日志重定向） | 日志 `database: pglite at …\.data\pglite`、`Listening on http://0.0.0.0:8010`、`outbox relay started` | `pglite-dev-server-raw.txt` / `pglite-dev-run1.txt` |
| 4 | `bun C:\...\pglite-smoke.ts first`（对 `http://127.0.0.1:8010`） | exit 0；`/health/ready` 200 `{"status":"ready","database":true}`；`/health/live` 200；`/storefront/home` 200（categories=1）；`/storefront/categories` 返回默认两级类目 `cat-general → cat-general-default`；`/storefront/products` 200 total=0；平台管理员 `/auth/login` 200、`/platform/merchants`/`/platform/finance/settlements`/`/platform/categories` 200；`POST /storefront/auth/register` 200（`tenantId:"platform"`、`roles:["customer"]`）；`POST /storefront/auth/login` 200；`GET /auth/me` 200；`POST /storefront/addresses` 200；`GET /storefront/cart` 200（`groups:[]`）；`GET /storefront/orders` 200（`orders:[]`） | `pglite-smoke-first.txt` |
| 5 | 停止进程后以同一 `PGLITE_DATA_DIR` 重启 `dev` | 进程正常启动，`Listening on …:8010`；日志见右 | `pglite-dev-run2.txt` |
| 6 | `bun C:\...\pglite-smoke.ts after-restart` | exit 0；同一消费者 `/storefront/auth/login` 200、`/auth/me` 返回相同 userId；`GET /storefront/addresses` 返回步骤 4 创建的地址（`addressCount=1`）→ 重启后数据持久化；`/health/ready` 200 | `pglite-smoke-after-restart.txt` |

## 冒烟中发现并修复的问题

1. **PGlite 父目录不存在导致连接失败**：首次空环境启动 `dev` 报 `Failed to connect` / `ENOENT: no such file or directory, mkdir '...\packages\effect-ts\.data\pglite'`（`@electric-sql/pglite` 不会递归创建父目录）。已在 `packages/effect-ts/src/infra/db/Database.ts` 增加 `pgliteClientLayer(dataDir)`（创建 `dirname(dataDir)` 后再建客户端），并在 `main.ts`、`infra/db/migrate.ts`、`scripts/seed.ts` 与 `makePgliteDbsLive` 统一使用。
2. **消费者注册未落到平台租户**：`POST /storefront/auth/register` 原先复用 `/auth/register-customer` 的商户租户解析，无 `x-tenant` 头时返回 400 `tenant could not be resolved from the request`。新增 `AuthService.registerStorefrontCustomer`（注册到 `tenant_id='platform'`、角色 `customer`，审计/校验/重名冲突同原逻辑），`StorefrontHandlers` 的 `register` 改用它；旧 `/auth/register-customer` 与 `registerCustomer` 保持商户租户行为不变（`test/identity.test.ts` 覆盖）。

## 说明与边界

- `dev` 启动只自动重放迁移并启动 HTTP + outbox relay，**不会自动 seed**；空库首次需先运行一次 `seed`（再 `dev`），否则平台管理员登录 401。
- PGlite 为单连接、超级用户运行：`seed`、`migrate`、`dev` 不能同时占用同一 `PGLITE_DATA_DIR`；RLS 策略不强制生效，租户隔离依赖应用层 `TenantTx` + 显式 `tenant_id` 过滤与越权测试；并发语义与真 Postgres 不同（见 ADR-0009）。
- 重置本地数据：停止 `dev` 进程，删除 `packages/effect-ts/.data/pglite`，重新 `seed` + `dev`。不要删除其它目录；`.data/` 已被 `.gitignore` 忽略。
- 真 Postgres 路径（`DATABASE_URL` + `APP_DATABASE_URL` 双连接 + RLS）保持不变；其验收证据见 `docs/adr/evidence/phase1/`（含 `closed-loop` 脚本）。
