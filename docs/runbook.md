# fox-mall 运行手册（Phase 1 + 前端 / 本地部署）

本手册面向本地开发、演示与黑盒验收；生产部署形态（云 / K8s / 托管 Postgres）仍待 owner 决定（见 `docs/choices-for-owner.md`）。

## 0. 本地一键部署（空环境可重现）

前置：Docker（Compose v2）、Bun `1.4.5`、Node `26.15.1`。本仓宿主端口固定占用 80xx 且只绑定 `127.0.0.1`，不碰其它仓端口：

| 服务 | 宿主端口 | 说明 |
|---|---|---|
| postgres | `8000` | `postgres:16.13-alpine`，卷 `fox-mall_foxmall_pgdata` |
| api | `8010` | 容器入口自动执行 迁移 → seed → 启动 HTTP（含 outbox relay） |
| operator（运营端） | `8011` | nginx 静态站 + `/api/` 反向代理到 `api:8080` |
| tenant（商户端） | `8012` | nginx 静态站 + `/api/` 反向代理到 `api:8080` |

```bash
# 可选：复制 .env 覆盖端口/密钥；不复制时使用默认值（见 .env.example）
docker compose up -d --build --wait
curl http://127.0.0.1:8010/health/ready      # {"status":"ready","database":true}
curl http://127.0.0.1:8012/api/health/ready  # 经前端 nginx 代理同样可达
```

- 商户端：<http://127.0.0.1:8012>（`/login`、`/apply` 入驻申请、`/products`、`/orders`）
- 运营端：<http://127.0.0.1:8011>（`/login`、`/onboarding`、`/merchants`、`/products`、`/reconciliation`）
- 演示账号：平台管理员 `platform-admin@foxmall.test` / `platform-admin-pass`；平台客服 `platform-support@foxmall.test` / `platform-support-pass`；商户管理员通过 `/apply` 入驻申请并由平台审核后开通。
- 空卷首次启动约 20–40 秒（等待 postgres healthy → api 健康检查 → 两个前端就绪）。
- 浏览器不直接跨域访问 8010：前端统一请求同源 `/api/*`，由 nginx 去掉 `/api` 前缀反代到后端，因此无需后端 CORS。

### 重置本地数据

```bash
docker compose down                                     # 停服务，保留数据卷
docker volume rm fox-mall_foxmall_pgdata                # 仅重置本仓卷；下次 up 会重新迁移 + seed
docker compose up -d --wait --build
```

> `docker compose down -v` 会删除本 compose 项目（`name: fox-mall`）下的卷 `fox-mall_foxmall_pgdata`，等价但波及整个项目；若同机还有共享卷或其它项目复用该卷名，请勿使用 `down -v`，改用上面显式 `docker volume rm` 并先 `docker volume ls` 确认卷名。不要删除其它仓的卷。

### 本地开发（不经 nginx）

```bash
bun install
docker compose up -d postgres api      # 后端 8010
bun run dev:tenant                     # Vite 8012，/api 代理到 127.0.0.1:8010
bun run dev:operator                   # Vite 8011，/api 代理到 127.0.0.1:8010
```

如果 compose 的前端容器已占用 8011/8012，先 `docker compose stop web-tenant web-operator`。改后端代码后重建：`docker compose up -d --build api`。

## 1. 环境变量

见仓库根 `.env.example`。`packages/effect-ts` 启动与脚本读取以下变量：

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` / `HOST` | `8080` / `0.0.0.0`（compose 容器内 `8080`；宿主映射 `8010`） | HTTP 监听地址 |
| `DATABASE_URL` | 无（必填） | owner / 迁移 / 超级用户连接串；启动时在此连接上重放迁移 |
| `APP_DATABASE_URL` | 回退到 `DATABASE_URL` | 应用连接串，应使用非超级用户角色 `app_user`（受 RLS 约束） |
| `PAYMENT_PROVIDER` | `mock` | 仅支持 `mock`；其他值启动报错 |
| `PAYMENT_WEBHOOK_SECRET` | `mock-webhook-secret` | mock 渠道回调 HMAC-SHA256 签名密钥 |
| `MERCHANT_OF_RECORD` | `platform` | MoR 占位，当前仅 `platform` 走通全链路 |
| `SESSION_SECRET` | `dev-session-secret-change-me` | 会话令牌 HMAC 密钥 |
| `SESSION_TTL_SECONDS` | `86400` | 会话令牌有效期 |
| `OUTBOX_POLL_MS` | `50` | outbox 后台投递轮询间隔（最小值 5ms） |
| `LOG_FORMAT` | `json` | `json` 结构化日志；`pretty` 供本地阅读 |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | 空（关闭） | 设置后导出 OTLP traces |

## 2. 数据库与角色

- 迁移在 `DATABASE_URL`（owner/超级用户）上执行：`bun run --cwd packages/effect-ts migrate`。
- 迁移 `0002_phase1_schema` 创建非超级用户 `app_user`（`LOGIN PASSWORD 'app_user' NOSUPERUSER NOBYPASSRLS`），对 30 张租户表启用 `ENABLE` + `FORCE ROW LEVEL SECURITY`，策略为 `tenant_id = current_setting('app.tenant_id', true)`；同时授予 `app_user` 表级与序列级权限。
- 应用请求走 `APP_DATABASE_URL`：每个租户请求在事务内执行 `SELECT set_config('app.tenant_id', $tenantId, true)`，事务结束自动失效；未设置租户上下文时 RLS 拒绝访问租户表。
- 平台级操作（入驻审核、配置、对账、导出）走 `DATABASE_URL` 的平台连接，绕过 RLS 但经 `authorize` + 审计留痕。
- **全局表（无 `tenant_id`、不启用 RLS）**：`tenants`、`platform_settings`、`app_meta`、`effect_sql_migrations`。迁移 `0002` 创建的全部其它业务表均为租户表，含 `tenant_id` 列与 `*_tenant_idx` 索引。守卫测试 `test/schema-rls.test.ts` 校验该清单与迁移一致。
- PGlite 测试以超级用户运行，不触发 RLS；RLS 由真 Postgres 测试与验收脚本（应用连接 `app_user`）验证。

本地 Postgres 示例（随机宿主端口，避免与其它项目冲突）：

```bash
docker run --rm -d --name fox-mall-pg -p 127.0.0.1::5432 \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=fox_mall postgres:16.13-alpine
docker port fox-mall-pg 5432/tcp
export DATABASE_URL=postgres://postgres:postgres@127.0.0.1:<port>/fox_mall
export APP_DATABASE_URL=postgres://app_user:app_user@127.0.0.1:<port>/fox_mall
bun run --cwd packages/effect-ts migrate
```

## 3. 启动、健康检查与停机

```bash
bun run --cwd packages/effect-ts dev
curl http://127.0.0.1:8080/health/live
curl http://127.0.0.1:8080/health/ready
```

- `/health/live`：进程存活。
- `/health/ready`：数据库可达且迁移已应用；不可用返回 503。
- 优雅停机：`Layer.launch` + `gracefulShutdownTimeout=10s`，停止接收新请求并等待在途请求结束；outbox relay 的 finalizer 记录 `outbox relay stopped`。
- 日志为 JSON（`tenant_id` / `order_id` / `request_id` 通过 `Effect.annotateLogs` 注入）；设置 `OTEL_EXPORTER_OTLP_ENDPOINT` 后导出 OTel span。

## 4. 迁移与回滚

- 迁移文件 `packages/effect-ts/migrations/<id>_<name>.ts` 默认导出 `Effect`，由 `@effect/sql` 迁移器按 id 递增执行；重放幂等（已应用 id 跳过）。
- 新增迁移只追加新文件，不改已应用迁移。回滚按数据库备份恢复或编写前向修复迁移（Phase 1 不提供 down 迁移）。
- 启动时自动重放未应用迁移；生产环境建议在发布步骤单独执行 `migrate` 并确认 `effect_sql_migrations` 记录。
- 回滚应用版本时，数据库保持前向兼容：新表/列仅追加，不删除旧列。

## 5. Outbox 投递、死信与重放

- 业务写与 `outbox_events` 同事务提交；后台 `OutboxRelayLive` 每 `OUTBOX_POLL_MS` 扫描活跃商户并调用 `OutboxService.processDue(tenantId)`。
- 认领使用 `FOR UPDATE SKIP LOCKED` + `lease_until_ms`（30s 租约，崩溃后自动恢复）；退避 `[100, 200, 400, 800, 1600]ms`；达到 `maxAttempts=5` 后进入 `dead_letter`。
- 消费者 `shipment` 以 `processed_events` 去重，事件 `order.paid:<orderId>` 创建发货单并推进订单 `paid → fulfilling`。
- 手工排查/重放（平台管理员）：
  - `GET /platform/outbox?status=dead_letter&tenantId=<tenant>` 查看死信；
  - `POST /platform/outbox/:id/redrive` 将死信重置为 `pending`（`attempts=0`），下一轮 relay 重新投递。
- 商户可查看本租户事件：`GET /outbox?status=...`。

## 6. 支付回调与模拟

- mock 渠道回调：`POST /payments/webhook`，请求头 `x-signature` 为 `HMAC-SHA256(PAYMENT_WEBHOOK_SECRET, canonicalCallbackJson(payload))` 的 hex。
- 验签在任何数据库访问之前；服务端缓冲乱序事件（`payment.created` / `payment.paid` / `payment.captured`）并按顺序级联，重复 `eventId` 返回 `duplicate`，同一 `idempotencyKey` 不同 `eventId` 返回幂等冲突，过期事件返回 `stale_ignored`。
- 演示/联调时用 `POST /payments/mock/channel/confirm` 让 mock 渠道推进状态（仅 `PAYMENT_PROVIDER=mock`）。

## 7. 对账与异常处理

- 平台管理员触发日终对账：`POST /platform/reconciliation/run` `{ "date": "YYYY-MM-DD" }`，对每个活跃商户按业务日 [00:00, 次日 00:00) UTC 比较渠道流水、账本、订单净额；同日重跑返回已有记录（幂等）。
- 差异进入异常队列，通过 `GET /platform/reconciliation/runs/:runId` 查看 `exceptions`（kind / 金额 / 明细）与结算预览 `settlement`。
- 验收与测试构造“渠道多记一笔/金额不一致”场景验证异常可被检出；处理流程：核对渠道流水 → 补记/冲正账本调整分录（保持借贷平衡）→ 下个业务日重跑对账。异常处理本身为人工/后续工单流程，Phase 1 不提供自动冲正接口。
- 导出：平台 `GET /platform/tenants/:tenantId/export?from=<ms>&to=<ms>`；商户 `GET /export?from=<ms>&to=<ms>`（仅本租户）。

## 8. 脚本与门禁

| 命令（根目录） | 说明 |
|---|---|
| `bun run ci` | typecheck（后端 + 三个前端包 + e2e）→ lint → 前端 build → 单元/集成测试（PGlite + 真 Postgres）→ 验收脚本 |
| `bun run test` | 仅 vitest / bun test（含 `test/migrations.postgres.test.ts`，需 Docker；前端纯函数测试） |
| `bun run build:web` | 构建 `packages/web-tenant`、`packages/web-operator`（`dist/`） |
| `bun run gen:client` | 由 `docs/openapi.json` 生成 `packages/web-core/src/api/schema.d.ts`（`openapi-typescript`，需 web-core 内 TS 5.9.3 供生成器使用） |
| `bun run verify:openapi` | 重新生成 OpenAPI 与前端类型客户端并 `git diff --exit-code`（CI 防漂移） |
| `bun run dev:tenant` / `bun run dev:operator` | 前端本地 Vite 开发（8012 / 8011，`/api` 代理到 `VITE_API_PROXY_TARGET`，默认 `http://127.0.0.1:8010`） |
| `bun run e2e:blackbox` | 对已部署本地栈（compose）跑 Playwright 黑盒测试；证据写入 `docs/adr/evidence/blackbox/` |
| `bun run seed`（或 `bun run --cwd packages/effect-ts seed`） | 对 `DATABASE_URL` 先重放迁移，再幂等写入平台租户、平台管理员/客服 mock IdP 身份（密码 sha256）与默认 `platform_settings`（不覆盖已有修改） |
| `bun run demo`（或 `bun run --cwd packages/effect-ts demo`） | 5 分钟演示：默认起随机端口 `postgres:16.13-alpine` 容器，seed 后启动真实服务，通过真实 HTTP 全链路演示；已设置 `DATABASE_URL` 时使用外部库 |
| `bun run openapi`（或 `bun run --cwd packages/effect-ts openapi`） | 重新生成 `docs/openapi.json` |
| `bun run acceptance` | 依次运行 `scripts/acceptance/` 全部验收并归档证据 |

验收证据归档在 `docs/adr/evidence/phase1/`：每个脚本独立运行，输出可读摘要与最后一行 `ACCEPTANCE_RESULT <name> <json>`，并写入 `<name>.json`；`scripts/acceptance/run-all.ts` 额外保存每个脚本原始 stdout/stderr 到 `<name>.txt` 以及 `summary.json` / `summary.md`；demo 原始输出保存为 `demo.txt`。

## 9. 故障排查

- compose 端口被占用：改 `.env` 的 `FOX_API_PORT` / `FOX_OPERATOR_PORT` / `FOX_TENANT_PORT` / `FOX_POSTGRES_PORT`（或 `.env.example` 对应默认值），重新 `docker compose up -d`；e2e 可用 `E2E_API_URL` / `E2E_TENANT_URL` / `E2E_OPERATOR_URL` 指向改后的地址。
- `api` 容器不 healthy：`docker compose logs api`。入口依次执行 `src/infra/db/migrate.ts` → `scripts/seed.ts` → `src/main.ts`；常见原因是 postgres 尚未 ready、`DATABASE_URL`/`APP_DATABASE_URL` 写错、或 `MERCHANT_OF_RECORD` 非法。
- 前端打开但 `/api/*` 502：`api` 容器未 healthy 或 nginx 反代目标不是 `api:8080`（compose 网络内服务名）。`curl http://127.0.0.1:8010/health/ready` 与 `docker compose logs web-tenant web-operator` 定位。
- 前端构建找不到 `tw-animate-css` / `@fontsource-variable/geist`：执行 `bun install`（两个前端各自声明了这两个依赖；Bun 隔离 node_modules 不会把 web-core 的依赖借给应用）。
- e2e 报浏览器缺失：`bunx playwright install chromium`；截图/报告/下载文件位于 `docs/adr/evidence/blackbox/`（`screenshots/`、`html-report/`、`playwright-report.json`、`export/`）。若环境无法下载对应 Chromium 版本，可设置 `E2E_CHROMIUM_EXECUTABLE=<本机 chrome.exe 绝对路径>` 复用已有 Chromium（`playwright.config.ts` 仅在设置该变量时传 `launchOptions.executablePath`）。
- 黑盒数据残留：e2e 每次使用随机后缀创建商户/商品/消费者，可重复运行；需要干净数据时按第 0 节重置卷。

- `/health/ready` 503：检查 `DATABASE_URL`、Postgres 容器端口映射（用 `127.0.0.1` 而非 `localhost`，避免 Windows 解析到 `::1`）。
- 租户请求全部 403/空结果：确认 `APP_DATABASE_URL` 指向 `app_user` 且事务内已 `set_config('app.tenant_id', ..., true)`；PGlite 下 RLS 不生效属预期。
- 回调 401：核对 `PAYMENT_WEBHOOK_SECRET` 与签名原文（canonical JSON）。
- outbox 长期 `pending`：确认 relay 已启动（日志 `outbox relay started`）、`OUTBOX_POLL_MS` 未过大、消费者未持续失败进入死信。
- 对账出现异常：先看 `GET /platform/reconciliation/runs/:runId` 的 `exceptions[].detail`（渠道与账本/订单净额差异）。
