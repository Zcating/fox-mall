# fox-mall

以 Effect v4 重建的 B2B2C 多租户商城后端，外加两个可运行前端与本地一键部署。Phase 0 完成仓库骨架 + 六组实验/ADR；Phase 1 在 `packages/effect-ts` 实现 M1–M5 业务切片、迁移与 seed、验收脚本、OpenAPI、demo 与文档；W3 新增 `packages/web-tenant`（商户端）、`packages/web-operator`（运营端）、共享 `packages/web-core`、`compose.yaml` 本地部署与 Playwright 黑盒测试；W4 补齐完整闭环后端：消费者商城公开只读/注册登录/地址/收藏/评价/跨商户购物车与拆单/支付/收货、订单 `shipped` 状态与承运商/运单号、独立售后退款申请、商户店铺资料与平台内容运营、对账驱动的结算单与提现闭环，以及无需 Docker/Postgres 的 PGlite 本地开发模式。

- 架构决定见 `docs/adr/0001-rebuild-scope-and-layout.md` 至 `0007-event-delivery.md`、`0008-frontends-and-local-deploy.md` 与 `0009-closed-loop.md`（对 ADR-0003/0006 作追加修订）。
- 术语见 `GLOSSARY.md`，待 owner 决定的产品/部署选项与当前占位见 `docs/choices-for-owner.md`。
- Effect v4（4.2.2）真实 API 笔记见 `docs/effect-v4-notes.md`；运行/运维手册见 `docs/runbook.md`。
- 同业对比（Medusa/Mercur、Saleor、Shopware、Spryker、Adobe Commerce）见 `docs/comparison.md`。
- 前端（`packages/web-tenant`、`packages/web-operator`）与本地 compose 部署见下文；OpenAPI 规范 `docs/openapi.json` 为前后端唯一契约。

## 目录

```
packages/effect-ts/           后端唯一项目（Bun + Effect v4）
  src/domain/                 纯领域模型/规则（禁止 import application/infra/transport）
  src/application/            用例/服务接口与核心纯服务（禁止 import infra 具体实现与 transport）
  src/infra/                  Postgres/PGlite、迁移、repos、外部适配器、装配（appLayers.ts）
  src/transport/              HttpApi 定义（Api.ts）、handlers、Bun HTTP server
  src/config/                 环境配置（Config）
  src/main.ts                 入口（先迁移，再启动 HTTP + outbox relay + 优雅停机）
  migrations/                 SQL 迁移（<id>_<name>.ts，默认导出 Effect）
  scripts/                    seed.ts / demo.ts / openapi.ts / lifecycle-check.ts
  test/                       @effect/vitest 测试（PGlite 进程内 + 真 Postgres）
packages/web-core/            共享前端契约（React 19 + Vite 8 + Tailwind v4）
  src/api/schema.d.ts         由 docs/openapi.json 生成的类型（提交；bun run gen:client 重生成）
  src/api/                    openapi-fetch 客户端、统一错误映射、领域类型别名
  src/auth/                   会话存储/校验、SessionProvider（Bearer 令牌 + 角色白名单）
  src/components/auth/        登录封面（内联 SVG + HTML 文案，左封面右 584px 表单）与登录面板
  src/components/shell/       AppShell（218px 可折叠侧栏 + 顶栏 + 退出登录）、RequireAuth
  src/components/ui/          Button/Input/Field/Select/Card/Badge/Table/Dialog/Alert/状态视图
  src/lib/                    cn、金额/时间格式化（整数最小货币单位）
packages/web-tenant/          商户端（8012）：/login、/apply 入驻申请、/products 商品/SKU/多仓库存、/orders 与详情发货/退款
packages/web-operator/        运营端（8011）：/login、/onboarding 入驻审核、/merchants 商户+费率/政策配置、/products 全局商品审核、/reconciliation 对账+导出
compose.yaml                  本地部署：postgres(8000) + api(8010) + web-operator(8011) + web-tenant(8012)
deploy/                       Dockerfile.api / Dockerfile.web / nginx 反代配置
e2e/                          Playwright 黑盒测试（真实浏览器 + API 断言）
playwright.config.ts          黑盒测试配置（报告/证据写入 docs/adr/evidence/blackbox/）
scripts/acceptance/           根级验收脚本（独立可运行）与 run-all.ts
experiments/<id>/             六组 Phase 0 实验（各自独立 bun 包，不在根 workspace）
docs/adr/                     ADR 0001–0009
docs/adr/evidence/<id>/       实验与骨架的原始输出证据
docs/adr/evidence/phase1/     Phase 1 验收证据（每脚本 JSON + 原始输出 + summary）
docs/adr/evidence/closed-loop-backend/ W4 闭环验收 + PGlite 本地开发冒烟原始输出证据
docs/adr/evidence/blackbox/   黑盒测试证据（Playwright JSON/HTML 报告、步骤截图、导出包）
docs/openapi.json             由 Api.ts 生成的 OpenAPI 3.1 规范（103 路径）
docs/runbook.md               运行手册（本地部署/重置、环境变量、RLS、迁移/回滚、outbox 重放、对账异常）
docs/comparison.md            同业对比（含来源链接、查阅日期、推断标注、选型触发条件）
docs/effect-v4-notes.md       Effect v4.2.2 API 实测笔记
.github/workflows/ci.yml      GitHub Actions（bun 1.4.5，verify:openapi + bun run ci）
```

## 前置

- Bun `1.4.5`（根 `package.json` 用 `packageManager: bun@1.4.5` 固定；CI 同样固定）
- Node `26.15.1`（vitest 测试运行在 Node 上）
- Docker（真 Postgres 测试、`bun run demo`、`bun run acceptance` 默认用 testcontainers/`docker` 启动随机宿主端口容器；本机已有 `postgres:16.13-alpine`；验收脚本也可用外部 `DATABASE_URL` 覆盖）

## 5 分钟 demo

```bash
bun install
bun run demo
```

一条命令完成：启动真实 Postgres（Docker，随机端口；若已设置 `DATABASE_URL` 则用该库）→ 迁移 + seed（平台租户/管理员/默认配置）→ 启动真实 HTTP 服务（含 outbox relay）→ 通过真实 HTTP API 走完：

1. 平台管理员登录 → 商户入驻申请（onboarding）→ 平台审核通过（租户激活、资质 verified）
2. 商户管理员登录 → 创建仓库/商品（带 `categoryId`）/SKU → 提交审核 → 平台商品审核通过 → 入库
3. 消费者注册/登录 → 加购物车 → 领券结算下单 → 发起支付（mock 渠道）→ 模拟渠道回调确认
4. 支付确认入账：佣金拆分（默认 5%）与商户应收、outbox 投递 → 自动创建发货单（订单 `fulfilling`）
5. 商户发货：`POST /merchant/orders/:id/deliver` 携带 `{carrier, trackingNo}`（订单与发货单 `shipped`）
6. 全额退款（订单 `refunded`、支付 `refunded`、库存回补）
7. 平台日终对账（渠道流水 ↔ 账本 ↔ 订单净额一致，`matched`，异常 0）→ 结算预览

每一步打印实际 HTTP 输出与关键数值；任一步失败即非 0 退出。替换完整步骤与真实输出见 `docs/adr/evidence/phase1/demo.txt`（Phase 1 交付时归档）。

## 本地一键部署（两个前端 + 后端 + Postgres，空环境可重现）

前置：Docker（Compose v2）、Bun `1.4.5`、Node `26.15.1`。宿主端口仅绑定 `127.0.0.1`，不与其它仓端口冲突：

| 服务 | 宿主端口 | 地址 / 说明 |
|---|---|---|
| postgres | `8000` | `postgres:16.13-alpine`，卷 `fox-mall_foxmall_pgdata` |
| api | `8010` | 容器入口自动 `migrate` → `seed` → 启动 HTTP（含 outbox relay），`/health/ready` |
| operator（运营端） | `8011` | <http://127.0.0.1:8011>，nginx 静态站 + `/api/` 反代 `api:8080` |
| tenant（商户端） | `8012` | <http://127.0.0.1:8012>，同上 |

```bash
docker compose up -d --build --wait
curl http://127.0.0.1:8010/health/ready        # {"status":"ready","database":true}
```

- 商户端 <http://127.0.0.1:8012>：`/login`、`/apply`（提交入驻申请）、`/products`（商品/SKU/多仓库存）、`/orders`（列表/详情、发货、退款）。
- 运营端 <http://127.0.0.1:8011>：`/login`、`/onboarding`（入驻审核）、`/merchants`（商户/资质 + 费率/政策配置）、`/products`（全局商品审核）、`/reconciliation`（日终对账/异常队列/结算预览 + 数据导出）。
- 演示账号：平台管理员 `platform-admin@foxmall.test` / `platform-admin-pass`；平台客服 `platform-support@foxmall.test` / `platform-support-pass`；商户管理员通过 `/apply` 申请，运营端审核通过后即可登录。
- 可选 `.env` 覆盖端口/密钥（模板见 `.env.example`，不创建时使用全部默认值）。重置本地数据、本地 dev、排障见 `docs/runbook.md` 第 0 节。
- 前端与后端同源：浏览器只访问各自前端端口的 `/api/*`，nginx 去前缀反代到 `api:8080`，无需后端 CORS。

### 两个前端如何接入后端

- 类型化客户端：`docs/openapi.json` → `bun run gen:client`（`openapi-typescript`）生成 `packages/web-core/src/api/schema.d.ts`（已提交），运行时用 `openapi-fetch` 请求同源 `/api`；错误统一映射 `ApiRequestError(status, message)`；无 `any`。
- 鉴权：`POST /auth/login`（mock OIDC）→ 会话令牌存 `localStorage`（按端分 key），请求头 `Authorization: Bearer <token>`；`SessionProvider` 启动时以 `GET /auth/me` 复核、401 自动清理；按端限制角色（运营端 `platform_admin`/`platform_support`，商户端 `merchant_admin`/`merchant_support`）。
- 登录封面：保留左封面（`linear-gradient(180deg,#0D2040 0%,#08172D 42%,#040A16 100%)`）+ 右 584px 表单；封面图形为无 `<text>` 的内联 SVG（`packages/web-core/src/assets/auth-cover-art-*.svg`），徽标/品牌/大标语/说明句/底角均为 HTML 元素（`AuthCover.tsx`）；商户端沿用「开店卖货，就这么简单」，运营端沿用「全局一屏，尽在掌握」。
- 编码规范：根 `tsconfig.base.json` strict 系列（`strict` / `noUncheckedIndexedAccess` / `exactOptionalPropertyTypes` 等）对三个前端包与 `e2e` 生效；oxlint 禁止 `any`；依赖精确 pin。

## 黑盒测试（Playwright）

对已部署的本地栈（compose）跑真实浏览器闭环：

```bash
docker compose up -d --build --wait
bun run e2e:blackbox
```

覆盖：租户端登录页（封面 HTML 文案 + 内联 SVG 无 `<text>`）→ 提交入驻申请 → 运营端登录 → 入驻审核通过 → 商户登录建仓/建商品/SKU/送审/入库 → 运营端商品审核通过 → 消费者通过后端 API 下单（`WELCOME` 券）→ mock 支付确认（自动生成发货单，订单 `fulfilling`）→ 商户端订单详情发货（`completed`）→ 全额退款（`refunded`，库存回补 20）→ 运营端日终对账（`matched`，异常 0）+ 选择商户导出数据包。每一步都同时断言 UI 与后端状态一致。

证据归档在 `docs/adr/evidence/blackbox/`：`playwright-report.json`、`html-report/`、`screenshots/01-…12-*.png`、`export/export-<tenantId>.json`、`test-results/`（失败 trace）。最近一次本地运行结果见 `docs/adr/evidence/blackbox/summary.md`。

## 手动启动后端

```bash
docker run --rm -d --name fox-mall-pg -p 127.0.0.1::5432 \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=fox_mall postgres:16.13-alpine
docker port fox-mall-pg 5432/tcp     # 取映射出的 127.0.0.1:<port>

export DATABASE_URL=postgres://postgres:postgres@127.0.0.1:<port>/fox_mall
export APP_DATABASE_URL=postgres://app_user:app_user@127.0.0.1:<port>/fox_mall
bun run --cwd packages/effect-ts migrate
bun run --cwd packages/effect-ts seed
bun run --cwd packages/effect-ts dev     # 也可 bun run --cwd packages/effect-ts start
```

seed 默认平台管理员：`platform-admin@foxmall.test` / `platform-admin-pass`（平台客服 `platform-support@foxmall.test` / `platform-support-pass`）；seed 幂等，不覆盖已修改的配置。详见 `docs/runbook.md` 与 `.env.example`。

无 Docker/Postgres 时可改用 PGlite 本地开发模式（未设置 `DATABASE_URL` 即自动启用）：

```bash
bun run --cwd packages/effect-ts seed     # 迁移 + seed（写入 .data/pglite）
bun run --cwd packages/effect-ts dev      # 默认 127.0.0.1:8080
```

验证：

```bash
curl http://127.0.0.1:8080/health/live     # {"status":"ok"}
curl http://127.0.0.1:8080/health/ready    # {"status":"ready","database":true}；数据库/迁移未就绪返回 503
curl http://127.0.0.1:8080/openapi.json    # 运行时 OpenAPI 文档（与 docs/openapi.json 同源）
```

启动时 `src/main.ts` 先在 `DATABASE_URL`（owner/超级用户）重放迁移，再由 `AppLive` 启动 HTTP 与 outbox relay；`Ctrl+C` / SIGTERM 触发优雅停机（`gracefulShutdownTimeout` 10s），outbox relay finalizer 记录停止日志。请求日志为结构化 JSON（`tenant_id` / `order_id` / `request_id` 注解）；设置 `OTEL_EXPORTER_OTLP_ENDPOINT` 后导出 OTLP traces。

## Phase 1 业务切片

| 切片 | 能力 | OpenAPI 组 |
|---|---|---|
| M1 | mock OIDC/IdP 登录、HMAC 会话、租户解析（`x-tenant` 头或子域名）、RBAC、跨租户拒绝与审计、平台租户开通（幂等）、消费者注册 | `auth`、`platformTenants` |
| M2 | 商品/SKU/仓库、商品审核、库存入库/预占/确认/释放/回补、库存流水 | `catalog`、`merchantCatalog` |
| M3 | 购物车、结算（幂等、优惠券）、订单状态机、支付发起、mock 渠道回调（验签/幂等/乱序缓冲/状态机）、复式账本分账、退款（全额/部分/超时）、发货单（outbox 消费） | `cart`、`orders`、`payments` |
| M4 | 日终对账（渠道/账本/订单净额、异常队列、结算预览、幂等）、租户数据导出、outbox 租户/平台查询与死信重放 | `reconciliation` |
| M5 | 商户入驻申请→审核→激活/拒绝、资质管理、商户汇总、平台/商户配置（佣金、结算周期、退款政策、优惠券规则） | `onboarding`、`platformMerchants`、`configAdmin` |

- 分层边界由 `.oxlintrc.json` 的 `no-restricted-imports` 机械强制；错误只在 transport 边界映射为 HTTP（`src/transport/http/errors.ts`）；金额一律整数最小货币单位；领域状态机只由显式事件推进。
- 租户隔离：37 张租户表启用并强制 Postgres RLS（策略 `tenant_id = current_setting('app.tenant_id', true)`），应用请求走 `app_user` 连接（每租户事务 `set_config`）；平台操作走 owner 连接 + `authorize` + 审计。全局表清单（4 张基础表 + W4 新增 6 张内容表，共 10 张）由 `test/schema-rls.test.ts` 守卫。
- 配置化不改代码：平台默认 + 商户覆盖（`commission_bps`、`settlement_cycle`、`refund_policy`、`coupon_rules`），默认值见 `src/domain/config.ts` 与 `docs/choices-for-owner.md`。

## W4 完整闭环后端（消费者商城 / 售后 / 结算提现 / PGlite 本地开发）

详见 `docs/adr/0009-closed-loop.md`（对 ADR-0003/0006 的追加修订）与 `docs/runbook.md` 第 7.1–7.2 节。

| 能力 | 接口组 | 说明 |
|---|---|---|
| 公开只读商城 | `storefront` | `/storefront/home|categories|products|products/:id|shops|shops/:slug|activities|activities/:id`；只读事务 + 显式公开字段 + 可见性/时间窗过滤（未审核商品、下架 SKU、停用商户、未启用类目不出现；评价作者脱敏） |
| 消费者注册/登录 | `storefrontAuth` | `/storefront/auth/register|login`（平台租户 `customer` 角色，兼容 `/auth/me`） |
| 消费者个人中心 | `customer`（挂在 `/storefront/*`） | 地址簿 CRUD/设默认、收藏、跨商户购物车与有效券试算、拆单结算、订单列表/详情/支付与 mock 确认/取消未支付/确认收货、退款申请与记录、订单商品评价 |
| 商户店铺与售后 | `merchantStorefront` | `/merchant/shop-profile` GET/PUT、`/merchant/refund-requests` 列表/详情/同意/拒绝（`refund.decide`） |
| 商户资金 | `merchantFinance` | `/merchant/finance/balance`、结算单/提现列表、提现申请（`finance.manage`） |
| 平台内容运营 | `platformContent` | `/platform/categories`、`banners`、`recommendation-slots`、`activity-sections` CRUD（`storefront.manage`，平台客服只读） |
| 平台资金 | `platformFinance` | `/platform/finance/settlements` 列表/确认、`/platform/finance/withdrawals` 列表/同意/拒绝（`finance.manage`，平台客服只读） |
| 既有组最小扩展 | `merchantCatalog` / `orders` / `platformMerchants` | 创建商品要求有效二级类目 `categoryId`、新增 `PUT /merchant/products/:id`；`POST /merchant/orders/:id/deliver` 必填 `{carrier, trackingNo}`；商户列表返回 `shop` 资料 |

- **数据模型**（迁移 `0003_closed_loop.ts`，可重放幂等）：租户表 30→37（`shop_profiles`、`customer_addresses`、`customer_favorites`、`customer_reviews`、`refund_requests`、`settlement_statements`、`withdrawals`）；全局表 4→10（`categories` 两级类目树含默认根/二级、`banners`、`recommendation_slots` + `recommendation_items`、`activity_sections` + `activity_section_products`）；既有表新增 `products.category_id`（回填默认二级类目）、`shipments.carrier/tracking_no` + `shipped` 状态、`orders` 收货地址快照列与 `shipped` 状态、账本 `kind` 增加 `settlement`/`withdrawal`、账户增加 `merchant_balance`/`merchant_payout`。
- **订单状态机**：`created → pending_payment → paid → fulfilling → shipped → completed`（另有 `cancelled`/`refunding`/`refunded`）。支付后 outbox `order.paid` 自动建发货单并推进 `paid → fulfilling`；商户发货 `POST /merchant/orders/:id/deliver`（`{carrier, trackingNo}` 非空）→ `shipped`（事件 `shipment.shipped`，发货单记录承运商/运单号）；消费者 `POST /storefront/orders/:tenantId/:orderId/confirm-receipt` → `completed`（`shipment.delivered`，重复调用幂等，非 `shipped` 返回 422）；取消仅限未支付订单；可退款状态扩展为 `paid/fulfilling/shipped/completed`。
- **售后申请**：独立 `refund_requests`（`pending → approved/rejected`），消费者申请不改订单/账本；商户同意才调用既有 `RefundService`（走退款政策/库存回补/账本冲回，累计可退上限 = 已支付 − 已退 − 其他 pending 申请），幂等键防重；拒绝需 `note` 且不动账本/库存；既有商户直退与超时退款保持不变。
- **结算与提现（复式账本扩展）**：对账 run `matched` 时自动生成 pending 结算单（金额 = `merchant_receivable` 账本净额 − 该商户 pending 结算单合计，≤0 不建单；重跑对账不重复建单，异常日不建单）；平台确认结算单 → 过账借 `merchant_receivable` / 贷 `merchant_balance`（幂等键 `settlement:<id>`）；商户提现申请以 `merchant_balance − requested 提现合计` 为可用余额（锁 `shop_profiles` 串行化并发）；平台同意提现 → mock 打款 `MOCK-PAYOUT-<id>` 并过账借 `merchant_balance` / 贷 `merchant_payout`（幂等键 `withdrawal:<id>`），拒绝需 `note` 且不动账本。**已结算后退款边界**：退款只冲回 `merchant_receivable`（可为负），不自动扣 `merchant_balance`、不冻结提现；负值由未来销售应收在后续结算单抵消。
- **权限**：新增 `storefront.read`、`storefront.manage`、`finance.read`、`finance.manage`、`refund.decide`、`customer.profile`；`platform_admin`/`merchant_admin` 可写，`platform_support`/`merchant_support` 对相应组只读（写 403），`customer` 仅本人数据与商城操作。
- **PGlite 本地开发模式**：未设置 `DATABASE_URL` 或 `DB_DRIVER=pglite` 时使用进程内 PGlite（单连接、持久化 `PGLITE_DATA_DIR`，默认 `.data/pglite`），无需 Docker/Postgres：

```bash
bun run --cwd packages/effect-ts seed     # 首次：迁移 + 幂等 seed（平台租户/管理员/客服/默认配置）
bun run --cwd packages/effect-ts dev      # 默认 http://127.0.0.1:8080；自动迁移 + HTTP + outbox relay
curl http://127.0.0.1:8080/health/ready   # {"status":"ready","database":true}
```

  设置 `DATABASE_URL`（或 `DB_DRIVER=postgres`）时仍走原 Postgres `app_user` + RLS 双连接路径，`compose.yaml`、`test:pg` 与 Docker 验收不变。PGlite 单连接、写事务串行、无 RLS 强制，仅用于本地开发/演示（租户隔离依赖 `TenantTx` + 显式 `tenant_id` 过滤与越权测试）。

## 验收

```bash
bun run acceptance                 # 依次运行 scripts/acceptance/*.ts 并归档证据
bun run scripts/acceptance/inventory-concurrency.ts   # 也可单脚本独立运行
```

| 脚本 | 验收点 |
|---|---|
| `scripts/acceptance/inventory-concurrency.ts` | 100 并发抢最后 1 件库存（真实 HTTP + 真实 Postgres）：恰好 1 单成功、无负库存、订单/库存一致 |
| `scripts/acceptance/cross-tenant-isolation.ts` | ≥10 个跨租户读/写/列表/聚合/导出/配置/对账/outbox/审计越权用例 100% 被拒，列表与导出不泄漏他租户数据 |
| `scripts/acceptance/payment-callback.ts` | 同一支付 100 次回调（重复/乱序）+ 坏签名/缺签名：订单一致、仅 1 次账本过账（借贷平衡）、仅 1 张发货单 |
| `scripts/acceptance/ledger-property.ts` | ≥100,000 次随机账本操作守恒性质测试 + 真实链路的支付/退款日终对账与 mock 渠道一致 |
| `scripts/acceptance/refund-consistency.ts` | 全额/多次部分/超时退款：库存、订单金额、佣金冲回、账本分录、渠道流水一致 |
| `scripts/acceptance/config-behavior.ts` | 改配置不改代码：佣金比例、退款政策、结算周期、优惠券规则改变真实行为（含越界值拒绝/恢复） |
| `scripts/acceptance/closed-loop.ts` | W4 完整闭环（真实 HTTP + 真实 Postgres）：公开只读/消费者注册登录 → 地址/收藏 → 两商户跨店购物车与券试算 → 拆单结算（幂等重放）→ mock 支付确认与 outbox 发货单 → 商户发货 `shipped`（承运商/运单号）→ 确认收货 `completed` → 评价 → 售后退款申请同意/拒绝 → 对账 `matched` 自动结算单 → 平台确认结算 → 提现申请/打款/拒绝 → 内容与店铺资料；含角色 403 与越权断言 |

每个脚本输出可读断言摘要与最终 `ACCEPTANCE_RESULT` JSON，并在 `docs/adr/evidence/phase1/<name>.json` 写入结构化结果；`run-all.ts` 额外归档每个脚本原始 stdout/stderr 到 `<name>.txt` 并生成 `summary.json` / `summary.md`。

最近一次本地运行（2026-12-24，`bun run acceptance`，全部 PASS）：

- 库存并发：100 并发抢最后 1 件 → HTTP 200×1、422×99；库存 `onHand=1, reserved=1, available=0`，无负库存；订单 1 单；库存流水 2 条无负值。
- 跨租户隔离：22 个越权/RBAC 用例全部被拒（403/404，0 个 2xx）；30 项非泄漏聚合检查全部通过，`leaks=[]`；无部分写入。
- 支付回调：100 次并发重复/乱序签名回调全部 200（`applied=3, duplicate=97`），坏签名/缺签名 422；`payment.captured` 单次账本过账（10000 = 500 佣金 + 9500 商户应收，借贷平衡）、1 笔渠道流水、1 张发货单；订单 `fulfilling`、支付 `captured`。
- 账本属性：120,000 次随机操作 / 17,689 订单 / 102,311 次退款 / 4,972,027 项守恒检查，0 违例；真实链路 3 单（含部分/全额退款）对账 `matched`，渠道=账本=订单净额 9000，结算预览商户 8550 / 佣金 450 / 退款 6000。
- 退款一致性：全额/两次部分/全额补退/超时退款（提前被拒 422、到期后成功）；库存时间线 7→8→8→9→10，退款后渠道净额与账本净额均为 0，借贷平衡，累计退款 15000。
- 配置行为：佣金 500→平台 800→商户覆盖 1200→清除回 800 实际入账 800/1200/800；非法值 400；关闭部分退款后 422 且全额退款不回补库存；结算周期 T+1(2026-12-25)→T+0(2026-12-24)→weekly(2026-12-28)；自定义券 `SAVE1000` 减 1000、禁用后下单 400。
- W4 闭环（`closed-loop.ts`）：2 商户 / 3 单全部支付（`shippedOrders=1, completedOrders=1, reviewCount=1`）；2 个售后退款申请（同意 1 全额退款并回补库存、拒绝 1 不改订单/账本）；两次对账均 `matched`、异常 0；商户 A 结算单确认 7125（应收 7125→余额 7125），提现打款 3562（`MOCK-PAYOUT-<id>`，余额 3563），另一笔提现拒绝且余额不变；商户 B 待结算 2850；`ledgerInvariantsHold=true`；平台客服在结算确认/提现同意/创建 banner 上均为 403。

W4 单元/集成测试：`bun run --cwd packages/effect-ts test:pglite` 11 个测试文件 / 71 项通过（新增 `storefrontRead.test.ts`、`closedLoopStorefront.test.ts` 8 项、`closedLoopFinance.test.ts` 9 项；`migrations.postgres.test.ts` 与 `test:pg` 需 Docker 保留）。PGlite 本地冒烟证据见 `docs/adr/evidence/closed-loop-backend/`。

完整数字与原始输出见 `docs/adr/evidence/phase1/summary.md`、`summary.json` 及各 `<name>.json` / `<name>.txt`。

## 门禁与 CI

```bash
bun install
bun run ci              # typecheck（后端 + 三个前端包 + e2e）→ lint → build:web → test → acceptance
bun run typecheck       # strict + noUncheckedIndexedAccess + exactOptionalPropertyTypes 等；含 e2e
bun run lint            # oxlint：no-restricted-imports 强制分层边界 + 禁止 any；覆盖后端/前端/e2e
bun run build:web       # 构建 web-tenant / web-operator（Vite 8 + Tailwind v4）
bun run test            # vitest（PGlite + 真 Postgres 迁移）+ bun test（web-core 会话/格式化、两端标签映射）
bun run acceptance      # 验收脚本（每个脚本独立启动随机端口 Postgres + 真实服务子进程）
bun run verify:openapi  # 重新生成 docs/openapi.json 与前端类型客户端并检查无 diff（CI 执行）
bun run e2e:blackbox    # Playwright 黑盒（需先 docker compose up；不在 bun run ci 内）
```

`bun run ci` 在 GitHub Actions（`.github/workflows/ci.yml`，bun 1.4.5）执行，前置 `bun run verify:openapi`；ubuntu runner 使用自带 Docker 启动随机端口容器；目标总时长 ≤ ~20 分钟。

## OpenAPI 与前端类型化客户端

- 规范文件：`docs/openapi.json`（OpenAPI 3.1.0，103 路径，含 W4 商城/售后/资金/内容 7 个新组），由 `bun run openapi` 通过 `OpenApi.fromApi(Api)` 从 `packages/effect-ts/src/transport/http/Api.ts` 生成；服务运行时同样暴露 `GET /openapi.json`。
- 前端类型化客户端（已实现）：`bun run gen:client` 用 `openapi-typescript` 从 `docs/openapi.json` 生成 `packages/web-core/src/api/schema.d.ts`（提交到仓库），`packages/web-core/src/api/client.ts` 用 `openapi-fetch` 封装（`Authorization: Bearer`、统一错误 `ApiRequestError`、401 广播清理会话）；`packages/web-core/src/api/types.ts` 从生成类型导出 `LoginResponse`、`ProductWithSkus`、`OrderView`、`ReconciliationDetail`、`ExportBundle` 等别名。后端改 API 后：`bun run openapi && bun run gen:client` 并提交两份产物（CI `verify:openapi` 防漂移）。
- 也可选用后端共享 Effect Schema 的 `HttpApiClient`（`effect/http-api`），当前前端未采用以保持前端包与 Effect 运行时解耦。

## 实验（不属于 `bun run ci`）

每个实验是 `experiments/<id>/` 下的独立 bun 包（不在根 `workspaces` 中，依赖精确 pin，各自 `bun.lock`），避免 v3/v4 等依赖冲突。进入实验目录安装并按其 `README.md` 运行：

```bash
cd experiments/e1-version-compat && bun install && bun run <script>
```

| 实验 | 主题 | ADR | 证据 |
|---|---|---|---|
| `experiments/e1-version-compat` | Effect v4/v3、SQL 层、HTTP 层与工具链兼容 | `docs/adr/0002-version-and-ecosystem.md` | `docs/adr/evidence/e1-version-compat/` |
| `experiments/e2-tenant-isolation` | 租户隔离：RLS vs 应用层强制 | `docs/adr/0003-tenant-isolation.md` | `docs/adr/evidence/e2-tenant-isolation/` |
| `experiments/e3-inventory-concurrency` | 最后一件库存 100 并发 | `docs/adr/0004-inventory-concurrency.md` | `docs/adr/evidence/e3-inventory-concurrency/` |
| `experiments/e4-payment-callback` | 支付回调幂等/乱序/坏签名/30 分钟故障 | `docs/adr/0005-payment-callback.md` | `docs/adr/evidence/e4-payment-callback/` |
| `experiments/e5-ledger` | 复式账本属性测试（≥10 万随机操作） | `docs/adr/0006-ledger.md` | `docs/adr/evidence/e5-ledger/` |
| `experiments/e6-event-delivery` | outbox vs 直接调用、故障补偿与重放 | `docs/adr/0007-event-delivery.md` | `docs/adr/evidence/e6-event-delivery/` |

## 同业对比

见 `docs/comparison.md`（中文）：Medusa/Mercur、Saleor、Shopware，附 Spryker / Adobe Commerce；维度覆盖多租户、商品与库存并发、支付回调幂等、复式账本、outbox/事件投递、Effect v4 架构、可测性与部署，并列出我们的取舍、差距与何时重新选型。每条公开来源附链接与查阅日期，推断处单独标注。

## 已知边界与待 owner 决定

- 不接真实支付渠道（仅 mock 适配器）；不包含 K8s/云清单；W4 已补齐消费者商城后端 API（公开只读/账户/地址收藏评价/购物车拆单/收货/售后/结算提现），但消费者端前端页面未做（W5），黑盒 e2e 仍以 API 模拟消费者下单/支付；商户端/运营端仅做最小适配（商品创建默认类目、发货承运商/运单号输入、`shipped` 标签）。
- `MERCHANT_OF_RECORD` 当前仅实现 `platform`（平台收钱再分账）；`merchant` 模式影响与改动点见 `docs/choices-for-owner.md` 第 5 节。
- 对账异常处理为人工核对流程（Phase 1 不提供自动冲正接口）；详见 `docs/runbook.md`。
- 其余 owner 待决事项与当前占位见 `docs/choices-for-owner.md`。
