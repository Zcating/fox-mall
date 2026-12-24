# ADR-0008 两个前端、本地 compose 部署与黑盒验收

- 日期：2026-12-24
- 状态：已接受（本轮交付记录；未改变 ADR-0001–0007）

## 背景

ADR-0001 决定以 Effect v4 重建后端并保留两个前端包位（`packages/web-tenant`、`packages/web-operator`）与登录封面。本轮需交付：两个可运行前端 + 最小业务闭环、空环境可重现的本地部署、Playwright 黑盒测试与同业对比文档，同时不扩大后端范围（仅在必要时做最小修复）。

## 决定

1. **前端包结构**
   - `packages/web-core`：共享契约与 UI 基础（类型化 API 客户端、会话/鉴权封装、登录封面与登录面板、AppShell/RequireAuth、shadcn 风格基础组件、金额/时间格式化）。
   - `packages/web-tenant`、`packages/web-operator`：各自独立 Vite 应用与 TanStack Router 路由表，仅页面与标签映射不同。
   - 技术选型（精确 pin）：React `19.3.1`、React DOM `19.3.1`、Vite `8.4.6`、`@vitejs/plugin-react` `6.4.0`、TanStack Router `1.172.1`、TanStack Query `5.108.9`、Tailwind CSS `4.3.5`、`@tailwindcss/vite` `4.3.5`、Radix UI `1.9.1`、Motion `15.0.3`、Lucide React `1.96.0`、`@fontsource-variable/geist` `5.3.1`、`class-variance-authority` `0.7.1`、`clsx` `2.1.1`、`tailwind-merge` `3.7.3`、`tw-animate-css` `1.5.0`。
   - 根 `tsconfig.base.json` 的 strict 系列（`strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes`、`noPropertyAccessFromIndexSignature`、`noUnusedLocals` 等）对三个前端包与 `e2e` 全量生效；oxlint 禁止 `any`，并覆盖前端源码。

2. **类型化 API 客户端（由 OpenAPI 生成）**
   - `bun run gen:client` 用 `openapi-typescript` `7.13.0` 从 `docs/openapi.json` 生成 `packages/web-core/src/api/schema.d.ts`（提交到仓库）；生成器需要 TypeScript 5 编译器 API，而根工具链为 TypeScript `7.1.2`，因此 `web-core` 单独 pin `typescript` `5.9.3` 供生成脚本解析（生成器不进入运行时）。
   - 运行时用 `openapi-fetch` `0.17.0`；`createApiClient` 注入 `Authorization: Bearer <token>`、统一把 `{_tag, message}` 错误映射为 `ApiRequestError(status, message)`，401 广播清会话；`api/types.ts` 从生成的 `operations` 推导领域类型别名，页面无 `any`、无手写响应接口。
   - 前端请求同源 `/api`：nginx（compose）与 Vite dev proxy 去 `/api` 前缀转发到后端；因此不改后端 CORS。

3. **鉴权**
   - `POST /auth/login`（后端 mock OIDC）返回 HMAC 会话令牌；按端分别存 `localStorage`（`fox-mall.session.tenant` / `fox-mall.session.operator`），不绕过鉴权。
   - `SessionProvider` 启动时用 `GET /auth/me` 复核令牌，401/403 清理会话并回登录页；按端限制角色：运营端 `platform_admin|platform_support`，商户端 `merchant_admin|merchant_support`；越权账号登录被拒绝。
   - 商户端登录页提供 `/apply` 入驻申请入口（公开 `POST /onboarding/applications`），审核通过后商户管理员才能登录。

4. **登录封面保留**
   - 左封面（`linear-gradient(180deg,#0D2040 0%,#08172D 42%,#040A16 100%)`）+ 右 `584px` 表单（`lg` 以下隐藏封面）。
   - 封面图形为内联 SVG（`auth-cover-art-tenant.svg` 来自原商户端归档、`auth-cover-art-operator.svg` 来自原管理端归档；均不含 `<text>`），徽标「狐」/品牌「fox-mall · 多商户电商平台」/大标语/说明句/底角均为 HTML 元素（`AuthCover.tsx`）。
   - 商户端沿用「开店卖货，就这么简单」，运营端沿用「全局一屏，尽在掌握」及各自说明句与坐标。

5. **本地部署（空环境可重现）**
   - `compose.yaml`（项目名 `fox-mall`，卷 `fox-mall_foxmall_pgdata`）四个服务：`postgres`（`postgres:16.13-alpine` → 宿主 `127.0.0.1:8000`）、`api`（`deploy/Dockerfile.api`，入口 `migrate → seed → start`，→ `8010`）、`web-operator`（`deploy/Dockerfile.web` + nginx，→ `8011`）、`web-tenant`（→ `8012`）。全部宿主端口仅绑定 `127.0.0.1`，不碰其它仓端口。
   - 前端镜像多阶段构建（`oven/bun:1.4.5` 构建 → `nginx:1.27-alpine` 运行）；nginx 负责 SPA fallback、`/healthz` 与 `/api/` 反代到 `api:8080`。
   - 后端镜像 `bun install --frozen-lockfile --production --ignore-scripts`，不含 devDeps/Playwright；compose 通过环境变量注入库连接（容器网络内 `postgres:5432`）。

6. **后端最小修复（唯一改动：平台商品列表端点）**
   - 原有 OpenAPI 只有商户端 `GET /merchant/products` 与公开 `GET /catalog/products`，平台角色无法列出跨租户待审商品，运营端「全局商品审核」无法闭环。
   - 新增 `GET /platform/products?status=draft|pending_review|approved|rejected`，返回 `{ products: ProductWithSkus[] }`：`authenticate({ homeTenantOnly: true })` + `authorize(..., "catalog.read", { platformOnly: true })` + 审计 `catalog.list_platform_products`；走 `platformTx` 读取全租户商品与 SKU。`platform_support` 可列不可审（审核仍为 `catalog.review`，仅 `platform_admin` 可写）。
   - 新增 `test/catalog.test.ts` 用例覆盖跨租户列表、状态过滤、客服可读、商户被拒；重生成 `docs/openapi.json`（54 路径，原 53）。
   - 未改鉴权/CORS/导出端点：导出端点已可用（`GET /platform/tenants/:tenantId/export`），CORS 由同源反代规避。

7. **黑盒测试**
   - Playwright `1.66.1`（`playwright.config.ts` + `e2e/blackbox.spec.ts`），针对已部署 compose 栈运行真实 Chromium：租户端封面/入驻申请 → 运营端登录/审核 → 商户建仓、建商品/SKU、送审、入库 → 运营端商品审核 → 消费者通过 API 下单（`WELCOME` 券）/mock 支付确认 → 商户端订单详情发货 → 全额退款（库存回补）→ 运营端日终对账 + 导出数据包。每步同时断言 UI 与后端状态一致；消费者端本轮无 storefront，用 API 模拟。
   - 证据归档 `docs/adr/evidence/blackbox/`（Playwright JSON/HTML 报告、12 张步骤截图、导出 JSON、`summary.md`）。

8. **门禁**
   - `bun run ci = typecheck（后端+三个前端+e2e）→ lint → build:web → test → acceptance`。
   - GitHub Actions 在 `bun install --frozen-lockfile` 后执行 `bun run verify:openapi`（重新生成 OpenAPI 与客户端并检查无 diff）与 `bun run ci`。`bun run e2e:blackbox` 单独运行（依赖 compose 栈）。

## 代价与风险

- 两个前端只覆盖最小业务闭环，不是完整后台（无消费者商城、无批量操作、无消息中心、无完整权限管理）。
- nginx 直连 HTTP + 同源反代满足本地部署；若未来前后端分域部署，需新增网关/CORS/HTTPS 配置。
- 前端单包产物约 700KB（未做路由级动态加载），本地演示可接受。
- Docker 构建需联网拉取 bun 依赖（`bun install --frozen-lockfile`）；离线环境需预热镜像或改用本机构建产物。
- compose 仅本地形态；云/K8s、托管 Postgres、真实支付渠道仍待 owner 决定（见 `docs/choices-for-owner.md`）。
- `docs/comparison.md` 为公开资料调研（查阅日期 2026-12-24），竞品内部实现细节凡无法由一手来源核实处均标注推断/未验证。

## 修订（W7：本地 compose 部署更新到 W4–W6 代码）

- **范围**：`compose.yaml`、`deploy/Dockerfile.api`、`deploy/Dockerfile.web` 更新到 W4–W6 代码；`compose.yaml`（项目名 `fox-mall`，卷 `fox-mall_foxmall_pgdata`）现为 5 个服务：`postgres`（`postgres:16.13-alpine`，宿主 `${FOX_POSTGRES_PORT:-8000}`，`pg_isready` 健康检查）、`api`（`${FOX_API_PORT:-8010}`，入口 `migrate → seed → main`，真实 Postgres + `app_user`/RLS 双连接，`PAYMENT_PROVIDER=mock`、`MERCHANT_OF_RECORD=platform`、`DB_DRIVER=postgres`、`LOG_FORMAT=json`，`/health/ready` 健康检查）、`web-operator`（8011）、`web-tenant`（8012）与新增 `web-storefront`（`${FOX_STOREFRONT_PORT:-8013}`，`APP=web-storefront`），全部宿主端口仅绑定 `127.0.0.1`，三个前端 `depends_on` api healthy。`Dockerfile.api` / `Dockerfile.web` 构建上下文已包含 `packages/web-storefront`，`APP=web-storefront` 可正常构建。
- **新根命令**：`bun run deploy:local`（`scripts/deploy-local.ts`）依次检查 `docker` 与 `docker compose version`、执行 `docker compose -p <project> up -d --build --wait --wait-timeout 300`、轮询 API `/health/ready`（HTTP 200 且 `{"status":"ready","database":true}`）与三端首页 200，成功后打印含 URL、API、Postgres、演示账号、数据卷说明与停止提示的横幅，失败时输出关键错误与容器日志尾部并退出非 0；支持 `--no-build`、`--help`。`bun run deploy:local:stop`（`scripts/deploy-local-stop.ts`）执行 `docker compose -p <project> down`（不带 `-v`），只停容器、保留卷与数据。两脚本支持 `FOX_COMPOSE_PROJECT`（默认 `fox-mall`）与 `FOX_*_PORT` 覆盖（并读取根 `.env`）；`.env.example` 新增 `FOX_STOREFRONT_PORT=8013`。
- **幂等与数据保留**：重复 `deploy:local` 复用既有卷并幂等迁移/seed，不清空数据；`deploy:local:stop` 不删除卷。默认项目卷为 `fox-mall_foxmall_pgdata`。
- **验证**：在隔离空卷项目 `FOX_COMPOSE_PROJECT=fox-mall-deploytest`（高位端口 `18000/18010–18013`）上验证构建、空 Postgres 卷上迁移（含 `0003_closed_loop`）与幂等 seed、`/health/ready`、三端首页 200、经 nginx `/api` 登录/调用 API、停止保留卷与重启保留数据，验证后仅对隔离项目 `docker compose -p fox-mall-deploytest down -v` 清理；默认项目 `fox-mall` 在已有 `fox-mall_foxmall_pgdata` 卷上（因 8000/8010–8013 被占用而用上述高位端口覆盖）验证迁移/seed、横幅、三端与商城 nginx `/api`。证据见 `docs/adr/evidence/deploy-local/`（`summary.md`、`README.md`、compose config、`docker ps`、curl 结果与运行日志）。
- **未改变**：nginx 配置复用既有 `deploy/nginx` 配置（`/api/` 反代 `api:8080`、SPA fallback、`/healthz`）；`docs/openapi.json` 未变，`verify:openapi` 仍为门禁；`bun run dev`（PGlite + Vite）与 `e2e:blackbox` 不变；仍为本地形态，不含云/K8s/TLS/生产 Postgres 清单（仍待 owner 决定）。compose 与 `bun run dev` 共用 8010–8013 端口，不可同时运行。
