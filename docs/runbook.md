# fox-mall 运行手册（Phase 1 + 前端 / 本地 PGlite 开发栈 / W7 Compose 部署 + W4 闭环后端）

本手册面向本地开发、演示与黑盒验收；生产部署形态（云 / K8s / 托管 Postgres）仍待 owner 决定（见 `docs/choices-for-owner.md`）。

## 0. 本地运行形态（PGlite 开发栈 / Postgres Compose 部署 / 黑盒）

### 0.1 一键本地开发栈 `bun run dev`（W6，推荐）

从空数据一条命令拉起完整本地栈（无需 Docker/Postgres）：PGlite 迁移+seed → 后端 API（8010）→ 运营端（8011）/ 商户端（8012）/ 消费者商城（8013）三端 Vite。

```bash
bun install
bun run dev        # 预检端口 → seed/migrate 子进程 → API + 三 Vite → 探活 → 打印横幅；Ctrl+C 关闭
```

| 项 | 说明 |
|---|---|
| 端口 | 默认 API `127.0.0.1:8010`、运营端 8011、商户端 8012、商城 8013；可用 `FOX_API_PORT`（回退 `PORT`）、`FOX_OPERATOR_PORT`、`FOX_TENANT_PORT`、`FOX_STOREFRONT_PORT` 覆盖（见 0.3）；启动前探测 `127.0.0.1`/`::1` 占用，占用则报错退出 1 |
| 数据目录 | `PGLITE_DATA_DIR`，默认 `<repo>/.data/pglite`（gitignore；相对路径按仓库根解析）；后端子进程强制 `DB_DRIVER=pglite`、移除 `DATABASE_URL`/`APP_DATABASE_URL`、`HOST=127.0.0.1` |
| 启动顺序 | 先以独立子进程运行 `packages/effect-ts/scripts/seed.ts`（迁移 + 幂等 seed，输出 `seed: platform tenant + test merchant tenant + 4 accounts + qualification + shop profile + 4 settings ready (migrations applied: 3)`），完成后再起 API 与三端 Vite（`VITE_API_PROXY_TARGET=http://127.0.0.1:8010`） |
| 就绪判断 | 轮询 API `/health/ready` = 200 `{"status":"ready","database":true}` 与 `http://localhost:8011|8012|8013/` = 200；120s 超时 |
| 日志前缀 | `[seed]` `[api]` `[operator]` `[tenant]` `[storefront]`，按行转发到当前终端 |
| 关闭 | `Ctrl+C`/SIGTERM 清理整个进程树（Windows `taskkill /pid <pid> /T /F`） |
| 失败行为 | 端口占用、子进程提前退出、seed 失败、就绪超时都会打印明确错误并退出 1（子进程最后 20 行日志随错误输出） |
| 演示账号 | 密码均为 `Abcd1234`，登录接受手机号或邮箱（注册仍要求邮箱）：平台管理员 `admin@fox.dev`（运营端 `/login`）；平台客服 `platform-support@foxmall.test`（运营端 `/login`，只读）；测试消费者 `13800000000`（商城 `/login`，平台租户 `platform`）；测试商户管理员 `13900000000`（商户端 `/login`，商户租户 `tenant-test-merchant` / slug `test-merchant`「测试商户」）。旧 `platform-admin@foxmall.test` / `platform-admin-pass` / `platform-support-pass` 不再有效；详见根 `README.md`「演示/测试账号」 |

- 重置本地数据：`bun run dev:reset`（删除 `.data/pglite` 或 `PGLITE_DATA_DIR` 指向目录并提示下一步）；先确认没有运行中的 dev 栈占用该目录，下次 `bun run dev` 会重新迁移 + seed。
- 备份/升级前：停止 dev 栈后复制 `.data/pglite` 目录即可保留数据；PGlite 为单连接，同一时间只允许一个进程占用同一目录（`seed`/`migrate`/`dev`/`e2e:blackbox` 不可并发）。
- 单独启动：`bun run dev:api`（仅后端，默认 8080，可 `PORT=8010`）、`bun run dev:storefront`（8013）、`bun run dev:tenant`（8012）、`bun run dev:operator`（8011）。
- 手工启动记录见 `docs/adr/evidence/closed-loop/dev-stack.txt`。

### 0.2 闭环黑盒 `bun run e2e:blackbox`（W6）

```bash
# 浏览器：本机缓存 chromium-1208，而 @playwright/test 1.66.1 期望 chromium-1260
$env:E2E_CHROMIUM_EXECUTABLE = "$env:LOCALAPPDATA\ms-playwright\chromium-1208\chrome-win64\chrome.exe"
# 或：bunx playwright install chromium
bun run e2e:blackbox
```

- 一条命令：清理 `docs/adr/evidence/closed-loop/` 生成物 → 删除 `.data/pglite`（`E2E_REUSE_STACK=1` 时跳过）→ 启动 `scripts/dev.ts`（日志写 `dev-stack.log`）→ 等 `/health/ready` 与三端首页 200 → 跑 Playwright（`e2e/closed-loop.spec.ts`，7 阶段 60 步，workers 1、`retries: 0`）→ 写 `run-meta.json` → 清理 dev 进程树 → 返回 Playwright 退出码。
- 可选环境变量：`E2E_REUSE_STACK=1`（复用已在运行的栈，不重置数据/不启停 dev）、`E2E_CHROMIUM_EXECUTABLE`、`PORT`、`PGLITE_DATA_DIR`、`E2E_API_URL` / `E2E_OPERATOR_URL` / `E2E_TENANT_URL` / `E2E_STOREFRONT_URL`。
- 只跑 Playwright：`bun run e2e:blackbox:only`（需 8010/8011/8012/8013 已就绪）。
- 输出与证据（`docs/adr/evidence/closed-loop/`）：`playwright-report.json`、`html-report/`、`test-results/`、`screenshots/01…56-*.png` + `permission-redirect.png`、`export/export-<tenantId>.json`、`run.log`（及 `run-1.log`/`run-2.log`）、`run-meta.json`（及 `run-1-meta.json`/`run-2-meta.json`）、`state.json`（及 `state-1.json`/`state-2.json`）、`run-events.log`、`dev-stack.log`、`summary.md`、`README.md`；门禁输出 `verify-openapi.txt`、`ci-output.txt`、`gate-exit.txt`。最近两次连续运行均退出码 0、60 步全绿（63.5s / 76.8s）。
- 结算/提现/退款申请操作路径（UI + API）：
  - 售后退款申请：消费者商城订单详情发起（`POST /storefront/orders/:tenantId/:orderId/refund-requests`）→ 商户端 `/refund-requests` 同意/拒绝（`POST /merchant/refund-requests/:id/approve|reject`，拒绝必填 `note`）。
  - 对账与导出：运营端 `/reconciliation` 触发并查看异常/导出（`POST /platform/reconciliation/run`、`GET /platform/tenants/:tenantId/export`）。
  - 结算：运营端 `/settlements` 确认（`POST /platform/finance/settlements/:id/confirm`）；商户端 `/finance` 查看余额/结算单。
  - 提现：商户端 `/finance` 申请（`POST /merchant/finance/withdrawals`）→ 运营端 `/withdrawals` 同意 mock 打款 `MOCK-PAYOUT-<id>` 或拒绝填原因（`POST /platform/finance/withdrawals/:id/approve|reject`）。

### 0.3 端口、数据目录与证据目录覆盖（ADR-0010）

- `FOX_API_PORT`（`scripts/dev.ts` 在未设置时回退 `PORT`）、`FOX_OPERATOR_PORT`、`FOX_TENANT_PORT`、`FOX_STOREFRONT_PORT`：默认 8010/8011/8012/8013。`scripts/dev.ts`、`scripts/e2e-run.ts` 与三个前端 `vite.config.ts` 都读取这些变量；三个 `web-*/package.json` 的 `dev`/`preview` 已去掉硬编码 `--port`，使覆盖对单独启动（`bun run dev:tenant` 等）与 e2e 同样生效（外端 `strictPort` 仍会拒绝端口冲突）。改端口后如需让 e2e 点击/断言指向对应地址，同时设置 `E2E_API_URL` / `E2E_TENANT_URL` / `E2E_OPERATOR_URL` / `E2E_STOREFRONT_URL`。
- `PGLITE_DATA_DIR`：PGlite 数据目录，默认 `<repo>/.data/pglite`；相对路径按仓库根解析（`dev`/`e2e-run` 均如此），需与 `seed`/`migrate` 使用同一目录；PGlite 单连接，同一目录不可并发占用。
- `E2E_EVIDENCE_ROOT`：可选覆盖 e2e 证据输出根目录（默认 `docs/adr/evidence/closed-loop`；商家端 spec 证据归档在 `docs/adr/evidence/merchant-ui`），清证据/写入报告/下载文件时按该根目录落盘；未设置时保持既有默认位置。

### A. PGlite 模式（无需 Docker / Postgres，W4 新增）

未设置 `DATABASE_URL`（或显式 `DB_DRIVER=pglite`）时，后端使用进程内 PGlite 单连接 + 持久化目录 `.data/pglite`。首次使用先执行一次 `seed`（内部先重放迁移，再幂等写入平台租户、测试商户租户、4 个预置账号及其 mock IdP 身份、测试商户资质与店铺资料、默认配置；预置记录按固定 id 幂等 upsert，重复执行会更新为新账号定义），再启动 `dev`（启动时自动重放未应用迁移并启动 HTTP + outbox relay）；`main.ts` 不自动 seed，空库直接 `dev` 时只有迁移后的默认类目，预置账号登录会 401：

```bash
bun install
bun run --cwd packages/effect-ts seed       # 首次（或重置后）：在 PGLITE_DATA_DIR 上迁移 + seed；重复执行为幂等
bun run --cwd packages/effect-ts dev        # 默认 http://127.0.0.1:8080；迁移 + 服务 + outbox relay
# 可选：PORT=8010 PGLITE_DATA_DIR=.data/pglite bun run --cwd packages/effect-ts seed && PORT=8010 bun run --cwd packages/effect-ts dev
curl http://127.0.0.1:8080/health/ready     # {"status":"ready","database":true}
curl http://127.0.0.1:8080/storefront/home
```

- 数据持久化在 `PGLITE_DATA_DIR`（相对运行目录解析，默认 `.data/pglite`，已加入 `.gitignore`）；重启后数据仍在，`seed` 幂等：预置记录按固定 id 幂等 upsert（旧 `.data/pglite` 重跑 seed 自动更新账号/邮箱/密码/名称/角色，不删除其它数据），`platform_settings` 不覆盖已修改配置，其它商户 `shop_profiles` 不覆盖。重置本地数据：停止服务后删除该目录（如 `Remove-Item -Recurse -Force .data/pglite`，在 `packages/effect-ts` 下），下次重新 `seed` + `dev`。
- PGlite 为单连接：`seed`、`migrate` 与 `dev` 不能同时运行（共用同一 `PGLITE_DATA_DIR`，同一时间只允许一个进程占用）。
- 单独脚本同样支持两种模式：`bun run --cwd packages/effect-ts migrate`、`bun run --cwd packages/effect-ts seed`、`bun run --cwd packages/effect-ts openapi`。
- 局限（见 ADR-0009 对 ADR-0003 的追加修订）：单连接、写事务串行、无 RLS 双角色，租户隔离靠应用层 `TenantTx` + `tenant_id` 过滤；仅用于本地开发/演示。真 Postgres RLS 证据仍由 `bun run --cwd packages/effect-ts test:pg` 与 Docker 验收脚本产生。
- W4 本地 PGlite 冒烟证据归档在 `docs/adr/evidence/closed-loop-backend/`。

### B. Postgres Compose 部署（W7 更新，`bun run deploy:local`）

本地整栈 Docker Compose 路径：真实 Postgres 16.13 + `app_user`/RLS 双连接 + 容器化 API（入口依次 `migrate` → `seed` → `main`）+ 三端 nginx 静态站。前置：Docker（Compose v2）、Bun `1.4.5`、Node `26.15.1`。本仓宿主端口固定占用 80xx 且只绑定 `127.0.0.1`，不碰其它仓端口。

```bash
bun install
bun run deploy:local        # 预检 docker/compose → compose up -d --build --wait → 轮询就绪 → 打印横幅
bun run deploy:local:stop   # compose down（不带 -v：停容器，保留卷与数据）
```

- `bun run deploy:local`（`scripts/deploy-local.ts`）：检查 `docker` 与 `docker compose version`（缺失时明确报错并退出非 0）；在仓库根执行 `docker compose -p <project> up -d --build --wait --wait-timeout 300` 并流式输出构建/启动日志；失败时打印关键错误与相关容器日志尾部并退出非 0；随后轮询 API `GET http://127.0.0.1:${FOX_API_PORT:-8010}/health/ready`（要求 HTTP 200 且 `{"status":"ready","database":true}`）与运营端/商户端/商城首页 HTTP 200（带超时重试）；就绪后打印横幅（URL、API、Postgres、演示账号、数据卷说明、停止提示）。可选参数：`--no-build`（跳过镜像构建）、`--help`。
- `bun run deploy:local:stop`（`scripts/deploy-local-stop.ts`）：执行 `docker compose -p <project> down`，**不带 `-v`**，只停容器并保留卷与数据；失败退出非 0。

| 服务 | 宿主端口（默认） | 说明 |
|---|---|---|
| postgres | `${FOX_POSTGRES_PORT:-8000}` | `postgres:16.13-alpine`，卷 `fox-mall_foxmall_pgdata`（compose 内名 `foxmall_pgdata`），健康检查 `pg_isready` |
| api | `${FOX_API_PORT:-8010}` | `deploy/Dockerfile.api`；入口 `migrate` → `seed` → `main`（含 outbox relay）；真实 Postgres + `app_user`/RLS 双连接，`PAYMENT_PROVIDER=mock`、`MERCHANT_OF_RECORD=platform`、`DB_DRIVER=postgres`、`LOG_FORMAT=json`；`depends_on` postgres healthy；健康检查 HTTP `/health/ready` |
| web-operator（运营端） | `${FOX_OPERATOR_PORT:-8011}` | <http://127.0.0.1:8011>；`deploy/Dockerfile.web`（`APP=web-operator`），nginx 静态站 + `/api/` 反代 `api:8080`，`depends_on` api healthy |
| web-tenant（商户端） | `${FOX_TENANT_PORT:-8012}` | <http://127.0.0.1:8012>；`APP=web-tenant`，同上 nginx 配置，`depends_on` api healthy |
| web-storefront（消费者商城） | `${FOX_STOREFRONT_PORT:-8013}` | <http://127.0.0.1:8013>；`APP=web-storefront`，同上 nginx 配置（`/api/` 反代、SPA fallback、`/healthz`），`depends_on` api healthy |

- 环境变量覆盖：`.env.example` 含 `FOX_API_PORT=8010`、`FOX_OPERATOR_PORT=8011`、`FOX_TENANT_PORT=8012`、`FOX_STOREFRONT_PORT=8013`、`FOX_POSTGRES_PORT=8000`；复制为根 `.env` 或直接以环境变量覆盖（两脚本也会读取根 `.env`）。`FOX_COMPOSE_PROJECT`（默认 `fox-mall`）指定 compose 项目名，用于隔离验证（如 `FOX_COMPOSE_PROJECT=fox-mall-deploytest` 的卷为 `fox-mall-deploytest_foxmall_pgdata`）。脚本的 URL 检查与横幅按这些值输出。
- 幂等与数据保留：重复执行 `bun run deploy:local` 会重建镜像并复用已有卷，迁移幂等，不清空数据；seed 对预置租户/4 个账号/资质/店铺资料按固定 id 幂等 upsert，已有卷 `fox-mall_foxmall_pgdata` 重跑后自动升级为新账号定义，不删除其它数据；`platform_settings` 已修改的配置不被覆盖，其它商户 `shop_profiles` 不覆盖；`deploy:local` 与 `deploy:local:stop` 均不删除卷。
- 空卷首次启动约 20–40 秒（等待 postgres healthy → api 健康检查 → 三个前端就绪）。
- 验证证据：W7 在隔离空卷项目 `fox-mall-deploytest`（高位端口 18000/18010–18013）与默认项目 `fox-mall`（已有 `fox-mall_foxmall_pgdata` 卷，因 8000/8010–8013 被占用同样用高位端口覆盖）上验证，记录见 `docs/adr/evidence/deploy-local/`（`summary.md`、`README.md`、compose config、`docker ps`、curl 结果与运行日志）。
- 直接使用 compose（等价于脚本底层命令，注意默认项目名 `fox-mall`）：`docker compose up -d --build --wait`、`docker compose ps`、`docker compose down`。
- 与 `bun run dev` 的区别与切换：`bun run dev`（0.1）使用进程内 PGlite（单连接、无 RLS 强制）+ 三端 Vite dev server，零 Docker，适合快速本地开发与 `e2e:blackbox`；compose 模式使用真实 Postgres + `app_user`/RLS 双连接、容器化 API 与三端 nginx 静态构建产物。两者占用相同宿主端口 8010–8013（及 Postgres 8000），**不能同时运行**：从 dev 切到 compose 先 `Ctrl+C` 停 dev 栈；从 compose 切到 dev 先 `bun run deploy:local:stop`。

#### 演示账号与入口

- 商户端：<http://127.0.0.1:8012>（`/login`、`/apply` 入驻申请、`/products` 商品/类目/编辑、`/orders`、`/refund-requests`、`/finance`、`/shop-profile`）
- 运营端：<http://127.0.0.1:8011>（`/login`、`/onboarding`、`/merchants`、`/products`、`/reconciliation`、`/categories`、`/content`、`/settlements`、`/withdrawals`）
- 消费者商城：<http://127.0.0.1:8013>（compose 内为 nginx 静态站，`/api/` 反代 `api:8080`；`packages/web-storefront`：`/`、`/products`、`/products/:id`、`/shops`、`/shops/:slug`、`/activities/:id`、`/login`、`/register`、`/cart`、`/checkout`、`/pay/:tenantId/:orderId/:paymentId`、`/orders`、`/orders/:tenantId/:orderId`、`/favorites`、`/addresses`）
- 演示账号：密码均为 `Abcd1234`，登录接受手机号或邮箱（注册仍要求邮箱）。平台管理员 `admin@fox.dev`（运营端 `/login`）；平台客服 `platform-support@foxmall.test`（运营端 `/login`，只读）；测试消费者 `13800000000`（商城 `/login`）；测试商户管理员 `13900000000`（商户端 `/login`，租户 `tenant-test-merchant` / slug `test-merchant`「测试商户」，含资质 verified 与 `shop_profiles`）。旧 `platform-admin@foxmall.test` / `platform-admin-pass` / `platform-support-pass` 不再有效。也可继续通过商户端 `/apply` → 运营端 `/onboarding` 申请新商户，或商城 `/register` 注册消费者。详见根 `README.md`「演示/测试账号」。
- 浏览器不直接跨域访问 8010：前端统一请求同源 `/api/*`，由 nginx 去掉 `/api` 前缀反代到 `api:8080`，因此无需后端 CORS。

#### 重置本地数据（Compose 模式）

```bash
bun run deploy:local:stop                         # 停服务，保留卷
docker volume ls | Select-String foxmall_pgdata   # 先确认卷名（默认项目为 fox-mall_foxmall_pgdata）
docker volume rm fox-mall_foxmall_pgdata          # 仅显式删除本仓默认项目卷；下次 deploy:local 重新迁移 + seed
bun run deploy:local
```

> 警告：不要随意执行 `docker compose down -v`——它会删除当前 compose 项目的数据卷，可能连带影响共享/其它数据；默认项目请按上面先 `bun run deploy:local:stop` 再显式 `docker volume rm fox-mall_foxmall_pgdata`，且不要删除其它仓/其它项目的卷。仅隔离验证项目（如 `FOX_COMPOSE_PROJECT=fox-mall-deploytest`）在验证结束后可用 `docker compose -p fox-mall-deploytest down -v` 安全清理自身卷。

#### 本地开发（不经 nginx）

```bash
bun install
docker compose up -d postgres api      # 后端 8010
bun run dev:tenant                     # Vite 8012，/api 代理到 127.0.0.1:8010
bun run dev:operator                   # Vite 8011，/api 代理到 127.0.0.1:8010
bun run dev:storefront                 # Vite 8013，/api 代理到 127.0.0.1:8010
```

PGlite 模式（无需 Docker）同样可配合三端前端：先 `bun run --cwd packages/effect-ts seed`，再 `PORT=8010 bun run --cwd packages/effect-ts dev`，随后按需启动 `dev:storefront` / `dev:tenant` / `dev:operator`（默认代理目标均为 `http://127.0.0.1:8010`）。

如果 compose 的前端容器已占用 8011/8012/8013，先 `docker compose stop web-tenant web-operator web-storefront`（或直接 `bun run deploy:local:stop`）。改后端代码后重建：`bun run deploy:local`（全栈重建）或 `docker compose up -d --build api`。

## 1. 环境变量

见仓库根 `.env.example`。`packages/effect-ts` 启动与脚本读取以下变量：

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` / `HOST` | `8080` / `0.0.0.0`（compose 容器内 `8080`；宿主映射 `8010`） | HTTP 监听地址 |
| `DATABASE_URL` | 未设置（自动走 PGlite） | owner / 迁移 / 超级用户连接串；设置后进入 Postgres 模式并在此连接上重放迁移 |
| `APP_DATABASE_URL` | 回退到 `DATABASE_URL` | Postgres 模式下的应用连接串，应使用非超级用户角色 `app_user`（受 RLS 约束） |
| `DB_DRIVER` | 自动（有 `DATABASE_URL` 为 `postgres`，否则 `pglite`） | 显式选择 `pglite` 或 `postgres` |
| `PGLITE_DATA_DIR` | `.data/pglite` | PGlite 持久化目录（相对当前工作目录解析；已加入 `.gitignore`） |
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
- 迁移 `0002_phase1_schema` 创建非超级用户 `app_user`（`LOGIN PASSWORD 'app_user' NOSUPERUSER NOBYPASSRLS`）；迁移 `0003_closed_loop` 追加 W4 闭环表与列，创建后租户表共 37 张（原 30 + `shop_profiles`、`customer_addresses`、`customer_favorites`、`customer_reviews`、`refund_requests`、`settlement_statements`、`withdrawals`），全部启用 `ENABLE` + `FORCE ROW LEVEL SECURITY`，策略为 `tenant_id = current_setting('app.tenant_id', true)`；同时授予 `app_user` 表级与序列级权限。
- 应用请求走 `APP_DATABASE_URL`：每个租户请求在事务内执行 `SELECT set_config('app.tenant_id', $tenantId, true)`，事务结束自动失效；未设置租户上下文时 RLS 拒绝访问租户表。
- 平台级操作（入驻审核、配置、对账、导出、内容管理、结算确认/提现审批）走 `DATABASE_URL` 的平台连接，绕过 RLS 但经 `authorize` + 审计留痕。
- **全局表（无 `tenant_id`、不启用 RLS，共 10 张）**：`tenants`、`platform_settings`、`app_meta`、`effect_sql_migrations`，以及 W4 新增内容表 `categories`、`banners`、`recommendation_slots`、`recommendation_items`、`activity_sections`、`activity_section_products`。其余业务表均为租户表，含 `tenant_id` 列与 `*_tenant_idx` 索引。守卫测试 `test/schema-rls.test.ts` 校验该清单与迁移一致。
- PGlite 测试以超级用户运行，不触发 RLS；RLS 由真 Postgres 测试与验收脚本（应用连接 `app_user`）验证。
- 公开只读接口（`/storefront/*`）使用 `PlatformDb` 只读事务（`SET TRANSACTION READ ONLY`）+ 显式 SELECT 列白名单与可见性过滤，无任何写 SQL；新增公开字段/查询必须同步更新守卫测试。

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

## 7.1 W4 闭环业务操作（商城 / 售后 / 结算 / 提现）

- **公开只读（无需登录）**：`GET /storefront/home|categories|products|products/:id|shops|shops/:slug|activities|activities/:id`。只展示 `approved` 商品、`active` SKU/商户/类目与时间窗内内容；响应仅含显式公开字段，评价作者名脱敏。
- **消费者注册/登录**：`POST /storefront/auth/register`（邮箱+密码，仍要求邮箱）、`POST /storefront/auth/login`（手机号或邮箱+密码，角色 `customer`，会话与 `/auth/me` 通用）；消费者个人数据（地址簿 `/storefront/addresses*`、收藏 `/storefront/favorites*`、评价 `POST /storefront/orders/:tenantId/:orderId/items/:itemId/review`、我的售后 `GET /storefront/refund-requests`）均在 `/storefront/*` 下，需 `customer.profile` 且只能访问本人数据。
- **购物车与拆单结算**：`/storefront/cart`（跨商户加购，返回按商户分组、有效券与试算）；`POST /storefront/checkout` `{idempotencyKey, addressId, coupons?: [{tenantId, code}]}` 按商户拆单（每商户一单、每单最多一张该商户有效券、派生幂等键 `${key}:${merchantId}`）；`POST /storefront/orders/:tenantId/:orderId/pay` 发起 mock 支付；`POST /storefront/orders/:tenantId/:orderId/payments/:paymentId/confirm` 模拟渠道确认；`POST /storefront/orders/:tenantId/:orderId/cancel` 取消未支付订单；`POST /storefront/orders/:tenantId/:orderId/confirm-receipt` 确认收货（`shipped → completed`）。
- **商户发货**：`POST /merchant/orders/:id/deliver` 必填 `{ "carrier": "SF Express", "trackingNo": "SF123456789" }`，订单 `fulfilling → shipped` 并记录承运商/运单号；消费者确认收货推进到 `completed`。
- **店铺资料与内容**：`GET/PUT /merchant/shop-profile`（`storefront.manage`）；平台运营端 `GET/POST/PUT/DELETE /platform/categories`、`/platform/banners`、`/platform/recommendation-slots`、`/platform/activity-sections`（`storefront.manage`，平台客服只读、写 403）。
- **售后退款申请**：消费者 `POST /storefront/orders/:tenantId/:orderId/refund-requests`（`refund.request`，不改订单状态）；商户 `GET /merchant/refund-requests`、`POST /merchant/refund-requests/:id/approve|reject`（`refund.decide`，仅商户管理员）；同意时调用既有退款服务（走退款政策/库存回补/账本冲回），拒绝需 `note` 且不动账本/库存。既有商户直退 `/merchant/orders/:id/refund` 保持不变。
- **结算与提现**：对账 run 为 `matched` 时自动生成 pending 结算单（金额 = 商户应收账本净额 − pending 结算单合计，≤0 不建）；平台 `GET /platform/finance/settlements`、`POST /platform/finance/settlements/:id/confirm`（`finance.manage`，过账 借 `merchant_receivable` / 贷 `merchant_balance`）、`GET /platform/finance/withdrawals`、`POST /platform/finance/withdrawals/:id/approve|reject`（同意 mock 打款 `MOCK-PAYOUT-<id>` 并过账 借 `merchant_balance` / 贷 `merchant_payout`）；商户 `GET /merchant/finance/balance`、`GET /merchant/finance/settlements`、`GET /merchant/finance/withdrawals`、`POST /merchant/finance/withdrawals`（`finance.manage`，可用余额 = 商户余额 − pending 提现合计）。
- **前端入口（W5 / W7）**：消费者商城 `packages/web-storefront`（8013，`/login`、`/register` 走 `/storefront/auth/*`，`customer` 角色）覆盖首页/类目/搜索/商品详情/店铺/活动/购物车/结算/模拟收银台/订单/退款申请/评价/收藏/地址簿；商户端补齐 `/refund-requests`、`/finance`、`/shop-profile` 与商品类目/编辑；运营端补齐 `/categories`、`/content`（banner/推荐位/活动专区）、`/settlements`、`/withdrawals` 与商户店铺资料展示。平台客服/商户客服在前端对写操作只读（按钮禁用并提示，服务端仍强制 403）。W7 起 compose 部署包含三端 nginx 静态站（商城 8013 经 `/api/` 反代 `api:8080`）。
- **权限**：新增 `storefront.read`、`storefront.manage`、`finance.read`、`finance.manage`、`refund.decide`、`customer.profile`；`platform_admin`/`merchant_admin` 可写，`platform_support`/`merchant_support` 对相应组只读（写 403），`customer` 仅本人数据与商城操作。详见 `docs/adr/0009-closed-loop.md`。

## 7.2 对账异常与结算、PGlite 排障

- 对账异常：先看 `GET /platform/reconciliation/runs/:runId` 的 `exceptions[].detail`（渠道与账本/订单净额差异），人工核对并补记/冲正后下个业务日重跑；异常日不生成结算单，`matched` 后自动进入结算单列表。
- 已结算后退款：退款只冲回 `merchant_receivable`（可为负），不自动扣 `merchant_balance`、不冻结提现；负值由后续销售应收在下一张结算单中抵消。余额接口可查看 `receivableCents`（可能为负）、`balanceCents`、`pendingSettlementCents`、`pendingWithdrawalCents`、`availableCents`。
- PGlite 模式 `bun run --cwd packages/effect-ts dev` 报错先确认 `.data/pglite` 目录可写、没有另一个进程同时占用同一 `PGLITE_DATA_DIR`（单连接）；需要干净环境时停进程删除该目录重跑。
- PGlite 下 `seed`/`migrate` 与 `dev` 共用同一 `PGLITE_DATA_DIR`；`/health/ready` 会真实查询迁移表，未就绪返回 503。
- PGlite 模式下 RLS 策略不强制生效属预期；租户隔离由应用层 `TenantId` 过滤与越权测试保障，真 Postgres 路径才提供 RLS 底线。

## 8. 脚本与门禁

| 命令（根目录） | 说明 |
|---|---|
| `bun run ci` | typecheck（后端 + 三个前端包 + e2e）→ lint → 前端 build → 单元/集成测试（PGlite + 真 Postgres）→ 验收脚本 |
| `bun run test` | 仅 vitest / bun test（含 `test/migrations.postgres.test.ts`，需 Docker；前端纯函数测试） |
| `bun run build:web` | 构建 `packages/web-storefront`、`packages/web-tenant`、`packages/web-operator`（`dist/`） |
| `bun run gen:client` | 由 `docs/openapi.json` 生成 `packages/web-core/src/api/schema.d.ts`（`openapi-typescript`，需 web-core 内 TS 5.9.3 供生成器使用） |
| `bun run verify:openapi` | 重新生成 OpenAPI 与前端类型客户端并 `git diff --exit-code`（CI 防漂移） |
| `bun run dev` | 一键本地开发栈（W6）：PGlite seed + API 8010 + 三端 Vite 8011/8012/8013；端口预检、日志前缀、`Ctrl+C` 清理进程树 |
| `bun run dev:reset` | 删除本地 PGlite 数据目录（`.data/pglite` 或 `PGLITE_DATA_DIR`）并提示下一步；先停止运行中的 dev 栈 |
| `bun run deploy:local` | W7 本地 Compose 部署（`scripts/deploy-local.ts`）：检查 `docker` / `docker compose version` → `docker compose -p <project> up -d --build --wait --wait-timeout 300` → 轮询 `/health/ready` 为 `{"status":"ready","database":true}` 且三端首页 200 → 打印横幅；支持 `--no-build`、`--help`；环境变量 `FOX_COMPOSE_PROJECT` 与 `FOX_*_PORT` 覆盖；不删除卷 |
| `bun run deploy:local:stop` | W7 停止 Compose 栈（`scripts/deploy-local-stop.ts`）：`docker compose -p <project> down`，不带 `-v`，保留 `fox-mall_foxmall_pgdata` 卷与数据 |
| `bun run dev:api` | 仅启动后端（等价 `bun run --cwd packages/effect-ts dev`；默认 8080，`PORT=8010`） |
| `bun run dev:storefront` / `bun run dev:tenant` / `bun run dev:operator` | 前端本地 Vite 开发（8013 / 8012 / 8011，`/api` 代理到 `VITE_API_PROXY_TARGET`，默认 `http://127.0.0.1:8010`） |
| `bun run e2e:blackbox` | W6 闭环黑盒：清证据 → 删 `.data/pglite` → 起 `scripts/dev.ts` → Playwright 7 阶段 60 步 → 拆栈；证据写入 `docs/adr/evidence/closed-loop/`（`E2E_REUSE_STACK=1` 复用已运行栈） |
| `bun run e2e:blackbox:only` | 仅执行 `playwright test -c playwright.config.ts`（需 8010/8011/8012/8013 已就绪） |
| `bun run seed`（或 `bun run --cwd packages/effect-ts seed`） | 对 `DATABASE_URL`（Postgres 模式）或 `PGLITE_DATA_DIR`（PGlite 模式）先重放迁移，再幂等 upsert 平台租户、测试商户租户（`tenant-test-merchant` / slug `test-merchant`「测试商户」）、4 个预置账号 + 4 个 `mock_idp_identities`（密码 sha256）、测试商户 `merchant_qualifications` 与 `shop_profiles`（按固定 id / `tenant_id` 冲突更新），并写入默认 `platform_settings`（`ON CONFLICT (key) DO NOTHING`，不覆盖已有修改）；其它商户 `shop_profiles` 保持 DO NOTHING。旧 `.data/pglite` 或 compose 卷 `fox-mall_foxmall_pgdata` 重跑 seed 自动升级账号/邮箱/密码/名称/角色且不删除其它数据 |
| `bun run --cwd packages/effect-ts dev` | 启动 API；PGlite 模式（无 `DATABASE_URL` 或 `DB_DRIVER=pglite`）使用 `.data/pglite` 持久化单连接（先 `seed` 一次），Postgres 模式保持 `app_user` + RLS 双连接 |
| `bun run --cwd packages/effect-ts migrate` | 仅重放迁移（两种模式均支持） |
| `bun run demo`（或 `bun run --cwd packages/effect-ts demo`） | 5 分钟演示：默认起随机端口 `postgres:16.13-alpine` 容器，seed 后启动真实服务，通过真实 HTTP 全链路演示；已设置 `DATABASE_URL` 时使用外部库 |
| `bun run openapi`（或 `bun run --cwd packages/effect-ts openapi`） | 重新生成 `docs/openapi.json` |
| `bun run acceptance`（可附脚本名，如 `bun run acceptance closed-loop`） | 依次运行 `scripts/acceptance/` 全部验收（含 `closed-loop.ts`）并归档证据 |

验收证据归档在 `docs/adr/evidence/phase1/`：每个脚本独立运行，输出可读摘要与最后一行 `ACCEPTANCE_RESULT <name> <json>`，并写入 `<name>.json`；`scripts/acceptance/run-all.ts` 额外保存每个脚本原始 stdout/stderr 到 `<name>.txt` 以及 `summary.json` / `summary.md`；demo 原始输出保存为 `demo.txt`。W4 PGlite 本地开发冒烟（seed 幂等、`/health/ready`、关键 API 与重启持久化）原始输出归档在 `docs/adr/evidence/closed-loop-backend/`；W6 闭环黑盒证据与门禁输出归档在 `docs/adr/evidence/closed-loop/`（旧 `docs/adr/evidence/blackbox/` 仅作 W3 历史保留）；W7 本地 compose 部署（隔离空卷项目 `fox-mall-deploytest` + 默认项目 `fox-mall`）验证证据归档在 `docs/adr/evidence/deploy-local/`（`summary.md`、`README.md`、compose config、`docker ps`、curl 结果与运行日志）。

## 9. 故障排查

- **compose 端口被占用**（8000 / 8010–8013）：可能是另一个 `bun run dev`、compose 栈、Vite 或其它服务占着端口。用 `Get-NetTCPConnection -LocalPort 8000,8010,8011,8012,8013` 定位并停掉占用方（另一栈：compose 用 `bun run deploy:local:stop`，dev 栈 `Ctrl+C`）；或改 `.env` / 环境变量 `FOX_POSTGRES_PORT` / `FOX_API_PORT` / `FOX_OPERATOR_PORT` / `FOX_TENANT_PORT` / `FOX_STOREFRONT_PORT`（模板见 `.env.example`）后重新 `bun run deploy:local`。e2e 可用 `E2E_API_URL` / `E2E_TENANT_URL` / `E2E_OPERATOR_URL` / `E2E_STOREFRONT_URL` 指向改后的地址。宿主端口只绑 `127.0.0.1`，探测与 curl 请用 `127.0.0.1` 而非 `localhost`（Windows 可能解析到 `::1`）。
- **compose 模式查看日志**：`docker compose ps` 看各服务状态/健康检查；`docker compose logs api postgres web-storefront`（可加 `--tail 100`、`-f` 跟随）；`bun run deploy:local` 失败时会自动打印关键错误与相关容器日志尾部。
- **健康检查**：`curl http://127.0.0.1:8010/health/ready` 应为 `{"status":"ready","database":true}`；前端 nginx 探活 `curl http://127.0.0.1:8013/healthz`（运营端/商户端同理），经 nginx 代理的 API `curl http://127.0.0.1:8013/api/health/ready`。
- **`api` 容器不 healthy**：`docker compose logs api --tail 100`。入口依次执行 `src/infra/db/migrate.ts` → `scripts/seed.ts` → `src/main.ts`；常见原因是 postgres 尚未 ready、`DATABASE_URL`/`APP_DATABASE_URL` 写错或角色/密码不匹配、迁移 `0003_closed_loop` 或 seed 失败、`MERCHANT_OF_RECORD` 非法。
- **前端打开但 `/api/*` 502**：`api` 容器未 healthy 或 nginx 反代目标不是 `api:8080`（compose 网络内服务名）。`curl http://127.0.0.1:8010/health/ready` 与 `docker compose logs web-tenant web-operator web-storefront` 定位。
- **重建/更新镜像**：改代码后 `bun run deploy:local` 会默认重建镜像（`up -d --build`）；只重建不重启可用 `docker compose build`（或 `docker compose build api`）；确信镜像已最新、只想启动/重启服务时用 `bun run deploy:local -- --no-build`（或直接 `bun run scripts/deploy-local.ts --no-build`）。
- **数据卷备份**（先停止写入：`bun run deploy:local:stop`，或只停 `api`）：

```bash
docker compose exec -T postgres pg_dump -U postgres -d fox_mall -Fc > foxmall.dump   # 需容器运行中
# 或容器已停止时从卷复制数据目录
docker run --rm -v fox-mall_foxmall_pgdata:/from -v "${PWD}:/to" alpine \
  tar czf /to/foxmall_pgdata.tar.gz -C /from .
```

  （隔离验证项目的卷名为 `fox-mall-deploytest_foxmall_pgdata`。）
- **切换 dev / compose 栈**：`bun run dev` 与 compose 共用 8010–8013 端口；启动一方前先停另一方（`bun run deploy:local:stop` 或 dev 的 `Ctrl+C`），否则脚本会报端口占用/就绪失败。
- 前端构建找不到 `tw-animate-css` / `@fontsource-variable/geist`：执行 `bun install`（三个前端各自声明了这两个依赖；Bun 隔离 node_modules 不会把 web-core 的依赖借给应用）。
- e2e 报浏览器缺失（`Executable doesn't exist`，期望 `chromium-1260` / `chromium_headless_shell-1260`）：本机 ms-playwright 缓存可能只有其它版本（如 `chromium-1208`）。两种解法：`bunx playwright install chromium` 安装 1.66.1 期望的版本；或设置 `E2E_CHROMIUM_EXECUTABLE=<本机 chrome.exe 绝对路径>` 复用已有 Chromium（`playwright.config.ts` 仅在该变量存在时传 `launchOptions.executablePath`）。证据/报告/下载文件位于 `docs/adr/evidence/closed-loop/`（`screenshots/`、`html-report/`、`playwright-report.json`、`export/`、`run.log`、`run-meta.json`、`state.json`、`run-events.log`、`dev-stack.log`）；W3 历史证据在 `docs/adr/evidence/blackbox/`。
- `bun run dev` / `e2e:blackbox` 报端口被占用：占用 8010（或 `PORT`）、8011、8012、8013 的旧 dev 栈/compose 前端/Vite 未退出；先停掉对应进程（Windows 可用 `Get-NetTCPConnection -LocalPort 8010` 定位并结束）再重试。`e2e:blackbox` 可先用 `Get-NetTCPConnection -LocalPort 8010,8011,8012,8013` 确认无残留。
- `bun run dev` 报 seed/migrate 失败：输出会附 `[seed]` 最后 20 行日志；常见原因是 `.data/pglite` 被另一个进程占用（PGlite 单连接）、目录不可写、或 `PORT`/`PGLITE_DATA_DIR` 非法；停掉其它进程后 `bun run dev:reset` 再重试。
- `bun run dev` 报等待服务就绪超时：错误会列出未就绪目标及最后探测结果（如 `api: HTTP 503` 表示迁移/数据库未就绪，前端超时多为 Vite 启动失败）；查看终端 `[api]`/`[tenant]`/`[operator]`/`[storefront]` 前缀日志定位；`bun run dev` 失败会清理全部子进程并退出 1。
- 异常中断后确认清理：检查 8010–8013 无监听、无残留 `bun`/`node`/`vite` 子进程（Windows `taskkill /pid <pid> /T /F` 清理整棵进程树；`get-process`/任务管理器确认），必要时 `bun run dev:reset` 删除 `.data/pglite`（单连接被占用时删不掉或下次启动报锁错误）。
- 黑盒数据残留：e2e 每次从空 `.data/pglite` 开始并使用随机后缀创建商户/商品/消费者，可重复运行；`E2E_REUSE_STACK=1` 复用运行中的栈时数据会累积，需干净环境时停栈后 `bun run dev:reset`。
- compose 模式黑盒数据残留：每次使用随机后缀创建商户/商品/消费者，可重复运行；需要干净数据时按第 0 节重置卷。

- `/health/ready` 503：检查 `DATABASE_URL`、Postgres 容器端口映射（用 `127.0.0.1` 而非 `localhost`，避免 Windows 解析到 `::1`）。
- 租户请求全部 403/空结果：确认 `APP_DATABASE_URL` 指向 `app_user` 且事务内已 `set_config('app.tenant_id', ..., true)`；PGlite 下 RLS 不生效属预期。
- 回调 401：核对 `PAYMENT_WEBHOOK_SECRET` 与签名原文（canonical JSON）。
- outbox 长期 `pending`：确认 relay 已启动（日志 `outbox relay started`）、`OUTBOX_POLL_MS` 未过大、消费者未持续失败进入死信。
- 对账出现异常：先看 `GET /platform/reconciliation/runs/:runId` 的 `exceptions[].detail`（渠道与账本/订单净额差异）。
- PGlite 模式启动报 `Failed to connect` / `ENOENT mkdir`：确认 `PGLITE_DATA_DIR` 可写且无其它进程（`seed`/`migrate`/`dev`）同时占用同一目录；父目录缺失会由客户端自动创建，若仍失败可手动创建该目录。PGlite 模式下预置账号登录 401：先运行一次 `bun run --cwd packages/effect-ts seed`（`dev` 只迁移不 seed）。
- 售后退款申请同意返回 422：既有退款政策拒绝（例如关闭部分退款、金额超过可退、超时退款窗口）；申请保持 `pending`、账本/库存不变，按返回 `PolicyRejectedError.code` 核对。结算单未生成：确认对账 run 为 `matched`（异常日不生成），且 `merchant_receivable` 净额 − pending 结算单合计 > 0。
