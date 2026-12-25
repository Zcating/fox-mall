# fox-mall

以 Effect v4 重建的 B2B2C 多租户商城后端，外加三个可运行前端与本地一键部署。Phase 0 完成仓库骨架 + 六组实验/ADR；Phase 1 在 `packages/effect-ts` 实现 M1–M5 业务切片、迁移与 seed、验收脚本、OpenAPI、demo 与文档；W3 新增 `packages/web-tenant`（商户端）、`packages/web-operator`（运营端）、共享 `packages/web-core`、`compose.yaml` 本地部署与 Playwright 黑盒测试；W4 补齐完整闭环后端：消费者商城公开只读/注册登录/地址/收藏/评价/跨商户购物车与拆单/支付/收货、订单 `shipped` 状态与承运商/运单号、独立售后退款申请、商户店铺资料与平台内容运营、对账驱动的结算单与提现闭环，以及无需 Docker/Postgres 的 PGlite 本地开发模式；W5 新增消费者商城前端 `packages/web-storefront`（8013）并补齐商户端（退款审核、资金提现、店铺资料、商品类目/编辑）与运营端（类目、运营位、结算、提现、商户店铺资料）页面；W6 新增 `bun run dev` 本地 PGlite 单命令开发栈（seed + API + 三端 Vite，零 Docker）与 `bun run e2e:blackbox` 三端真实浏览器闭环黑盒（7 阶段 60 步，连续两次从空数据全绿，证据 `docs/adr/evidence/closed-loop/`）；W7 将本地 Docker Compose 部署更新到 W4–W6 代码：`compose.yaml` 新增消费者商城 `web-storefront`（8013）共 5 个服务（真实 Postgres 16.13 + `app_user`/RLS 双连接、容器入口 `migrate → seed → main`、三端 nginx 静态站），新增根命令 `bun run deploy:local` / `bun run deploy:local:stop` 一键构建、启动、轮询就绪与停止（保留数据卷），已在隔离空卷与默认卷（`fox-mall_foxmall_pgdata`）上验证，证据 `docs/adr/evidence/deploy-local/`。W9 按原型「狐助理企业端」把商户端 `packages/web-tenant` 扩展为 18 页真实 API 后台（新路由 `/dashboard`、`/my`、`/completeness`、`/crm`、`/reviews`、`/marketing`、`/purchase`、`/contract`、`/ledger`、`/templates`、`/collab`、`/chat`、`/offline`，旧 5 页重写保留旧功能，`/` 默认 `/dashboard`），后端新增 `merchantOps` / `storefrontPromo` 服务与迁移 `0004_merchant_ui`、独立演示租户「中山火炬母婴生活馆」（账号 `13900000001`–`13900000005`，密码 `Abcd1234`），消费者商城联动优惠券/秒杀/满减/拼团，新增 `--group merchant-ui` 验收与 `e2e/merchant-ui.spec.ts`，详见 `docs/adr/0010-merchant-ui.md`。

- 架构决定见 `docs/adr/0001-rebuild-scope-and-layout.md` 至 `0007-event-delivery.md`、`0008-frontends-and-local-deploy.md`、`0009-closed-loop.md` 与 `0010-merchant-ui.md`（对 ADR-0003/0006 作追加修订）。
- 术语见 `GLOSSARY.md`，待 owner 决定的产品/部署选项与当前占位见 `docs/choices-for-owner.md`。
- Effect v4（4.2.2）真实 API 笔记见 `docs/effect-v4-notes.md`；运行/运维手册见 `docs/runbook.md`。
- 同业对比（Medusa/Mercur、Saleor、Shopware、Spryker、Adobe Commerce）见 `docs/comparison.md`。
- 前端（`packages/web-storefront`、`packages/web-tenant`、`packages/web-operator`）与本地 compose 部署见下文；OpenAPI 规范 `docs/openapi.json` 为前后端唯一契约。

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
  src/components/auth/        登录封面（内联 SVG + HTML 文案，左封面右 584px 表单；operator/tenant/storefront 变体）与登录面板
  src/components/shell/       AppShell（218px 可折叠侧栏 + 顶栏 + 退出登录）、RequireAuth
  src/components/ui/          Button/Input/Field/Select/Card/Badge/Table/Dialog/Alert/状态视图
  src/lib/                    cn、金额/时间格式化（整数最小货币单位）
packages/web-storefront/      消费者商城（8013）：/ 首页（banner/两级类目/推荐位/活动专区）、/products 搜索筛选排序分页、/products/:id 详情+评价、/shops 与 /shops/:slug、/activities/:id、/login /register、/cart、/checkout、/pay/:tenantId/:orderId/:paymentId 模拟收银台、/orders 与详情（支付/取消/收货/退款申请/评价）、/favorites、/addresses
  src/components/             商城组件：StorefrontLayout、ProductCard、Price、Rating/RatingInput、ProductImage、BannerCarousel、Section、ShopHeader、Stepper、Tabs、OrderStatusBadge
  src/lib/                    labels（订单/退款/发货状态与能力判断、banner 链接、地址格式化）、search（商品列表查询参数解析）
packages/web-tenant/          商户端（8012，ADR-0010 18 页）：/login、/apply、/dashboard、/my、/completeness、/products、/orders（+详情）、/refund-requests、/crm、/reviews、/marketing、/purchase、/contract、/finance、/ledger、/templates、/collab、/chat、/offline、/shop-profile
packages/web-operator/        运营端（8011）：/login、/onboarding 入驻审核、/merchants 商户+费率/政策配置+店铺资料、/products 全局商品审核、/reconciliation 对账+导出、/categories 类目管理、/content 运营位（banner/推荐位/活动专区）、/settlements 结算管理、/withdrawals 提现管理
compose.yaml                  本地部署（项目名 fox-mall，卷 fox-mall_foxmall_pgdata）：postgres(8000) + api(8010) + web-operator(8011) + web-tenant(8012) + web-storefront(8013)，全部带健康检查、宿主端口仅绑 127.0.0.1
deploy/                       Dockerfile.api / Dockerfile.web（APP=web-operator|web-tenant|web-storefront）/ nginx 反代配置
e2e/                          Playwright 闭环黑盒（三端真实浏览器 + API 断言）
  closed-loop.spec.ts         唯一顺序用例（W6）；旧 W3 blackbox.spec.ts 已退役
  phases/01-onboarding.ts … 07-wrapup.ts  7 个阶段（60 步）
  context.ts / state.ts / helpers.ts      浏览器上下文、运行态 ID、辅助
playwright.config.ts          闭环黑盒配置（workers 1、retries 0、报告/证据写入 docs/adr/evidence/closed-loop/）
scripts/dev.ts                一键本地开发栈：PGlite seed + API(8010) + 三端 Vite(8011/8012/8013)
scripts/dev-reset.ts          删除 PGlite 数据目录（.data/pglite）
scripts/deploy-local.ts       deploy:local：检查 docker/compose → `docker compose -p <project> up -d --build --wait` → 轮询 API /health/ready 与三端 200 → 打印横幅（支持 --no-build / --help）
scripts/deploy-local-stop.ts  deploy:local:stop：`docker compose -p <project> down`（不带 -v，保留卷与数据）
scripts/deploy-compose.ts     deploy-local 共享辅助：docker/compose 预检、.env/端口/项目名解析、流式输出与失败日志尾部诊断
scripts/e2e-run.ts            e2e:blackbox 编排：清证据 → 删数据 → 起 dev → Playwright → 拆栈
scripts/acceptance/           根级验收脚本（独立可运行）与 run-all.ts
experiments/<id>/             六组 Phase 0 实验（各自独立 bun 包，不在根 workspace）
docs/adr/                     ADR 0001–0010
docs/adr/evidence/<id>/       实验与骨架的原始输出证据
docs/adr/evidence/phase1/     Phase 1 / W4 验收证据（每脚本 JSON + 原始输出 + summary）
docs/adr/evidence/closed-loop-backend/ W4 闭环验收 + PGlite 本地开发冒烟原始输出证据
docs/adr/evidence/closed-loop-web/     W5 三端前端页面截图与冒烟说明
docs/adr/evidence/closed-loop/         W6 闭环黑盒证据（summary、Playwright JSON/HTML 报告、56 张阶段截图、导出包、run 日志/元数据/状态、门禁输出）
docs/adr/evidence/deploy-local/        W7 本地 compose 部署证据（summary/README、compose config、docker ps、curl 结果、空卷与默认卷运行日志）
docs/adr/evidence/blackbox/   W3 历史黑盒证据（仅存档，已被 closed-loop 取代）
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

## 5 分钟跑起完整闭环（本地 PGlite，无需 Docker）

从空数据起，一条命令拉起后端 + 三端前端，再用一条命令跑完三端真实浏览器闭环：

```bash
bun install
bun run dev          # PGlite 迁移+seed → API 8010 + 运营端 8011 + 商户端 8012 + 商城 8013；Ctrl+C 干净关闭
bun run e2e:blackbox # 清空 .data/pglite → 起 dev → 三端 Playwright 7 阶段 60 步 → 拆栈
bun run dev:reset    # 删除本地 PGlite 数据目录（下次 dev 会重新迁移 + seed）
```

- 启动后访问：运营端 <http://localhost:8011>、商户端 <http://localhost:8012>、消费者商城 <http://localhost:8013>、API <http://127.0.0.1:8010>（`/health/ready` 返回 `{"status":"ready","database":true}`）；页面路由见下文「本地一键部署」小节，预置账号见下文「演示/测试账号」。
- `bun run dev` 行为：预检 8010/8011/8012/8013 端口占用；强制后端 `DB_DRIVER=pglite`（移除 `DATABASE_URL`/`APP_DATABASE_URL`，`HOST=127.0.0.1`、`PORT=8010`）；先以独立子进程跑迁移 + 幂等 seed（`packages/effect-ts/scripts/seed.ts`），再起 API（`packages/effect-ts/src/main.ts`）与三个 Vite（`VITE_API_PROXY_TARGET=http://127.0.0.1:8010`）；轮询 `/health/ready` 与三端首页 200；打印就绪横幅（URL + 演示账号）；日志带 `[seed] [api] [operator] [tenant] [storefront]` 前缀；`Ctrl+C`/SIGTERM 清理整个进程树（Windows `taskkill /pid <pid> /T /F`）；端口占用、子进程提前退出、seed 失败、就绪超时都会给出明确错误并以退出码 1 退出。
- 数据目录：默认 `.data/pglite`（已 gitignore），可用 `PGLITE_DATA_DIR` 覆盖（相对路径按仓库根解析）；PGlite 单连接，同一时间只允许一个进程占用，停止服务后再删目录/备份。
- 单独起某端/后端：`bun run dev:api`（仅后端，默认 8080，可 `PORT=8010`）、`bun run dev:storefront`（8013）、`bun run dev:tenant`（8012）、`bun run dev:operator`（8011）。
- 闭环黑盒需要 Chromium：`bunx playwright install chromium`，或设置 `E2E_CHROMIUM_EXECUTABLE` 指向本机已有的 Chromium 可执行文件（本机缓存为 `chromium-1208` 而 `@playwright/test` 1.66.1 默认找 `chromium-1260`，需该变量或安装匹配版本）；证据与最近一次结果见 `docs/adr/evidence/closed-loop/`（`summary.md`、`playwright-report.json`、`html-report/`、`screenshots/`、`export/`）。
- 详细步骤、备份与排障见 `docs/runbook.md` 第 0 节与第 9 节。

### 演示/测试账号

所有预置账号密码均为 `Abcd1234`；登录输入接受手机号或邮箱（占位 `请输入手机号或邮箱`），注册仍要求邮箱：

| 用途/角色 | 登录入口 | 账号 | 密码 | 说明 |
|---|---|---|---|---|
| 平台管理员 `platform_admin` | 运营端 `/login`（<http://localhost:8011>） | `admin@fox.dev` | `Abcd1234` | 固定用户 id `platform-admin-user`、IdP `idp-platform-admin`；可写全部运营功能 |
| 平台客服 `platform_support` | 运营端 `/login`（<http://localhost:8011>） | `platform-support@foxmall.test` | `Abcd1234` | 固定用户 id `platform-support-user`、IdP `idp-platform-support`；运营端只读，写操作 403 |
| 测试消费者 `customer` | 商城 `/login`（<http://localhost:8013>） | `13800000000`（或 `13800000000@foxmall.test`） | `Abcd1234` | 固定用户 id `test-customer-user`、IdP `idp-test-customer`；平台租户 `platform`，角色 `customer` |
| 测试商户管理员 `merchant_admin` | 商户端 `/login`（<http://localhost:8012>） | `13900000000`（或 `13900000000@foxmall.test`） | `Abcd1234` | 固定用户 id `test-merchant-admin-user`、IdP `idp-test-merchant-admin`；商户租户 `tenant-test-merchant`（slug `test-merchant`，名称「测试商户」，kind merchant，status active，资质 verified，含 `shop_profiles`） |

- 旧账号 `platform-admin@foxmall.test` / `platform-admin-pass` 已移除，旧密码 `platform-support-pass` 已失效，请使用上表账号。
- seed 对预置记录（平台租户、测试商户租户、4 个用户 + 4 个 `mock_idp_identities`、测试商户 `merchant_qualifications` 与 `shop_profiles`）按固定 id（`shop_profiles` 按 `tenant_id`）幂等 upsert（`ON CONFLICT DO UPDATE`）：在旧 `.data/pglite` 或已有 compose 卷 `fox-mall_foxmall_pgdata` 上重新运行 seed（或 `bun run dev` / `bun run deploy:local`）会自动更新用户名/邮箱/密码哈希/名称/角色，不删除其它数据；`platform_settings` 仍 `ON CONFLICT (key) DO NOTHING`（不覆盖已修改的配置），其它商户的 `shop_profiles` 保持 DO NOTHING。
- seed 成功日志：`seed: platform tenant + test merchant tenant + 4 accounts + qualification + shop profile + 4 settings ready (migrations applied: N)`。

## 5 分钟 demo

```bash
bun install
bun run demo
```

一条命令完成：启动真实 Postgres（Docker，随机端口；若已设置 `DATABASE_URL` 则用该库）→ 迁移 + seed（平台租户、测试商户租户、4 个预置账号、测试商户资质与店铺资料、默认配置）→ 启动真实 HTTP 服务（含 outbox relay）→ 通过真实 HTTP API 走完：

1. 平台管理员登录 → 商户入驻申请（onboarding）→ 平台审核通过（租户激活、资质 verified）
2. 商户管理员登录 → 创建仓库/商品（带 `categoryId`）/SKU → 提交审核 → 平台商品审核通过 → 入库
3. 消费者注册/登录 → 加购物车 → 领券结算下单 → 发起支付（mock 渠道）→ 模拟渠道回调确认
4. 支付确认入账：佣金拆分（默认 5%）与商户应收、outbox 投递 → 自动创建发货单（订单 `fulfilling`）
5. 商户发货：`POST /merchant/orders/:id/deliver` 携带 `{carrier, trackingNo}`（订单与发货单 `shipped`）
6. 全额退款（订单 `refunded`、支付 `refunded`、库存回补）
7. 平台日终对账（渠道流水 ↔ 账本 ↔ 订单净额一致，`matched`，异常 0）→ 结算预览

每一步打印实际 HTTP 输出与关键数值；任一步失败即非 0 退出。替换完整步骤与真实输出见 `docs/adr/evidence/phase1/demo.txt`（Phase 1 交付时归档）。

## 本地一键部署（Docker Compose：Postgres + 后端 + 三端静态站）

前置：Docker（Compose v2）、Bun `1.4.5`、Node `26.15.1`。宿主端口固定 80xx 且仅绑定 `127.0.0.1`，不与其它仓端口冲突：

```bash
bun install
bun run deploy:local          # 预检 docker/compose → compose up -d --build --wait → 轮询就绪 → 打印横幅（URL/账号/数据卷/停止提示）
bun run deploy:local:stop     # compose down（不带 -v：停容器、保留卷与数据）
```

`bun run deploy:local` 行为（`scripts/deploy-local.ts`）：先检查 `docker` 与 `docker compose version` 可用（缺失时给出明确错误并非 0 退出）；在仓库根执行 `docker compose -p <project> up -d --build --wait --wait-timeout 300` 并流式输出构建/启动日志；失败时打印关键错误与相关容器日志尾部并非 0 退出；随后轮询 API `http://127.0.0.1:${FOX_API_PORT:-8010}/health/ready`，要求 HTTP 200 且 `{"status":"ready","database":true}`，并确认运营端/商户端/商城端口 HTTP 200（带超时重试）；全部就绪后打印横幅（各 URL、API、Postgres、演示账号、数据卷持久化说明、停止提示）。可选参数：`--no-build`（跳过镜像构建）、`--help`。`bun run deploy:local:stop` 只执行 `docker compose -p <project> down`（不带 `-v`），停止容器并保留数据卷。两个命令都支持 `FOX_COMPOSE_PROJECT`（默认 `fox-mall`）与 `FOX_*_PORT` 环境变量覆盖（也会从根 `.env` 读取）。

| 服务 | 宿主端口 | 地址 / 说明 |
|---|---|---|
| postgres | `${FOX_POSTGRES_PORT:-8000}` | `postgres:16.13-alpine`，卷 `fox-mall_foxmall_pgdata`（compose 内名 `foxmall_pgdata`），健康检查 `pg_isready` |
| api | `${FOX_API_PORT:-8010}` | 镜像 `deploy/Dockerfile.api`，容器入口自动 `migrate` → `seed` → 启动 HTTP（含 outbox relay），真实 Postgres + `app_user`/RLS 双连接，`PAYMENT_PROVIDER=mock`、`MERCHANT_OF_RECORD=platform`、`DB_DRIVER=postgres`、`LOG_FORMAT=json`；`depends_on` postgres healthy；健康检查 HTTP `/health/ready` |
| web-operator（运营端） | `${FOX_OPERATOR_PORT:-8011}` | <http://127.0.0.1:8011>，镜像 `deploy/Dockerfile.web`（`APP=web-operator`）：nginx 静态站 + `/api/` 反代 `api:8080`，`depends_on` api healthy |
| web-tenant（商户端） | `${FOX_TENANT_PORT:-8012}` | <http://127.0.0.1:8012>，`APP=web-tenant`，同上 nginx 配置，`depends_on` api healthy |
| web-storefront（消费者商城） | `${FOX_STOREFRONT_PORT:-8013}` | <http://127.0.0.1:8013>，`APP=web-storefront`，上述 nginx 配置（`/api/` 反代、SPA fallback、`/healthz`），`depends_on` api healthy |

- 商户端 <http://127.0.0.1:8012>：`/login`、`/apply`（提交入驻申请）、`/products`（商品/SKU/多仓库存/二级类目/编辑）、`/orders`（列表/详情、发货、退款）、`/refund-requests`（售后退款申请审核）、`/finance`（余额/结算单/提现申请与记录）、`/shop-profile`（店铺资料）。
- 运营端 <http://127.0.0.1:8011>：`/login`、`/onboarding`（入驻审核）、`/merchants`（商户/资质/店铺资料 + 费率/政策配置）、`/products`（全局商品审核）、`/reconciliation`（日终对账/异常队列/结算预览 + 数据导出）、`/categories`（两级类目管理）、`/content`（banner/推荐位/活动专区运营位）、`/settlements`（结算单确认）、`/withdrawals`（提现审批/拒绝）。
- 消费者商城 <http://127.0.0.1:8013>（compose 内为 nginx 静态站，`/api/` 反代 `api:8080`；本地 dev 走 Vite。）：`/`（banner 轮播、两级类目、推荐位、活动专区）、`/products`（关键词/类目/价格区间/排序/分页）、`/products/:id`（SKU/收藏/加购/评价分页）、`/shops` 与 `/shops/:slug`、`/activities/:id`、`/login`、`/register`、`/cart`（跨商户分组/每商户一张券/改量/删除）、`/checkout`（地址选择/新增、按商户券与应付、拆单）、`/pay/:tenantId/:orderId/:paymentId`（模拟收银台）、`/orders` 与 `/orders/:tenantId/:orderId`（支付/取消未支付/确认收货/退款申请/评价）、`/favorites`、`/addresses`。
- 演示账号：见上文「演示/测试账号」表（4 个预置账号，密码均为 `Abcd1234`）；旧 `platform-admin@foxmall.test` / `platform-admin-pass` 与 `platform-support-pass` 不再有效；登录接受手机号或邮箱。仍可通过商户端 `/apply` 申请新商户、运营端 `/onboarding` 审核后登录，或在商城 `/register` 自助注册消费者。
- 端口与项目名覆盖（`.env.example` 已含 `FOX_STOREFRONT_PORT=8013` 与 `FOX_API_PORT` / `FOX_OPERATOR_PORT` / `FOX_TENANT_PORT` / `FOX_POSTGRES_PORT`）：复制 `.env.example` 为 `.env` 改端口，或直接以环境变量覆盖；`FOX_COMPOSE_PROJECT`（默认 `fox-mall`）可指定独立 compose 项目（独立容器名与卷名，例如 `FOX_COMPOSE_PROJECT=fox-mall-deploytest` 的卷为 `fox-mall-deploytest_foxmall_pgdata`）；脚本的检查与横幅同样按这些环境变量取值。
- 数据卷与幂等：默认项目 `fox-mall` 的数据持久化在卷 `fox-mall_foxmall_pgdata`；重复执行 `bun run deploy:local` 会重建镜像并复用已有卷，不会清空数据（迁移幂等；seed 对预置租户/账号/资质/店铺资料按固定 id 幂等 upsert，旧卷升级后自动更新为新账号；`platform_settings` 已修改的配置不被覆盖，其它商户店铺资料不覆盖）。`deploy:local` / `deploy:local:stop` 都不会删除卷。
- 空卷 / 重置：不要对默认项目执行 `docker compose down -v`（会删除共享/已有数据卷）。需要空卷验证时使用隔离项目与高位端口，验证完只清理隔离项目：

```bash
FOX_COMPOSE_PROJECT=fox-mall-deploytest FOX_POSTGRES_PORT=18000 FOX_API_PORT=18010 \
FOX_OPERATOR_PORT=18011 FOX_TENANT_PORT=18012 FOX_STOREFRONT_PORT=18013 bun run deploy:local
docker compose -p fox-mall-deploytest down -v   # 仅隔离验证项目可这样清理
```

  重置默认项目数据见 `docs/runbook.md` 第 0 节（先 `bun run deploy:local:stop`，再显式 `docker volume rm fox-mall_foxmall_pgdata`，最后重新 `bun run deploy:local`）。
- 与 `bun run dev` 的关系与区别：`bun run dev`（W6）使用进程内 PGlite（单连接、无 RLS 强制）+ 三端 Vite dev server，零 Docker，适合快速本地开发与 `e2e:blackbox`；compose 部署使用真实 Postgres 16.13 + `app_user`/RLS 双连接、容器化 API（入口 `migrate + seed + main`）与三端 nginx 静态构建产物，用于验证接近部署形态的整栈。两者暴露相同的宿主端口 80xx（127.0.0.1），**不能同时运行**：切换前先停止另一方（compose 用 `bun run deploy:local:stop`，dev 栈用 `Ctrl+C`）。
- 前端与后端同源：浏览器只访问各自前端端口的 `/api/*`，nginx（或 Vite dev 代理）去前缀反代到 `api:8080` / `127.0.0.1:8010`，无需后端 CORS。
- 三端前端本地开发（后端用 compose 的 `postgres`+`api` 或 PGlite 起在 8010；此时不要再启动 compose 前端容器，占用端口时先 `bun run deploy:local:stop` 或 `docker compose stop web-tenant web-operator web-storefront`）：

```bash
bun run dev:storefront   # 商城 8013
bun run dev:tenant       # 商户端 8012
bun run dev:operator     # 运营端 8011
```

### 重新验证（W7）

- 证据目录：`docs/adr/evidence/deploy-local/`（`summary.md`、`README.md`、compose config 摘要、`docker ps`、curl 结果，以及隔离空卷与默认项目两次运行的构建/启动日志）。
- 隔离空卷验证：按上面 `FOX_COMPOSE_PROJECT=fox-mall-deploytest` + 高位端口（18000/18010–18013）执行 `bun run deploy:local`；确认构建成功、空 Postgres 卷上迁移（含 `0003_closed_loop`）与幂等 seed、`/health/ready` 为 `{"status":"ready","database":true}`、三端首页 200、经 nginx `/api` 登录/调用 API、`deploy:local:stop` 后卷仍在、再次 `deploy:local` 数据仍在；最后只对隔离项目执行 `docker compose -p fox-mall-deploytest down -v`。
- 默认项目验证：若 8000/8010–8013 被本机其它 dev 栈占用，用高位端口环境变量（同上 18000/18010–18013）对默认项目 `fox-mall` 执行 `bun run deploy:local`，在已有 `fox-mall_foxmall_pgdata` 卷上验证迁移/seed、横幅、三端与商城 nginx `/api`；不要删除该卷。具体数值见 `docs/adr/evidence/deploy-local/summary.md`。

### 三个前端如何接入后端

- 类型化客户端：`docs/openapi.json` → `bun run gen:client`（`openapi-typescript`）生成 `packages/web-core/src/api/schema.d.ts`（已提交），运行时用 `openapi-fetch` 请求同源 `/api`；错误统一映射 `ApiRequestError(status, message)`；无 `any`。
- 鉴权：商户端/运营端 `POST /auth/login`（mock OIDC）；商城注册 `POST /storefront/auth/register`、登录 `POST /storefront/auth/login`（`SessionProvider` 的 `loginEndpoint` 可配置）。会话令牌存 `localStorage`（按端分 key：`fox-mall.session.storefront|tenant|operator`），请求头 `Authorization: Bearer <token>`；`SessionProvider` 启动时以 `GET /auth/me` 复核、401 自动清理；按端限制角色（商城 `customer`，商户端 `merchant_admin`/`merchant_support`，运营端 `platform_admin`/`platform_support`）。
- 会话通过 store 按端隔离，退出登录调用 `logout()` 清 localStorage 并回 `/login`（商城回 `/` 或 `/login`）；受保护路由由 `RequireAuth`（商户/运营）或商城 `CustomerGuard`（重定向 `/login`）守卫。
- 登录封面：保留左封面（`linear-gradient(180deg,#0D2040 0%,#08172D 42%,#040A16 100%)`）+ 右 584px 表单；封面图形为无 `<text>` 的内联 SVG（`packages/web-core/src/assets/auth-cover-art-*.svg`），徽标/品牌/大标语/说明句/底角均为 HTML 元素（`AuthCover.tsx`）；商户端沿用「开店卖货，就这么简单」，运营端沿用「全局一屏，尽在掌握」；商城复用 `AuthCover` 的 `storefront` 变体（同一品牌视觉，文案「好物精选，一站购齐」）与 `AuthLayout`/`AuthLoginPanel`。
- 编码规范：根 `tsconfig.base.json` strict 系列（`strict` / `noUncheckedIndexedAccess` / `exactOptionalPropertyTypes` 等）对三个前端包与 `e2e` 生效；oxlint 禁止 `any`；依赖精确 pin；金额一律整数最小货币单位 + `formatCents`；时间用 `formatDateTime`/`formatDate`；写操作使用 `makeIdempotencyKey` 并禁用提交中按钮；错误展示统一 `messageOfError`/`ApiRequestError`。
- 共享与商城组件：`packages/web-core` 提供 UI 原语、`SessionProvider`、`AuthCover`/`AuthLayout`/`AuthLoginPanel`、`AppShell`/`RequireAuth`、类型化客户端与 `docs/openapi.json` 派生类型别名（`StorefrontProduct`、`CustomerOrder`、`PlatformCategory`、`MerchantBalance` 等，见 `web-core/src/api/types.ts`）。商城专属展示组件位于 `packages/web-storefront/src/components`：`StorefrontLayout`（顶栏/导航/购物车角标/退出）、`ProductCard`、`Price`、`Rating`/`RatingInput`、`ProductImage`、`BannerCarousel`、`Section`、`ShopHeader`、`Stepper`、`Tabs`、`OrderStatusBadge`。`packages/web-storefront/src/lib/labels.ts` 集中订单/退款申请/发货状态与操作能力判断（`canPayOrder`/`canCancelOrder`/`canConfirmReceipt`/`canRequestRefund`/`canReviewOrder`）、banner 链接与地址格式化；`lib/search.ts` 解析商品列表查询参数。
- 三端页面均具备加载/空/错误（可重试）状态；商户端/运营端对非管理员角色（客服）禁用写操作并提示「仅管理员可操作」，服务端 RBAC 仍强制 403。商城所有页面真实接通后端 API（无 mock 数据/占位页）；商品无图片字段处使用渐变占位 `ProductImage`，banner 图片加载失败时降级为渐变背景。

## W5 三端前端（页面 / 路由 / 验证）

| 端（包 / 端口） | 路由 | 关键交互 |
|---|---|---|
| 消费者商城 `packages/web-storefront`（8013，compose nginx 静态站 / 本地 dev） | `/`、`/products`、`/products/$productId`、`/shops`、`/shops/$slug`、`/activities/$activityId`、`/login`、`/register`、`/cart`、`/checkout`、`/pay/$tenantId/$orderId/$paymentId`、`/orders`、`/orders/$tenantId/$orderId`、`/favorites`、`/addresses` | 公开只读首页/搜索（类目、关键词、价格区间、排序、分页）/详情（SKU、收藏、加购、评价分页）/店铺/活动；消费者注册登录（`customer`）；跨商户购物车按商户分组、每商户一张券试算、改量/删除；结算选/新增地址、按商户展示券与应付、拆单；每单一次 mock 支付（模拟收银台确认）；订单列表/详情（`shipped`、取消未支付、确认收货、退款申请、已完成订单逐项 1–5 星+文字评价、承运商/运单号、地址快照、退款申请/退款记录）；收藏；地址簿 CRUD 与设默认 |
| 商户端 `packages/web-tenant`（8012） | 原有 `/login`、`/apply`、`/products`、`/orders`、`/orders/$orderId` + 新增 `/refund-requests`、`/finance`、`/shop-profile` | 商品表单两级类目（拉取 `/storefront/categories` 二级类目，默认首个，创建/编辑均带 `categoryId`，新增商品编辑 `PUT /merchant/products/:id`）；发货对话框承运商+运单号与 `shipped` 展示（W4 已适配，本轮复核）；退款申请审核（筛选/详情/同意/拒绝填必填原因）；资金页（可用余额、结算单、提现申请与记录）；店铺资料编辑（displayName/logoUrl/announcement） |
| 运营端 `packages/web-operator`（8011） | 原有 `/login`、`/onboarding`、`/merchants`、`/products`、`/reconciliation` + 新增 `/categories`、`/content`、`/settlements`、`/withdrawals` | 两级类目树 CRUD 与校验错误展示；运营位管理（banner CRUD、推荐位与已审核商品关联、活动专区 CRUD + 标签/排序/时间窗/上下线）；结算单按商户/状态筛选与确认结算；提现列表、同意 mock 打款、拒绝填原因；`/merchants` 展示店铺资料（logo/名称/公告） |

- 新增/修改的自动化测试：`packages/web-storefront/src/lib/labels.test.ts`（订单/退款/发货标签与能力判断、banner 链接、地址格式化、查询解析）、`packages/web-tenant/src/lib/labels.test.ts`、`packages/web-operator/src/lib/labels.test.ts`；`bun run typecheck`、`bun run lint`、`bun run build:web`、`bun run test`、`bun run verify:openapi`、`bun run ci` 全绿。
- 页面截图与冒烟记录归档在 `docs/adr/evidence/closed-loop-web/`（商城首页/商品详情/购物车/结算/模拟收银台/订单详情/评价/收藏/地址，运营端类目/运营位/结算/提现，商户端退款审核/资金/店铺资料/商品类目与编辑）；W3 黑盒用例保持原有路由与关键文案/封面不变，三端完整闭环黑盒已由 W6 覆盖（见「黑盒测试」与 `docs/adr/evidence/closed-loop/`），W3 旧 spec 已退役。
- 后端接口无缺口，W5 当时未修改 `docs/openapi.json`、`packages/web-core/src/api/schema.d.ts` 与 `compose.yaml`；`bun run verify:openapi` 通过（W7 已更新 `compose.yaml` / Dockerfile 纳入商城静态站与 `deploy:local`，`docs/openapi.json` 未变）。

## 黑盒测试（Playwright，三端完整闭环）

W6 起黑盒测试为**一条命令、7 个阶段、60 步、三端真实浏览器 + 后端状态断言**的顺序闭环；`bun run e2e:blackbox` 自动清理证据、删除 `.data/pglite`、启动 `bun run dev`（PGlite seed + API + 三端 Vite）、等待就绪、运行 Playwright、写 `run-meta.json`、清理 dev 进程树并返回 Playwright 退出码：

```bash
bun install
bunx playwright install chromium          # 或用 E2E_CHROMIUM_EXECUTABLE 指向本机已有 Chromium
bun run e2e:blackbox
```

- 覆盖（`e2e/closed-loop.spec.ts`，阶段见 `e2e/phases/`）：
  1. **入驻审核**：商户端登录页封面 HTML 文案 + 内联 SVG `<text>` 数为 0、`/apply` 提交商户 A、运营端登录 + `/onboarding` 审核通过、租户激活与管理员登录；
  2. **平台配置**：运营端两级类目（保留 seed 默认根/子类）、Banner、核对默认佣金与 WELCOME 券配置；
  3. **商户上架与内容**：商户 A 店铺资料、仓库/商品/SKU/入库送审；商户 B 入驻审核、建仓建品送审；运营端审核 A1/A2/B1、配置推荐位与活动专区；
  4. **商城购物/拆单/支付**：消费者注册登录、首页/搜索/类目/价格/排序/分页、详情收藏加购、地址簿、跨商户购物车按商户分组各选一张 WELCOME 券、一次结算拆 2 单、两单模拟收银台支付 → `fulfilling`、佣金 5%；
  5. **履约/评价/取消/售后**：商户发货（承运商/运单号）→ `shipped`、消费者确认收货 → `completed`、5 星文字评价与商品详情脱敏展示、未支付订单取消并回补库存、部分退款申请被拒（订单/账本/库存不变）与全额退款申请通过（`refunded`、账本冲回、库存回补）；
  6. **对账/结算/提现**：运营端日终对账（两商户 `matched`、异常 0）、仅商户 A 生成 pending 结算单并确认入账、商户 A 两笔提现申请（一笔 mock 打款 `paid`、一笔拒绝）、余额与账本断言；
  7. **收尾/导出/权限**：运营端导出下载并校验收支与借贷平衡、商城 UI 展示运营内容、消费者/商户/平台客服令牌 RBAC 冒烟、全新浏览器上下文跨端重定向 `/login`、商户隔离列表。
- 每次运行使用随机 suffix 创建商户/商品/消费者/内容；`E2E_REUSE_STACK=1` 可复用已在运行的本地栈（不重置数据、不启动/停止 dev）；`bun run e2e:blackbox:only` 只跑 Playwright（需 8010/8011/8012/8013 已就绪）。
- 默认 URL：API `http://127.0.0.1:8010`、operator `http://localhost:8011`、tenant `http://localhost:8012`、storefront `http://localhost:8013`；可用 `E2E_API_URL` / `E2E_OPERATOR_URL` / `E2E_TENANT_URL` / `E2E_STOREFRONT_URL` 覆盖；`PORT` 覆盖 API 端口。
- 证据归档在 `docs/adr/evidence/closed-loop/`：`summary.md`、`playwright-report.json`、`html-report/`、`screenshots/01…56-*.png` + `permission-redirect.png`、`export/export-<tenantId>.json`、`test-results/`、`run.log`、`run-1.log` / `run-2.log`、`run-1-meta.json` / `run-2-meta.json` / `run-meta.json`、`state.json` / `state-1.json` / `state-2.json`、`run-events.log`、`dev-stack.log`、`dev-stack.txt`、`verify-openapi.txt`、`ci-output.txt`、`gate-exit.txt`。最近结果：连续两次从空 `.data/pglite` 运行退出码 0，`expected=1, unexpected=0, skipped=0, flaky=0`，`retries=0`，60 步通过（耗时 63.5s / 76.8s）。
- 浏览器注意：`@playwright/test` 1.66.1 默认期望 `chromium-1260` / `chromium_headless_shell-1260`；本机 ms-playwright 缓存为 `chromium-1208`，不设 `E2E_CHROMIUM_EXECUTABLE` 会报 `Executable doesn't exist`。绿灯运行使用 `E2E_CHROMIUM_EXECUTABLE=%LOCALAPPDATA%\ms-playwright\chromium-1208\chrome-win64\chrome.exe`；替代方案 `bunx playwright install chromium`。
- 旧 W3 用例 `e2e/blackbox.spec.ts` 已退役，其覆盖（登录封面、入驻、商品/SKU/审核、mock 支付、发货、退款、对账、导出）已并入上述 7 个阶段；`docs/adr/evidence/blackbox/` 仅作 W3 历史证据保留。
- `playwright.config.ts`：`workers: 1`、`fullyParallel: false`、`retries: 0`（禁止重试掩盖不稳定）、`forbidOnly: true`、用例超时 900s、list + JSON + HTML 报告。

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

seed 预置账号见上文「演示/测试账号」表（4 个账号密码均为 `Abcd1234`；旧 `platform-admin@foxmall.test` / `platform-admin-pass` / `platform-support-pass` 不再有效，登录接受手机号或邮箱）；seed 对预置记录幂等 upsert，旧 `.data/pglite` 或 compose 卷重跑后自动更新，`platform_settings` 不覆盖已修改配置，其它商户店铺资料不覆盖。详见 `docs/runbook.md` 与 `.env.example`。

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
bun run --cwd packages/effect-ts seed     # 首次：迁移 + 幂等 seed（平台租户/测试商户租户/4 个预置账号/默认配置）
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
| `scripts/acceptance/seed-accounts.ts` | W8 预置账号 + seed upsert：`admin@fox.dev`/`Abcd1234` 平台管理员、`platform-support@foxmall.test`/`Abcd1234` 平台客服（旧密码 `platform-support-pass` 401）、旧 `platform-admin@foxmall.test` 401、商城 `13800000000` 消费者、商户端 `13900000000` 商户管理员（`test-merchant` 资质 verified + 店铺资料）；对应需登录接口 200；重复 `seed` 不重复插入且账号仍可登录 |
| `scripts/acceptance/inventory-concurrency.ts` | 100 并发抢最后 1 件库存（真实 HTTP + 真实 Postgres）：恰好 1 单成功、无负库存、订单/库存一致 |
| `scripts/acceptance/cross-tenant-isolation.ts` | ≥10 个跨租户读/写/列表/聚合/导出/配置/对账/outbox/审计越权用例 100% 被拒，列表与导出不泄漏他租户数据 |
| `scripts/acceptance/payment-callback.ts` | 同一支付 100 次回调（重复/乱序）+ 坏签名/缺签名：订单一致、仅 1 次账本过账（借贷平衡）、仅 1 张发货单 |
| `scripts/acceptance/ledger-property.ts` | ≥100,000 次随机账本操作守恒性质测试 + 真实链路的支付/退款日终对账与 mock 渠道一致 |
| `scripts/acceptance/refund-consistency.ts` | 全额/多次部分/超时退款：库存、订单金额、佣金冲回、账本分录、渠道流水一致 |
| `scripts/acceptance/config-behavior.ts` | 改配置不改代码：佣金比例、退款政策、结算周期、优惠券规则改变真实行为（含越界值拒绝/恢复） |
| `scripts/acceptance/closed-loop.ts` | W4 完整闭环（真实 HTTP + 真实 Postgres）：公开只读/消费者注册登录 → 地址/收藏 → 两商户跨店购物车与券试算 → 拆单结算（幂等重放）→ mock 支付确认与 outbox 发货单 → 商户发货 `shipped`（承运商/运单号）→ 确认收货 `completed` → 评价 → 售后退款申请同意/拒绝 → 对账 `matched` 自动结算单 → 平台确认结算 → 提现申请/打款/拒绝 → 内容与店铺资料；含角色 403 与越权断言 |

每个脚本输出可读断言摘要与最终 `ACCEPTANCE_RESULT` JSON，并在 `docs/adr/evidence/phase1/<name>.json` 写入结构化结果；`run-all.ts` 额外归档每个脚本原始 stdout/stderr 到 `<name>.txt` 并生成 `summary.json` / `summary.md`。

最近一次本地运行（2026-12-25，W8，`bun run ci` 含 `bun run acceptance`，全部 PASS）：

- 预置账号（`seed-accounts.ts`）：新/旧/测试账号登录、角色与租户、商城/商户需登录接口、`test-merchant` 资质/店铺资料、重复 seed 幂等全部 PASS（`failures=0` / `allPassed=true`）。
- 库存并发：100 并发抢最后 1 件 → HTTP 200×1、422×99；库存 `onHand=1, reserved=1, available=0`，无负库存；订单 1 单；库存流水 2 条无负值。
- 跨租户隔离：22 个越权/RBAC 用例全部被拒（403/404，0 个 2xx）；30 项非泄漏聚合检查全部通过，`leaks=[]`；无部分写入。
- 支付回调：100 次并发重复/乱序签名回调全部 200（`applied=3, duplicate=97`），坏签名/缺签名 422；`payment.captured` 单次账本过账（10000 = 500 佣金 + 9500 商户应收，借贷平衡）、1 笔渠道流水、1 张发货单；订单 `fulfilling`、支付 `captured`。
- 账本属性：120,000 次随机操作 / 17,689 订单 / 102,311 次退款 / 4,972,027 项守恒检查，0 违例；真实链路 3 单（含部分/全额退款）对账 `matched`，渠道=账本=订单净额 9000，结算预览商户 8550 / 佣金 450 / 退款 6000。
- 退款一致性：全额/两次部分/全额补退/超时退款（提前被拒 422、到期后成功）；库存时间线 7→8→8→9→10，退款后渠道净额与账本净额均为 0，借贷平衡，累计退款 15000。
- 配置行为：佣金 500→平台 800→商户覆盖 1200→清除回 800 实际入账 800/1200/800；非法值 400；关闭部分退款后 422 且全额退款不回补库存；结算周期 T+1(2026-12-25)→T+0(2026-12-24)→weekly(2026-12-28)；自定义券 `SAVE1000` 减 1000、禁用后下单 400。
- W4 闭环（`closed-loop.ts`）：2 商户 / 3 单全部支付（`shippedOrders=1, completedOrders=1, reviewCount=1`）；2 个售后退款申请（同意 1 全额退款并回补库存、拒绝 1 不改订单/账本）；两次对账均 `matched`、异常 0；商户 A 结算单确认 7125（应收 7125→余额 7125），提现打款 3562（`MOCK-PAYOUT-<id>`，余额 3563），另一笔提现拒绝且余额不变；商户 B 待结算 2850；`ledgerInvariantsHold=true`；平台客服在结算确认/提现同意/创建 banner 上均为 403。

W4 单元/集成测试：`bun run --cwd packages/effect-ts test:pglite` 11 个测试文件 / 71 项通过（新增 `storefrontRead.test.ts`、`closedLoopStorefront.test.ts` 8 项、`closedLoopFinance.test.ts` 9 项；`migrations.postgres.test.ts` 与 `test:pg` 需 Docker 保留）。PGlite 本地冒烟证据见 `docs/adr/evidence/closed-loop-backend/`。

完整数字与原始输出见 `docs/adr/evidence/phase1/summary.md`、`summary.json` 及各 `<name>.json` / `<name>.txt`。W8 预置账号/seed upsert/旧数据升级/`dev` 冒烟与手机号登录 UI 的原始输出见 `docs/adr/evidence/credentials/`；W8 重跑的 `deploy:local` 证据见 `docs/adr/evidence/deploy-local/`、`e2e:blackbox` 证据见 `docs/adr/evidence/closed-loop/`。

## 商家端 18 页（狐助理企业端，ADR-0010）

详见 `docs/adr/0010-merchant-ui.md`。要点：

- **页面/路由**：`packages/web-tenant` 18 页，保留旧 `/products`、`/orders`（+`/orders/$orderId`）、`/refund-requests`、`/finance`、`/shop-profile`、`/login`、`/apply`；新增 `/dashboard`、`/my`、`/completeness`、`/crm`、`/reviews`、`/marketing`、`/purchase`、`/contract`、`/ledger`、`/templates`、`/collab`、`/chat`、`/offline`；`/` 与登录成功默认 `/dashboard`。视觉只用 `@fox-mall/web-core` 组件 + `theme.css` token；菜单按 5 个角色权限（`merchant_admin`/`merchant_order`/`merchant_goods`/`merchant_support`/`merchant_finance`）隐藏，后端二次校验。
- **后端**：`MerchantOpsCoreService`（37 端点）、`MerchantOpsBizService`（20 端点）、`StorefrontPromoService`（4 端点）；迁移 `packages/effect-ts/migrations/0004_merchant_ui.ts`（39 张租户表 + 4 张 keyed 表全部 RLS、`tenant_id` 索引、`mock_idp_identities.disabled`）；`bun run openapi` + `bun run gen:client` 同步 `docs/openapi.json` 与 `schema.d.ts`。
- **演示租户/账号**：独立租户 `tenant-demo-zhongshan`（slug `zhongshan-muying`，「中山火炬母婴生活馆」）；`13900000001` 张经理（主管理员）、`13900000002` 林晓（订单）、`13900000003` 陈果（商品）、`13900000004` 周敏（客服）、`13900000005` 赵会计（财务）、`13900000009` 停用账号；密码均为 `Abcd1234`。`13900000000` 仍为 `test-merchant` 主管理员；旧闭环 seed（`test-merchant` 等）行为不变，演示数据按固定 id 幂等 upsert。
- **端口覆盖**：`scripts/dev.ts`、`scripts/e2e-run.ts` 与三端 `vite.config.ts` 读取 `FOX_API_PORT`（或 `PORT`）、`FOX_OPERATOR_PORT`、`FOX_TENANT_PORT`、`FOX_STOREFRONT_PORT`（默认 8010–8013）；三个 `web-*/package.json` 的 `dev`/`preview` 不再硬编码端口；`PGLITE_DATA_DIR` 可指定数据目录。
- **验证**：`scripts/acceptance/merchant-ui.ts` 已注册为 `scripts/acceptance/run-all.ts` 的 `--group merchant-ui`，证据 `docs/adr/evidence/phase1/merchant-ui.{json,txt}`；新增 Playwright `e2e/merchant-ui.spec.ts`（截图/汇总归档 `docs/adr/evidence/merchant-ui/`）；全量门禁 `typecheck` / `lint` / `build:web` / `test` / `acceptance` / `e2e:blackbox` 通过状态由全量门禁验证。

## 门禁与 CI

```bash
bun install
bun run ci              # typecheck（后端 + 三个前端包 + e2e）→ lint → build:web → test → acceptance
bun run typecheck       # strict + noUncheckedIndexedAccess + exactOptionalPropertyTypes 等；含 e2e
bun run lint            # oxlint：no-restricted-imports 强制分层边界 + 禁止 any；覆盖后端/前端/e2e
bun run build:web       # 构建 web-storefront / web-tenant / web-operator（Vite 8 + Tailwind v4）
bun run test            # vitest（PGlite + 真 Postgres 迁移）+ bun test（web-core 会话/格式化、三端标签映射与商城检索解析）
bun run dev             # 一键本地栈：PGlite seed + API 8010 + 三端 Vite 8011/8012/8013（Ctrl+C 关闭）
bun run dev:reset       # 删除本地 PGlite 数据目录（.data/pglite 或 PGLITE_DATA_DIR）
bun run dev:api         # 仅后端（等价 bun run --cwd packages/effect-ts dev）
bun run dev:storefront  # 商城本地 Vite 8013（/api 代理 8010）
bun run dev:tenant      # 商户端本地 Vite 8012（/api 代理 8010）
bun run dev:operator    # 运营端本地 Vite 8011（/api 代理 8010）
bun run deploy:local    # 本地 compose 部署：Postgres 8000 + api 8010 + 运营端 8011 + 商户端 8012 + 商城 8013（127.0.0.1，带健康检查与就绪轮询；支持 --no-build / --help）
bun run deploy:local:stop  # 停止 compose 栈（docker compose down，不带 -v，保留数据卷）
bun run acceptance      # 验收脚本（每个脚本独立启动随机端口 Postgres + 真实服务子进程）
bun run verify:openapi  # 重新生成 docs/openapi.json 与前端类型客户端并检查无 diff（CI 执行）
bun run e2e:blackbox    # 三端闭环黑盒：清证据/数据 → 起 dev(PGlite) → Playwright 7 阶段 60 步 → 拆栈（不在 bun run ci 内）
bun run e2e:blackbox:only  # 仅跑 Playwright（需 8010/8011/8012/8013 已就绪；E2E_REUSE_STACK=1 时由 e2e:blackbox 复用）
```

`bun run ci` 在 GitHub Actions（`.github/workflows/ci.yml`，bun 1.4.5）执行，前置 `bun run verify:openapi`；ubuntu runner 使用自带 Docker 启动随机端口容器；目标总时长 ≤ ~20 分钟。W6 门禁原始输出见 `docs/adr/evidence/closed-loop/verify-openapi.txt`、`ci-output.txt`、`gate-exit.txt`（本次 `verify:openapi exit=0`、`ci exit=0`）。

测试与证据文档索引：`docs/adr/evidence/closed-loop/summary.md`（W6 闭环黑盒）、`docs/adr/evidence/closed-loop/README.md`（证据目录说明）、`docs/adr/evidence/deploy-local/summary.md`（W7 本地 compose 部署：空卷隔离项目 + 默认项目验证）、`docs/adr/evidence/phase1/summary.md`（验收脚本）、`docs/adr/evidence/closed-loop-backend/README.md`（W4 PGlite 冒烟）、`docs/adr/evidence/closed-loop-web/`（W5 页面截图）、`docs/adr/evidence/blackbox/`（W3 历史）。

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

- 不接真实支付渠道（仅 mock 适配器）；不包含 K8s/云清单；W5 已交付消费者商城前端（`packages/web-storefront`，8013）并补齐商户端/运营端页面；W6 已交付 `bun run dev` 本地 PGlite 单命令栈与三端真实浏览器闭环黑盒（`docs/adr/evidence/closed-loop/`，连续两次全绿）；W7 已将 `compose.yaml` 与 `deploy/` 更新到 W4–W6 代码（新增 `web-storefront` 服务 8013，共 5 服务）并新增 `bun run deploy:local` / `bun run deploy:local:stop`，已在隔离空卷与默认卷上验证（`docs/adr/evidence/deploy-local/`），`docs/openapi.json` 未变、`verify:openapi` 仍为门禁；旧 W3 黑盒 spec 已退役（覆盖并入 W6 7 阶段）；`bun run deploy:local` 仅本地形态，云/K8s/域名 TLS/生产 Postgres 仍待 owner 决定；商品无图片字段（商城用渐变占位，banner 使用运营配置的 `imageUrl`），评价无图片/退货物流。
- `bun run dev` 本地闭环黑盒跑在 PGlite（单连接、无 RLS 强制）之上，RLS 双角色证据由真 Postgres 测试、验收脚本与 W7 compose 部署（真实 Postgres 16.13 + `app_user`）提供；PGlite 仅用于本地开发/演示。
- `MERCHANT_OF_RECORD` 当前仅实现 `platform`（平台收钱再分账）；`merchant` 模式影响与改动点见 `docs/choices-for-owner.md` 第 5 节。
- 对账异常处理为人工核对流程（Phase 1 不提供自动冲正接口）；详见 `docs/runbook.md`。
- 其余 owner 待决事项与当前占位见 `docs/choices-for-owner.md`（真实支付渠道、云/K8s/域名 TLS、商户 MoR、商品规则如手续费/最低提现/负应收追偿/售后仲裁等仍待决定）。
