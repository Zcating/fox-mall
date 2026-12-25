# CI 门禁清单（ci-speed / baseline）

版本基准：`bun@1.4.5`，根 `package.json` 的 `ci` 脚本与 `.github/workflows/ci.yml`。
生成日期：2026-12-25。只读分析，未运行测试、Docker 或修改源码。

## 1. 执行顺序与门禁明细

### 1.1 顶层执行顺序

`.github/workflows/ci.yml:10-21` 只有一个 job `ci`（`timeout-minutes: 25`），步骤顺序：

1. `actions/checkout@v4`
2. `oven-sh/setup-bun@v2`，`bun-version: 1.4.5`
3. `bun install --frozen-lockfile`
4. `bun run verify:openapi`（**不在** `bun run ci` 内部，在 workflow 中先跑）
5. `bun run ci`

根 `package.json:10`：

```
bun run ci = bun run typecheck && bun run lint && bun run build:web && bun run test && bun run acceptance
```

全部用 `&&` 串联，**任一阶段失败后续阶段不会执行**（fail-fast）。`verify:openapi` 在 CI 中位于 `ci` 之前，失败则整个 `ci` 不跑。

### 1.2 门禁表（按实际顺序）

| # | 门禁 | 精确命令 | 捕获的失败 | 依赖 |
|---|------|----------|------------|------|
| 0 | 安装（前置） | `bun install --frozen-lockfile` | lockfile 与 package.json 不一致、依赖无法解析 | 网络（npm registry）、磁盘 |
| 1 | OpenAPI 漂移 | `bun run verify:openapi` = `bun run openapi && bun run gen:client && git diff --exit-code -- packages/web-core/src/api/schema.d.ts docs/openapi.json` | 路由/契约改动后未重新生成 `docs/openapi.json` 或 `packages/web-core/src/api/schema.d.ts`；生成物被手改 | 仅 node_modules + git 工作区；会**写回**两个被跟踪文件；不联网、不需要 DB |
| 2 | 类型检查（各包） | `bun run typecheck` = `bun run --filter './packages/*' typecheck && bun run typecheck:e2e`；各包脚本 `tsc -p tsconfig.json --noEmit` | TS 类型错误（`tsconfig.base.json` 开启 `strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes`、`noUnusedLocals/Parameters`、`noPropertyAccessFromIndexSignature`、`verbatimModuleSyntax`、`erasableSyntaxOnly` 等） | node_modules；`web-core` 依赖已提交的 `src/api/schema.d.ts`；不联网、不需要 DB/Docker |
| 2a | typecheck: effect-ts | `bun run --cwd packages/effect-ts typecheck`（经 filter） | `src` + `test` + `migrations` + `scripts` + `vitest.config.ts` 类型错误 | 同上 |
| 2b | typecheck: web-core | `bun run --cwd packages/web-core typecheck` | `src` 类型错误（含 `schema.d.ts` 契约类型）；注意 web-core 用 TS 5.9.3，其余用 7.1.2 | 同上 |
| 2c | typecheck: web-storefront / web-tenant / web-operator | 同上三个包 | 各自 `src` + `vite.config.ts` 类型错误 | 同上 |
| 2d | e2e 类型检查 | `bun run typecheck:e2e` = `tsc -p e2e/tsconfig.json --noEmit` | `e2e/**/*.ts` 与 `playwright.config.ts` 类型错误 | node_modules（含 `@playwright/test`） |
| 3 | Lint | `bun run lint` = `oxlint -c .oxlintrc.json packages/effect-ts/src packages/effect-ts/test packages/web-core/src packages/web-storefront/src packages/web-tenant/src packages/web-operator/src e2e` | `typescript/no-explicit-any`（全局，`.oxlintrc.json:92`）；分层导入约束 `no-restricted-imports`：domain 禁止引用 application/infra/transport/config/effect sql/http/platform/fastify，application 禁止 infra/transport/config/sql/http，infra 禁止 transport/http-api/fastify，config 禁止 application/infra/transport/sql/http（`.oxlintrc.json:2-90`） | 仅 oxlint + 源码；不覆盖 `scripts/`、根配置、`e2e` 外的脚本 |
| 4 | 前端构建 | `bun run build:web` = `bun run --filter './packages/web-*' build`；web-core 的 build 是 `echo ...` 空操作；web-storefront/web-tenant/web-operator 为 `vite build` | 打包/Bundler 失败：无法解析的导入/资源、CSS/Tailwind 解析错误、Vite 插件配置错误、产物输出失败 | node_modules；不需要 DB/Docker/网络；不调用 `tsc`，所以纯类型错误不会拦住 build |
| 5 | 测试 | `bun run test` = `bun run --filter './packages/*' test` | 见 1.3：effect-ts 的 `vitest run`（12 个测试文件）+ 4 个 web 包 `bun test` | node_modules；PGlite 纯进程内；**唯一需要 Docker 的是 `migrations.postgres.test.ts`**（testcontainers 拉起 `postgres:16.13-alpine`，首次需拉镜像→网络） |
| 6 | 验收 | `bun run acceptance` = `bun run scripts/acceptance/run-all.ts` | 8 个端到端验收脚本的真实 HTTP 断言失败或缺少 `ACCEPTANCE_RESULT` | `run-all.ts` 逐个串行 `bun run scripts/acceptance/<file>`；每个脚本 `startStack()`：未设 `DATABASE_URL` 时 `docker run ... postgres:16.13-alpine`（本地随机端口），否则用外部 Postgres；随后迁移 + seed + 启动 `src/main.ts` + 轮询 `/health/ready`。需要 Docker（或外部 `DATABASE_URL`）、Node/Bun、本地空闲端口；Docker 首次拉镜像需网络 |

`bun run --filter './packages/*'` 覆盖 5 个包：`effect-ts`、`web-core`、`web-storefront`、`web-tenant`、`web-operator`。

### 1.3 test 阶段细分

**effect-ts：`vitest run`（`packages/effect-ts/package.json:16`，`vitest.config.ts` include `test/**/*.test.ts`，`testTimeout/hookTimeout=120_000`），12 个文件：**

| 文件 | 覆盖内容 | DB/服务 |
|------|----------|---------|
| `test/catalog.test.ts` | 商品创建幂等/生命周期/权限/状态规则；仓库校验与唯一性；入库/预留/确认/释放/退货/流水一致性；平台跨租户商品列表与访问控制 | PGlite（`TestCoreBaseLive`） |
| `test/closedLoopFinance.test.ts` | 结算单生成/平台确认/重复确认；商户余额字段与角色可见性；提现请求校验/去重/审批拒绝与记账；退款不影响余额、负应收延迟结算；账本不变量；内容管理 RBAC/审计；店铺资料租户隔离 | PGlite（`TestDbLive` + `TestAppConfigLive`） |
| `test/closedLoopStorefront.test.ts` | 跨商户购物车分组与优惠券预览、非法条目拒绝；按商户拆单/优惠应用/幂等回放；支付捕获、outbox 发货、交付、确认收货状态机；未支付取消与支付/发货后拒绝取消；完成订单评价与公开展示；退款申请金额/幂等/上限、商户同意/拒绝；角色与租户边界 | PGlite |
| `test/health.test.ts` | `/health/live`、`/health/ready`（DB 探针成功/失败 mock）；`HttpApiLive` web handler 的 `/health/live` 与 `/openapi.json` | PGlite（`TestDbLive`） |
| `test/identity.test.ts` | 平台创建商户幂等/冲突/校验；mock IdP 登录、token 认证、租户解析；RBAC 拒绝与审计；跨租户审计访问拒绝；待审核商户 onboarding 状态迁移；顾客注册 | PGlite（`TestCoreBaseLive`） |
| `test/migrations.pglite.test.ts` | PGlite 迁移在空库应用且可重复执行；迁移记录与 `app_meta` baseline | PGlite |
| `test/migrations.postgres.test.ts` | **真实 Postgres**（testcontainers `GenericContainer("postgres:16.13-alpine")`）空库迁移列表 `[[1,"baseline"],[2,"phase1_schema"],[3,"closed_loop"]]`、二次迁移为空、`app_meta`/`effect_sql_migrations` 内容 | **Docker + testcontainers + 网络拉镜像**（`testcontainers` 名称随机，运行后 stop） |
| `test/onboarding.test.ts` | ConfigService：平台默认 → 租户覆盖优先级、清除恢复、非法值/键校验、商户支持写拒绝并审计、平台管理员跨租户写、各类配置生效；OnboardingService：申请创建/幂等/冲突/校验、审批激活、拒绝、审批后拒绝、未知申请、列表过滤、商户列表与资质更新权限 | PGlite（`TestCoreBaseLive`） |
| `test/orders.test.ts` | 主链路 cart→checkout→pay→capture→outbox shipment→deliver；重复回调去重；乱序回调缓冲级联、过期/非法回调拒绝；全额退款（交付后）冲销佣金/应收并回补库存；部分退款按比例冲销与状态恢复；超时退款截止前拒绝、截止后成功；配置覆盖改变佣金并禁用部分退款；取消订单释放库存、空购物车拒绝 | PGlite（`TestCoreLive`） |
| `test/reconciliation.test.ts` | 对账干净日匹配且幂等；不一致日记录异常类型；对账运行读取的租户隔离与角色权限；租户导出包按租户隔离与范围校验；失败事件死信、平台管理员重投、租户列表隔离 | PGlite（`TestCoreBaseLive`） |
| `test/schema-rls.test.ts` | 表清单（全局 10 + 租户 37）、租户表 `tenant_id`/索引/强制 RLS/策略、角色属性等 schema guard | PGlite |
| `test/storefrontRead.test.ts` | 公开橱窗读取的可见性、过滤、排序、分页；顾客地址/收藏/已完成订单评价管理 | PGlite（`TestCoreLive`） |

除 `migrations.postgres.test.ts` 外全部使用 `@effect/sql-pglite` 进程内 PGlite（`test/support/testLayers.ts` 的 `TestDbLive`/`TestCoreBaseLive`/`TestCoreLive`），不依赖外部服务、不读写共享数据库文件（`pgliteDataDir` 仅配置字段，`PgliteClient.layer()` 内存实例）。

**web 包 `bun test`（5 个文件）：**

| 文件 | 覆盖内容 |
|------|----------|
| `packages/web-core/src/lib/format.test.ts` | `formatCents`、`bytesToCents`、`formatBps`、`formatDate`/`formatDateTime`（UTC）纯函数 |
| `packages/web-core/src/auth/session.test.ts` | `sessionFromLogin`、`parseSession`、session store 读写/过期/清理/清除 |
| `packages/web-storefront/src/lib/labels.test.ts` | 订单状态中文标签与色调、订单能力判定（支付/取消/确认收货/申请退款/评价）、优惠券不可用原因文案、banner 链接、地址格式化、商品列表搜索参数解析 |
| `packages/web-tenant/src/lib/labels.test.ts` | 租户端订单/商品/退款原因/退款申请/结算/提现状态标签与色调完整性 |
| `packages/web-operator/src/lib/labels.test.ts` | 运营端申请/商品/对账/资质/异常类型/内容/类目/结算/提现状态标签与色调完整性 |

全部为纯函数测试，无网络、无 DB、无 Docker。

## 2. 依赖图与并行约束

### 2.1 真正独立（只读源码/依赖，不写工作区）

- `lint`、各包 `typecheck`、`typecheck:e2e`、web 包 `bun test`、effect-ts 中 11 个 PGlite 测试文件：彼此独立，只依赖 `bun install` 完成。
- `build:web` 与 `lint`/`typecheck` 相互独立：Vite 直接打包 `src`，不消费 `tsc` 产物，也不依赖 web-core 的 `build`（web-core build 只是 echo）。`build:web` 与 `test` 相互独立。
- 注意 `web-core` 的 `typecheck` 依赖已提交的 `packages/web-core/src/api/schema.d.ts`；如果 schema 缺失或与 `Api.ts` 不一致，会影响 `web-core` typecheck（以及引用契约类型的消费方），但不影响 `lint`/`build:web`/纯函数测试。

### 2.2 需要构建产物 / 特殊前置

- 没有门禁消费 `build:web` 产物；`build:web` 是独立的门禁，其 `dist` 输出不被后续测试或验收使用（验收直接 `bun run src/main.ts` 运行 TS 源码）。
- `verify:openapi` 需要 git 工作区对 `docs/openapi.json`、`packages/web-core/src/api/schema.d.ts` 干净；它会执行 `bun run openapi`（写 `docs/openapi.json`，`packages/effect-ts/scripts/openapi.ts`）与 `gen:client`（`openapi-typescript ../../docs/openapi.json -o src/api/schema.d.ts`）。
- `test` 中 `migrations.postgres.test.ts` 需要 Docker（testcontainers），其余 11 个不需要。
- 所有 acceptance 脚本需要 Docker Postgres（未提供外部 `DATABASE_URL` 时）并执行迁移 + seed + 启动应用。

### 2.3 会写共享状态的冲突点

1. **`verify:openapi` 写文件**：与同一工作区上的 `typecheck`/`build:web`/`test`/`acceptance` 并行时可能产生读写竞争（重写 `docs/openapi.json`、`packages/web-core/src/api/schema.d.ts`）。并行方案应为它准备独立 checkout，或在其它读取者之前串行完成。
2. **`run-all.ts` 证据文件**：`evidenceDir = docs/adr/evidence/phase1`（`scripts/acceptance/run-all.ts:28`），每个脚本 `archiveResult` 写 `<name>.json`，`run-all` 写 `<name>.txt`、`summary.json`、`summary.md`。**两套 `run-all` 并行运行会互相覆盖这些文件**（而且目录不是 `ci-speed` evidence 目录）。脚本内部 `archiveResult` 也写同一目录。
3. **acceptance 与 Docker Postgres**：
   - 每个脚本 `startStack()` 未设 `DATABASE_URL` 时都新建独立容器（容器名 `fox-mall-acc-<pid>-<随机>`，`harness.ts:134`；镜像 `postgres:16.13-alpine`，`harness.ts:156`；映射到随机本地端口），彼此 DB 隔离，可并行（受 Docker 资源和拉镜像限制）。
   - 若通过外部 `DATABASE_URL` 共享同一数据库，则 8 个脚本**不是设计为共享/并发**：seed 会重复执行且平台级配置、对账日数据、固定标识会互相影响（见第 3、5 节）。
4. **effect-ts 测试与 acceptance 的 Docker**：可并行，容器各自独立；但 `migrations.postgres.test.ts` 与 8 个 acceptance 容器同时拉 `postgres:16.13-alpine` 可能放大网络/资源压力。
5. **`run-all` 内部顺序**：`run-all.ts:16-25` 固定 8 个脚本顺序，`run-all.ts:165-167` 串行 `for` 循环，不是并行。拆分为多个并行 job 时需保持每个脚本独立环境（或各自独立数据库）。

### 2.4 并行化结论（最小安全切分）

- 可任意并行且互不写共享文件：`lint`、`typecheck`（各包 + e2e）、`build:web`、web `bun test`、effect-ts vitest。
- 若把 effect-ts vitest 拆成“PGlite 11 文件”和“postgres 1 文件”，语义不变（原来也是同一 vitest 进程里的不同测试文件），但要注意 `vitest run` 的 CLI 过滤表达式保持 12 个文件都被覆盖。
- acceptance 并行应按“每脚本独立 Docker 容器/独立数据库”拆；不要用单一共享外部 DB 同时跑多个脚本。`config-behavior` 必须与其他共享 DB 的脚本串行（或单独 DB），因为它改平台级配置。
- `verify:openapi` 单独串行（或独立 checkout）；不要与同一工作区的其他 Gate 并行写/读这两个生成文件。

## 3. 每个 acceptance 脚本明细

公共事实（`scripts/acceptance/support/harness.ts`）：

- `startStack()`（`harness.ts:212-312`）：
  - 若 `process.env.DATABASE_URL` 存在且非空 → 使用外部 DB（`externalDatabaseUrls()`，`harness.ts:196-210`）；`APP_DATABASE_URL` 可选，缺省时把 `DATABASE_URL` 的用户信息替换为 `app_user:app_user`（`harness.ts:204-209`）。
  - 否则 `startDockerPostgres()`（`harness.ts:129-194`）总是 `docker run --rm -d --name fox-mall-acc-<pid>-<rand> -p 127.0.0.1::5432 ... postgres:16.13-alpine`，等待容器 healthy（最多 90s），再 `docker port` 取随机端口。`stop()` 会 `docker rm -f`（`harness.ts:233-237, 289-301`）。
  - 固定应用环境：`PAYMENT_PROVIDER=mock`、`PAYMENT_WEBHOOK_SECRET=acceptance-webhook-secret`、`MERCHANT_OF_RECORD=platform`、`SESSION_SECRET=acceptance-session-secret`、`SESSION_TTL_SECONDS=86400`、`OUTBOX_POLL_MS=25` 等（`harness.ts:218-231`）；应用端口用 `findFreePort()` 随机分配（`harness.ts:118-127`）。
  - 先执行 `bun run scripts/seed.ts`（`harness.ts:239-246`），再 `bun run src/main.ts`（`harness.ts:248-253`），轮询 `GET /health/ready` 直到 `{status:"ready"}`，超时 60s（`harness.ts:269-281`）。
  - 失败时清理：seed 失败/ready 超时会停止服务并删除容器（`harness.ts:243-246, 282-285`）；正常 `finally` 调 `stack.stop()`。
- `uniqueSuffix()` = `Date.now().toString(36) + random`（`harness.ts:431-432`）；固定常量种子账号见 `harness.ts:50-68`。
- 所有脚本最终成功路径都调用 `archiveResult(name, result)` 打印 `ACCEPTANCE_RESULT <name> <json>` 并写 `docs/adr/evidence/phase1/<name>.json`（`harness.ts:434-441`）；`run-all.ts` 解析该行，任何异常/断言失败会使进程非 0 退出，且没有 `ACCEPTANCE_RESULT` 会被判 `NO RESULT`（`run-all.ts:118, 168`）。

| 脚本 | 断言要点 | 固定标识/幂等与共享 DB 影响 |
|------|----------|------------------------------|
| `seed-accounts.ts` | 旧种子账号密码被拒（400/401）；`SEED_ADMIN` 登录 userId=`platform-admin-user`、角色 `platform_admin`、租户 `platform`；`/auth/me`；`/platform/merchants` 含 `slug=test-merchant`、id=`tenant-test-merchant`、名称“测试商户”、kind merchant、status active、资质 verified、licenseNo `TEST-LIC-2026-0001`、shop displayName “测试商户”；`/platform/tenants` 中 `test-merchant` 与 `platform` 各恰好 1 条；`SEED_SUPPORT` 登录及 `/platform/merchants`；顾客 `13800000000` 经 `/storefront/auth/login` 和 `/auth/login` 登录 userId=`test-customer-user`、租户 platform，`/auth/me` 及 4 个 storefront 列表 200；商户管理员 `13900000000` 登录 userId=`test-merchant-admin-user`、租户 `tenant-test-merchant`、shop-profile、merchant 三个列表 200；**脚本内重新执行 `scripts/seed.ts`**（`seed-accounts.ts:218-237`），断言 exit 0、日志含 `seed:` 与 `migrations applied: 0`，重跑后租户不重复、四类账号仍可登录 | **大量固定标识**（固定 userId/tenantId/slug/tenant 计数）。仅它自己检查 `test-merchant` 与 `tenant-test-merchant`；其他脚本新建唯一 slug，不碰它。但固定租户计数断言（`test-merchant`/`platform` 各 1）意味着共享 DB 中若有别的东西创建同 slug 会冲突；重跑 seed 与并发 seed 可能竞争。共享外部 DB 可运行，但最好给它独立 DB 或与其它写 seed 的脚本串行。 |
| `inventory-concurrency.ts` | 用 `uniqueSuffix()` 创建租户 `race-${suffix}`、管理员、仓库、商品、SKU、入库 1 件；注册 100 个顾客并各加 1 件到购物车；同时放行 100 个 `POST /carts/:id/checkout`；断言无 5xx、恰好 1 个成功、99 个 4xx、成功订单状态 `pending_payment`；库存最终 onHand=1、available=0、无负数；商户订单恰好 1 个且为赢家；导出包租户匹配、订单数 1、无负库存流水、存在 qty=1 的 `reserve` 流水（`inventory-concurrency.ts:129-348`） | 唯一 slug/邮箱/SKU/idempotencyKey 全部带 suffix；依赖 seed 的 `cat-general-default` 类目。可共享 DB（唯一命名），但若共享 DB 中并发跑 `config-behavior` 改平台配置不影响其库存断言（它不检查佣金）；仍需独立租户。 |
| `cross-tenant-isolation.ts` | 创建两个商户 `iso-a-${suffix}` / `iso-b-${suffix}`，各自完成商品/SKU/审批/入库/顾客/结算/支付确认并等待 fulfilling shipment；A 设置自己的 commission 覆盖 600；断言 B 的生效配置仍为平台默认且 A≠B；对当日 UTC 日期运行平台对账并对 A、B 各生成 run；随后执行 22 个越权用例（读写对方订单/商品/库存/配置/导出/退款/发货、通过 `x-tenant` 头切换、平台 RBAC 拒绝等），要求**全部 4xx**；验证 B 的商品状态/标题/SKU、产品列表、订单数量与状态、配置、库存、outbox 事件集合均未被改变；再对 A 做非泄漏检查：订单/商品/库存/导出各类集合仅含 A 租户、导出文本不含 B 的任何 id、A 对账/outbox/config 仅含自己（`cross-tenant-isolation.ts:363-1020`） | slug/邮箱/仓库/SKU/产品/idempotencyKey 均带 suffix；依赖 seed 的 `cat-general-default` 与默认 commission=500（`commissionBps` 默认值假设见 `cross-tenant-isolation.ts:382-407`: B 默认=A 之前默认；A 覆盖 600 后 A≠B）。**与 `config-behavior` 共享 DB 并发会失败**（平台默认或商户配置被改）。运行当日 UTC 日期的对账，若跨 UTC 零点或用共享 DB 混入同日其他租户 run（按 tenant 过滤，问题较小但注意共享日）。 |
| `payment-callback.ts` | 创建唯一商户、SKU 10000 分、入库、顾客下单/发起支付；先发 bad-signature（`x-signature: deadbeef`）和 missing-signature，断言 4xx 且订单仍 `pending_payment`、支付 `initiated`、导出无账本/渠道/发货记录；构建 100 条乱序/重复回调（34 created、33 paid、33 captured 按固定种子洗牌），并发 POST `/payments/callback/mock`，断言全部 2xx、响应结构合法、applied 事件恰好 3 个、`applied+buffered=3`、`duplicate=97`、`stale=0`；轮询订单变 `fulfilling`、支付 `captured`、有 shipment；导出断言仅 1 个支付/发货/支付渠道交易/支付账本交易，账本 3 条分录借贷平衡，`user_payment` 借 10000、`platform_commission` 贷 50（500bps）、`merchant_receivable` 贷 49.5?（代码：`EXPECTED_COMMISSION_BPS=500`，10000×5%=500 分，receivable 9500 分；`payment-callback.ts:145-148, 497-517`） | 唯一 suffix；依赖默认平台佣金 500bps（`EXPECTED_COMMISSION_BPS` 硬编码，`payment-callback.ts:146-148`）。**与 `config-behavior` 共享 DB 并发会失败**。无固定租户名冲突。 |
| `ledger-property.ts` | 先纯函数属性测试（120,000 次随机操作，校验 `paymentEntries`/`refundReversal`/`entriesBalanced`/`balancesFromEntries` 余额守恒、非负、整数等，无种子）；再启动真实栈，用唯一租户做 3 笔支付、1 笔部分退款、1 笔全额退款，按订单校验渠道净额/账本净额/订单净额，平台对账要求 status=matched、exceptionCount=0、net=9000，结算明细 commission=450、refund=6000、merchantNet=8550、cycle=T+1（`ledger-property.ts:100-311, 499-717`） | 唯一 suffix；**要求事件与退款都在同一 UTC 日期**（`ledger-property.ts:605-618`），跨 UTC 零点会抛 `events crossed UTC day boundary`；依赖默认佣金 500bps（5000×5%=250、1000×5%=50、结算 450/8550 均按 500bps）。与 `config-behavior` 共享 DB 并发会失败。对账日期为运行当日；共享 DB 中其他同租户不存在（唯一租户），无固定 slug 冲突。 |
| `refund-consistency.ts` | 唯一商户，SKU 5000 分入库 10；把商户 `refund_policy` 的 `fulfillmentTimeoutSeconds` 改为 1（`refund-consistency.ts:431-451`）；3 笔已支付并 fulfilling 订单 A/B/C；截止前对 C 发起 timeout 退款应 4xx 且含 `timeout_not_reached`、不落库；A 全额退款断言 5000/佣金冲销 250/应收 4750、状态 refunded、库存回补；B 先 2 次部分退款各 1000（冲销 50/950）再全额 3000（冲销 150/2850）累计 5000/250/4750、B 状态 refunded、支付 refunded、3 条退款；`sleep(1300)` 后 C timeout 退款成功 5000/250/4750；最终导出断言 3 订单、5 退款、3 支付，逐笔退款分录借记 `platform_commission`/`merchant_receivable`、贷记 `refund`，不碰 `user_payment`，每订单渠道净额=账本净额=0，支付全部 refunded，总分录借贷相等，平台佣金净额=0、商户应收净额=0、user_payment 净额=15000、refund 贷方 15000；每个订单 1 条 restock 流水、qty 1、order item restocked；最终库存 onHand=10/available=10/reserved=0（`refund-consistency.ts:261-707`） | 唯一 suffix；依赖默认佣金 500bps（250/50 等固定数值）。与 `config-behavior` 共享 DB 并发会失败。内部 `sleep 1300ms` 依赖真实时间，避免与并行的高负载拖慢导致超时（timeout 断言窗口）。 |
| `config-behavior.ts` | 唯一商户/SKU 10000 分入库 20；**修改平台级 `commission_bps`=800**，断言平台视图生效 800；订单 1 佣金 800；商户覆盖 commission=1200，订单 2 佣金 1200；删除覆盖回落到平台 800，订单 3 佣金 800；非法值 20000 返回 4xx 且含 `invalid setting commission_bps`、配置不变；关闭 `refund_policy`（allowPartialRefund=false、restockOnFullRefund=false、restockOnPartialRefund=false），断言部分退款被拒且无退款记录，全额退款成功但不回补库存；对当日对账 run 明细验证 T+1、T+0、weekly 三种 `nextSettlementDate` 行为及清除覆盖恢复 T+1；**修改平台级 `coupon_rules`** 启用 SAVE1000（min 2000/discount 1000），下单抵扣 1000/payable 9000/couponCode SAVE1000；再关闭 coupon_rules，用 SAVE1000 结账 4xx 且含 `coupon_disabled`、不产生订单；最后恢复平台默认 commission/coupon_rules/settlement_cycle 并清除商户 refund_policy 覆盖，断言回到 `DEFAULT_CONFIG`（`config-behavior.ts:192-710`） | 唯一 suffix，但**大量修改且恢复全局平台配置**：`platform_settings` 的 commission_bps/coupon_rules/settlement_cycle，以及商户级覆盖。共享同一 DB 时与任何期望默认佣金 500bps 或默认优惠券/结算周期的脚本并发都会互相破坏（见其他脚本）。必须独占 DB 或与共享 DB 的其他脚本严格串行。运行当日 UTC 对账但按租户过滤；日期检查 `datesToCheck` 全部同日否则抛错（`config-behavior.ts:453-465`）。 |
| `closed-loop.ts` | 唯一 suffix；通过 `/onboarding/applications` 申请并平台批准两个商户 A/B；校验默认类目 `cat-general-default`；各自仓库/商品/SKU/审批/入库 10；公开橱窗 home/商品列表/商品详情/draft 隐藏/店铺列表/店铺详情；顾客注册/登录/me/改密错误拒绝；地址 CRUD/默认排序/IDOR；收藏添加/列表/删除/draft 拒绝；跨商户购物车分组、WELCOME 优惠券门槛预览（A subtotal 8000 可用减 500，B subtotal 3000 不可用，原因 `coupon_threshold_not_met`）、数量更新、移除/重加、非法数量/超库存/草稿 SKU 拒绝；主 checkout 拆成 A/B 两单，A 小计 8000、折扣 500、应付 7500、优惠券 WELCOME、地址快照，B 小计 3000、无折扣；同 idempotencyKey 回放返回相同订单 id 且订单仍为 2；预占后库存 onHand=10/reserved=1/available=9、购物车清空；坏优惠券/未知优惠券/坏地址均拒绝且不建单；支付 A/B 后 outbox 自动发货（fulfilling、shipment pending、payment captured）、佣金 A=375/B=150、库存 onHand=9/reserved=0/available=9；发货/重复发货 422 `illegal transition`/空字段 400/缺字段拒绝/无 body 拒绝；确认收货 completed、重复确认幂等、未发货 422 `order_not_shipped`、他人 403/404；完成后评价成功、重复 409 `review already exists`、未完成 422 `order_not_completed`，公开评价脱敏且字段仅 5 个；退款申请（B 全额 3000）pending/回放同 id/超额 `refund_exceeds_refundable` 拒绝；商户同意后 refund 3000、佣金冲销 150、应收冲销 2850、库存回补到 10、重复同意幂等且不双退；第二个 B 订单 3000 退款申请 1000，空备注拒绝保留 pending，带备注拒绝后订单仍 fulfilling 无退款，重复拒绝幂等，`status=rejected` 列表包含；对账匹配（A 净额 7500、B 净额 3000，各 exception 0）、生成 pending 结算（A 7125、B 2850）与余额字段；平台 support 不能确认结算，平台管理员确认 A 结算 7125、重复确认同账本交易号；余额更新（A 应收 0/余额 7125/可用 7125）；后续还覆盖提现申请/审批/拒绝等（`closed-loop.ts:651-1427+` 后半段） | 唯一 suffix；但：
**依赖默认平台佣金 500bps**（订单佣金 375/150、结算 7125/2850 等均按 500bps 与 WELCOME 优惠券计算）；
**依赖 seed 默认的 WELCOME 优惠券**（门槛 5000、减 500）；
创建流程走 onboarding（不走 `POST /platform/tenants`），使用默认类目 `cat-general-default`。
与 `config-behavior` 或任何改平台级配置的脚本共享 DB 并发会失败；需要默认配置的完整支付/结算语义。对账日期要求全程同一 UTC 日期，跨零点抛 `closed scenario crossed UTC day boundary`（`closed-loop.ts:1865-1878`）。 |

**每个脚本对共享外部 DB 的兼容性汇总：**

- 都可以在设置外部 `DATABASE_URL`（以及可选 `APP_DATABASE_URL`）时运行，因为 `startStack()` 会跳过 Docker 并使用外部库；`run-all` 不会在脚本之间复用 stack，每个脚本自己负责迁移（首次 seed 应用迁移）+ seed。
- 但“能连共享 DB”≠“能并发共享 DB”：
  - **必须隔离/串行**：`config-behavior.ts` 修改平台级 `platform_settings`（佣金/优惠券/结算周期）与商户配置，仅末尾恢复；与 `payment-callback`、`ledger-property`、`refund-consistency`、`closed-loop`、`cross-tenant-isolation` 等依赖默认 500bps / 默认优惠券的脚本并发会互相导致断言失败。
  - **固定标识碰撞风险**：`seed-accounts.ts` 使用固定租户 `test-merchant`/`tenant-test-merchant`、固定用户 `platform-admin-user`/`platform-support-user`/`test-customer-user`/`test-merchant-admin-user` 并断言这些全局租户各恰好 1 个；若与其他脚本（虽然目前其他脚本都使用唯一 suffix）或并发 seed 共享同一库，仍建议给它独立 DB 或串行，避免 seed 重跑/固定计数断言冲突。
  - **可安全共享（同一时刻需唯一租户/独立业务数据，但无全局配置修改）**：`inventory-concurrency`、`cross-tenant-isolation`、`payment-callback`、`ledger-property`、`refund-consistency`、`closed-loop` 之间不会因 slug/邮箱/SKU/业务 id 冲突（全部 uniqueSuffix），但后四个共享默认佣金/优惠券前提，因此它们彼此之间在没有 `config-behavior` 的情况下可共享同一 DB（只要数据库不限制并发迁移/连接且各自使用唯一租户）。不过 `cross-tenant-isolation` 等运行当日 UTC 对账、`closed-loop` 也生成对账与结算，各自按唯一 tenantId 过滤，互不干扰。
- 共享 DB 还会让 `seed.ts` 被每个 `startStack()` 重复执行：`seed.ts` 设计为幂等（迁移记录已存在则 0 迁移、租户/用户 upsert），但 `seed-accounts` 的 `seedRerun` 断言 `migrations applied: 0` 要求该库迁移已应用；共享库首脚本首跑才会应用迁移，之后均为 0。若两个 `startStack()` 同时首次对同一空库跑迁移，可能发生迁移并发冲突（未做并发保护），因此共享外部 DB 应预先完成迁移/seed 或串行启动。

## 4. 最小故障注入（每个 Gate 一条；用于验证门禁有效性）

所有故障建议用单行改动、便于 `git checkout -- <file>` 还原。标注可能连带触发的其他 Gate。

| 目标 Gate | 注入位置与改动 | 预期失败签名 | 影响范围 |
|-----------|----------------|--------------|----------|
| typecheck（effect-ts） | `packages/effect-ts/src/domain/ledger.ts:90`：`const receivableCents = amountCents - commissionCents` 改为 `const receivableCents: string = amountCents - commissionCents` | `tsc -p tsconfig.json --noEmit` 报 `TS2322: Type 'number' is not assignable to type 'string'`，非 0 退出；`bun run typecheck` 在此包失败 | **仅 typecheck**（类型注解被运行时擦除，bun 测试/验收不受影响；lint 不检查类型）。web 包 typecheck 不涉及。 |
| typecheck（web-core） | `packages/web-core/src/lib/format.ts:1`：`const pad2 = (value: number): string =>` 改为 `const pad2 = (value: number): number =>` | `web-core` 的 `tsc -p tsconfig.json --noEmit` 报 `TS2322: Type 'string' is not assignable to type 'number'`；`bun run typecheck` 失败 | **仅 web-core typecheck**（运行时类型擦除，format 测试仍通过；不改变导出的 `formatCents` 返回类型，故消费方 typecheck 不受影响）。 |
| typecheck:e2e | 在 `e2e/` 任一 `.ts`（如某 page 方法）加一行 `const __bad: number = "x"` | `tsc -p e2e/tsconfig.json --noEmit` 报 `TS2322`；根 typecheck 的 e2e 步骤失败 | **仅 typecheck:e2e**（若该文件未被 lint 覆盖? e2e 在 lint 范围，但该行无 any/无违规导入，lint 仍过）。 |
| lint | `packages/web-core/src/lib/format.ts:1` 顶部加 `export const lintProbe: any = 1` | `oxlint -c .oxlintrc.json ...` 报 `typescript/no-explicit-any`（`no-explicit-any` error），退出非 0；根 `bun run typecheck` 仍过（explicit any 在 strict 下合法），测试/build 通过 | **仅 lint**（该规则为 `.oxlintrc.json:92` 全局 error）。 |
| build:web | `packages/web-storefront/src/styles.css:1` 把 `@import "tailwindcss";` 改为非法 CSS（如末尾追加未闭合的 `body {`，或写 `body { color: ; }`） | `vite build` 报 CSS/PostCSS/Tailwind 解析错误（如 `Unclosed block` / `Unexpected end of input`），非 0 退出；`build:web` 失败（web-storefront 或依赖该样式链的构建） | **仅 build:web**（typecheck/lint 不看 CSS，web bun 测试不加载样式）。若选择在 `.tsx` 中制造语法错误则会连带 typecheck/lint，不推荐。 |
| effect-ts vitest（测试） | `packages/effect-ts/src/domain/ledger.ts:88`：`BigInt(10000)` 改为 `BigInt(1000)`（佣金比例放大 10 倍） | `vitest run` 多个测试失败（至少 `orders.test.ts`、`closedLoopFinance.test.ts`、`onboarding.test.ts` 等涉及佣金/账本/退款断言的用例）；vitest 非 0 退出，`bun run test` 失败 | **连带**：`ledger-property.test`、acceptance 的 `payment-callback`/`ledger-property`/`refund-consistency`/`config-behavior`/`closed-loop` 也会失败。若需更局部的单测故障，可在仅被单测覆盖的错误消息/纯函数上注入（确认不波及 acceptance），但本条保证命中 vitest。 |
| web bun test | `packages/web-core/src/lib/format.ts:10`：`"CNY" ? "¥"` 改为 `"CNY" ? "$"` | `bun test`（web-core `format.test.ts`）`formatCents` 断言失败（`¥0.00` 实际 `$0.00`）；`bun run test` 该包退出非 0 | **仅 web-core bun test**（build、typecheck、lint、acceptance 不受影响；formatCents 不被 acceptance/其他测试断言）。 |
| verify:openapi（契约漂移） | 直接编辑 `docs/openapi.json`（例如把 `"openapi": "3.1.0"` 改成 `"3.1.1"`，或在文件末尾加一个空格/换行） | `bun run verify:openapi` 重新生成 `docs/openapi.json` 与 `schema.d.ts` 后 `git diff --exit-code` 返回 1，打印 `docs/openapi.json` 差异；workflow 在 `ci` 之前失败 | **仅 verify:openapi**（其他 Gate 不读 `docs/openapi.json`；`schema.d.ts` 未被改动）。若改为改 `packages/effect-ts/src/transport/http/Api.ts` 路由（如 `Api.ts:244` `/storefront/home`），会同时让 openapi 生成物漂移并可能连带 storefront 测试/验收失败。 |
| acceptance 断言（库存） | `packages/effect-ts/src/infra/catalog.ts:774`：`available: level.available - take` 改为 `available: level.available`（预留不扣可用库存） | `inventory-concurrency.ts` 出现 `assertion failed: exactly 1 checkout must succeed, got ...` 或订单/库存断言失败，进程非 0，无 `ACCEPTANCE_RESULT`；`run-all` 判失败 | **连带**：`catalog.test.ts`、`orders.test.ts`、`closedLoopStorefront.test.ts`、`closedLoopFinance.test.ts` 等单测以及 `closed-loop`/`refund-consistency` 库存断言也会失败（属预期同源缺陷）。要单独命中 acceptance 可考虑只改验收断言依赖的固定种子字段。 |
| acceptance 断言（种子/种子数据） | `packages/effect-ts/scripts/seed.ts:48`：把 `test-merchant` 的 `name: "测试商户"` 改为 `name: "测试商户X"`（保持其他字段） | `seed-accounts.ts` 报 `assertion failed: test merchant name`（`seed-accounts.ts:115`），非 0 退出，无 `ACCEPTANCE_RESULT`；其他验收脚本不检查该名称，仍通过 | **仅 acceptance `seed-accounts`**（seed 幂等 upsert 后该字段变化；其它脚本只用该种子租户？它们登录固定 admin/support 不检查 test-merchant 名称；`cross-tenant-isolation` 等不使用 test-merchant 名称）。风险：需确认 seed 的 upsert 会更新既有租户 name（若省略冲突更新则首次部署新库会体现；在全新容器中必然生效）。 |
| acceptance 断言（退款/账本） | `packages/effect-ts/src/domain/ledger.ts:127`：`const commissionReversalCents = targetCommission - input.refundedCommissionCents` 改为 `const commissionReversalCents = 0`（或把 `targetCommission` 计算除数改错） | `refund-consistency.ts` 报 `refund A commission reversal ... expected 250`、`assertion failed` 或分录借贷不平衡；`run-all` 失败 | **连带**：`orders.test.ts`（退款冲销断言）、`closedLoopFinance.test.ts`、`ledger-property.ts`（属性测试 + 真实栈）、`config-behavior.ts`、`closed-loop.ts`、`payment-callback.ts` 中涉及退款/账本分录的断言也会失败。 |

补充：所有注入在 CI 中实际执行前都需确保 `git status` 中仅保留该注入变更（`verify:openapi` 的 `git diff --exit-code` 会看到任何对生成文件的未提交改动，但不会检查源码其他文件；即源码故障不会让 verify:openapi 因源码变化而失败，除非改了生成物对应源并先运行了生成）。验证单一门禁时可只运行对应阶段命令（例如 `bun run --cwd packages/effect-ts typecheck`），但最终需用完整 `bun run ci` 观察在 `&&` 链下的首个失败点。

## 5. 拆分/并行化时保持门禁语义的注意事项

1. **保留 fail-fast 与总体成功判定**：原 `bun run ci` 用 `&&`，任何前置门禁失败后续不跑；CI 语义只要求“全部必须成功才绿”。并行化后应汇总所有 job 结果做最终状态，但注意：若某个故障会同时触发多个 Gate（见第 4 节），并行会从“首个失败即停”变为“多个 job 同时红”，这不改变 pass/fail 语义，但会改变失败面/日志体积与资源消耗（例如 effect-ts 单测故障会连带 acceptance 8 脚本全部启动并失败，耗时与容器创建成本显著）。可考虑对低成本静态 Gate 先跑、昂贵的 acceptance 后置并按需启动，以保留近似 fail-fast 成本。
2. **`verify:openapi` 的工作区写入与 git diff**：
   - 它要求 `docs/openapi.json` 与 `packages/web-core/src/api/schema.d.ts` 与生成结果逐字节一致；并行 job 若共享同一 checkout，任何并行 Gate 读取这两个文件时可能读到被重写的中间状态；同时 `git diff --exit-code` 会把并行 job 对工作区的其他未提交改动算入？不会（路径限定这两个文件），但若并行 job 也修改/生成这两个文件会互相污染。建议：独立 checkout 上运行 `verify:openapi`，或最先串行运行并在之后才允许依赖 `schema.d.ts` 的 typecheck/build 读取；不要在并行 Gate 中并发执行 `gen:client`/`openapi`。
   - `verify:openapi` 不是 `bun run ci` 的一部分；并行拆分时不要漏掉该 workflow 门禁。
3. **typecheck 的覆盖完整性**：根 `typecheck` 通过 `--filter './packages/*'` 覆盖全部 5 个包，再单独 `typecheck:e2e`；拆 job 时必须保留全部 5 个 package 的 `typecheck` 以及 e2e 的 `tsconfig`（`e2e/tsconfig.json` include 含 `playwright.config.ts`）。注意各包 TypeScript 版本不同（web-core 5.9.3，其余 7.1.2），不要用根版本统一替代导致漂移漏报/误报。
4. **lint 的文件范围**：`lint` 显式列举 6 个路径（effect-ts src/test、4 个 web src、e2e），不包含 `scripts/`、`packages/effect-ts/migrations`、根配置、`experiments/`。拆 job 时保持路径列表一致，不要用仓库根通配导致引入新文件/漏掉既有文件。
5. **build:web 不等于 typecheck**：`vite build` 只做转译/打包，不跑 `tsc`；不要用 `build:web` 替代 typecheck，也不能因为 build 绿就跳过 typecheck。
6. **test 覆盖完整性**：effect-ts 的 `vitest run` 包含 12 个测试文件，其中 `migrations.postgres.test.ts` 是唯一需要 Docker 的文件；若拆成“无 Docker 测试 + Docker 测试”并行，两份都必须运行并合并结果（不要漏跑 postgres 迁移测试）。web 包 `bun test` 必须 4 个包都跑（不能只跑 web-core）。
7. **acceptance 每脚本独立栈与证据输出**：
   - 保持每个脚本 `startStack()` 的隔离语义（独立 Docker 容器随机端口/独立数据库，或为并行 job 提供互不共享的外部 DB）。如果为了加速在 job 间复用同一个外部 Postgres，需要给每个脚本独立数据库/schema，并在所有并行 seed 前预迁移，否则 `startStack()` 的迁移+seed 竞争、全局平台配置修改（`config-behavior`）和固定标识断言（`seed-accounts`）会破坏语义。
   - acceptance 不能只跑其中一部分来“省时间”：`run-all.ts` 通过 `process.argv` 支持子集选择（`run-all.ts:37-47`），但 CI 的 `bun run acceptance` 无参数会跑全部 8 个；并行拆分后必须确保 8 个脚本全部执行且都产出 `ACCEPTANCE_RESULT`（缺少结果视为失败，`run-all.ts:168`）。
   - 注意证据目录冲突：`run-all.ts` 与各脚本的 `archiveResult` 都写 `docs/adr/evidence/phase1/`（不是本文件的 `ci-speed` 目录）。同一 checkout 并发 `run-all` 或并发脚本会互相覆盖 `<name>.txt`/`.json`/`summary.*`；并行 job 应在独立工作目录或收集后合并，避免把证据文件写入共享工作区的影响带入 git diff/后续步骤。
   - Docker 镜像统一 `postgres:16.13-alpine`；并发启动大量容器时注意 Docker 资源、端口随机分配（harness 用 `docker run -p 127.0.0.1::5432` 由 Docker 分配随机宿主端口）和拉镜像网络依赖。
8. **时间/日期敏感断言的语义**：`ledger-property`、`config-behavior`、`refund-consistency`、`closed-loop` 会校验订单/支付/退款时间戳落在同一 UTC 日期；在 UTC 零点附近运行可能失败（这是现有 CI 的潜在 flake，与并行化无关，但拆 job 错峰/长排队会放大暴露概率）。`refund-consistency` 依赖 `sleep(1300)` 与 1 秒超时策略；高负载并发下不要让验收与大量 Docker/构建争抢 CPU 导致超时断言异常。`closed-loop`/`cross-tenant-isolation` 等内部有 `pollUntil` 等待（10-15s），并行资源紧张时需留足余量。
9. **环境变量**：acceptance 的固定密钥/环境（`harness.ts:218-231`）与外部 DB 解析（`DATABASE_URL`/`APP_DATABASE_URL`）必须保持；并行 job 不要共享可变的环境变量文件/`.env`；Docker 容器名带 pid+随机避免冲突，但如果多个 runner 共享 Docker daemon 仍需确保并发数可控。
10. **不要改变生成物与检查的先后**：若用户单独运行 `bun run ci` 而没有先跑 `verify:openapi`，`ci` 本身不校验 OpenAPI 漂移；保留 workflow 中 `verify:openapi` 位于 `ci` 之前的独立步骤（或明确把它纳入同一总门禁汇总）。同时 `bun run ci` 中 `typecheck`/`test` 依赖已提交的 `schema.d.ts`，不要在并行执行 `gen:client` 时并发编译/测试。