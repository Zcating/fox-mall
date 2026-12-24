# W6 闭环集成验收摘要（三端真实浏览器黑盒）

- 日期：2026-12-24（W8 预置账号变更后于 2026-12-25 重新从空 `.data/pglite` 运行两次并更新本证据）
- 范围：`bun run dev` 本地 PGlite 单命令开发栈 + `bun run e2e:blackbox` 三端（运营端 8011 / 商户端 8012 / 消费者商城 8013）真实浏览器闭环黑盒，7 个阶段、60 个步骤、1 条顺序用例。
- 结论：连续两次从空 `.data/pglite` 运行均退出码 0，Playwright `expected=1, unexpected=0, skipped=0, flaky=0`，`retries=0`，60 步全部通过；最终数仓/账本/库存/余额数字三方一致。
- W8 预置账号：平台管理员 `admin@fox.dev` / `Abcd1234`、平台客服 `platform-support@foxmall.test` / `Abcd1234`、测试消费者 `13800000000` / `Abcd1234`、测试商户管理员 `13900000000` / `Abcd1234`（商户 `test-merchant`）；本次 e2e 使用新管理员/客服凭据；旧 `platform-admin@foxmall.test` / `platform-admin-pass` 与 `platform-support-pass` 已失效。

## 1. 环境

| 项 | 值 |
|---|---|
| 操作系统 | Windows（本机 worktree） |
| Bun | 1.4.5 |
| Node | 26.15.1（`.vite-plus` 运行时；`run-meta.json` 记录 e2e runner 子进程 `process.version` 为 v26.3.0） |
| Playwright | `@playwright/test` 1.66.1，`chromium` 项目，viewport 1440×900，workers 1，`fullyParallel: false`，`retries: 0`，`forbidOnly: true` |
| 浏览器 | `E2E_CHROMIUM_EXECUTABLE=%LOCALAPPDATA%\ms-playwright\chromium-1208\chrome-win64\chrome.exe`（本机 ms-playwright 缓存为 `chromium-1208` / `chromium_headless_shell-1208`，而 1.66.1 默认期望 `chromium-1260`） |
| 端口 | API `127.0.0.1:8010`，operator `http://localhost:8011`，tenant `http://localhost:8012`，storefront `http://localhost:8013` |
| 数据目录 | `<repo>/.data/pglite`（PGlite 单连接，已 gitignore；每轮 `e2e:blackbox` 先删除再从空库迁移 + seed） |
| 测试入口 | `e2e/closed-loop.spec.ts`（单条顺序用例）+ `e2e/context.ts`、`e2e/state.ts`、`e2e/helpers.ts`、`e2e/phases/01-onboarding.ts` … `07-wrapup.ts` |

## 2. 两次连续运行（均从空 `.data/pglite`）

| 运行 | 命令 | 退出码 | expected | unexpected | skipped | flaky | 步骤数 | Playwright 用例耗时 | 整个 `e2e:blackbox` 耗时（含重置+起栈+拆栈） | 证据归属 |
|---|---|---|---|---|---|---|---|---|---|---|
| Run 1 | `bun run e2e:blackbox` | 0 | 1 | 0 | 0 | 0 | 60 | `1 passed (1.0m)`（`run-1.log`） | 71.3s（`run-1-meta.json` `durationMs=71285`） | `run-1.log`、`run-1-meta.json`、`state-1.json`（suffix `my1sfdbd5zd`） |
| Run 2（最终） | `bun run e2e:blackbox` | 0 | 1 | 0 | 0 | 0 | 60 | 53.7s（`playwright-report.json` 用例 `duration=53670ms`；`run.log`：`1 passed (1.4m)`） | 90.4s（`run-2-meta.json` / `run-meta.json` `durationMs=90399`）；报告总耗时 84.7s | 本目录 `playwright-report.json`、`html-report/`、`screenshots/`、`export/`、`state.json`、`state-2.json`、`run.log`、`run-events.log`、`run-meta.json`（suffix `my1sgz1slvw`） |

- 两次运行的 `run-meta.json` 均记录 `reuseStack=false`、`apiPort=8010`、`dataDir=<repo>\.data\pglite`。
- `run.log` 与 `run-2.log` 内容相同，为最终 Run 2 的 Playwright 输出；`state-1.json` / `state-2.json` 分别保留两次运行的实体 ID。
- Run 2 期间 `dev-stack.log` 为 `bun run dev` 子进程原始日志（含 `[seed] [api] [operator] [tenant] [storefront]` 前缀）；`dev-stack.txt` 为同一天手工 `bun run dev` 启动与探活记录（`[seed] seed: platform tenant + test merchant tenant + 4 accounts + qualification + shop profile + 4 settings ready (migrations applied: 3)`、`/health/ready` 200、三端首页 200、登录 200、`/storefront/home` 200、`bun run dev:reset` 输出）。

## 3. 分阶段步骤与 UI + 后端断言

### 阶段 1：入驻审核（`01-onboarding.ts`，截图 01–05）

- 商户端 `/login` 登录页：封面为 HTML 文案 + 内联 SVG 且 SVG 内 `<text>` 元素数量为 0（沿用 W3 封面断言）。
- 商户 A 在 `/apply` 提交入驻申请（`E2E 星河优选 <suffix>`，slug `e2e-shop-a-<suffix>`）；运营端 `/login` 登录后 `/onboarding` 审核通过。
- 断言：申请 `approved`、租户 `active`、商户 A 租户 `da73c343-d222-41db-88f8-c59137ff5472`（Run 1 为 `3c41a353-64e9-4e94-93fa-28c97064902d`）、管理员可登录（`e2e-admin-a-<suffix>@foxmall.test`）、店铺 slug 为 `e2e-shop-a-<suffix>`。
- 商户 A 管理员通过商户端 UI 登录并进入商品与库存页。

### 阶段 2：平台配置（`02-platform-config.ts`，截图 06–08）

- 运营端 `/categories` 新增一级类目 `E2E 精选 <suffix>`（slug `e2e-picks-<suffix>`，id `f9a3879f-f922-4aaf-b37f-84c63c1f5fcf`）与二级类目 `E2E 香氛 <suffix>`（slug `e2e-fragrance-<suffix>`，id `b367f914-8683-43d5-af1c-eef43cdc4ef9`）；校验 seed 默认根 `cat-general` / 叶子 `cat-general-default` 仍保留。
- 运营端 `/content` 新增 Banner `E2E 焕新季 <suffix>`（`linkType=search`、`linkTarget=香薰`、sort 1、生效窗口 now−1d … now+30d，id `68b2973e-0a34-449a-8a62-910aa6234768`）。
- 运营端 `/merchants` 核对默认配置：`commissionBps=500`、WELCOME 券 `minSubtotalCents=5000` / `discountCents=500`（不修改默认配置）。

### 阶段 3：商户上架与运营内容（`03-merchant-listing.ts`，截图 09–16）

- 商户 A `/shop-profile` 保存店铺资料：displayName `星河优选旗舰店`、announcement `满 99 包邮，7 天无理由退换。`、logoUrl `http://localhost:8013/banners/banner-home.svg`。
- 商户 A `/products` 创建仓库 `WH-A-<SUFFIX>`，创建商品 `E2E 香薰礼盒 <suffix>`（¥199.00 / 19900 分，库存 20，挂新建二级类目）与 `E2E 原木收纳盒 <suffix>`（¥59.00 / 5900 分，库存 30，挂默认叶子类目 `cat-general-default`），各建 SKU、入库并提交审核。
- 商户 B 经商户端 `/apply` 提交 `E2E 山野风物 <suffix>`（slug `e2e-shop-b-<suffix>`），运营端 `/onboarding` 审核通过；租户 `70ac5940-52ce-488f-9cdc-fc2615edd570`（Run 1 为 `5afd1d03-1902-4ace-9bd6-728e07aba999`）；商户端切换会话到商户 B，建仓库 `WH-B-<SUFFIX>`、商品 `E2E 冷萃茶包 <suffix>`（¥69.00 / 6900 分，库存 40，挂新建二级类目）并入库送审。
- 运营端 `/products` 审核通过 A1、A2、B1；`/content` 配置推荐位（`key=e2e-picks-<suffix>`，标题 `E2E 为你精选`，3 个商品 A1/A2/B1，id `1c95525a-06ca-4060-9485-1ca23764e3f0`）与活动专区（标题 `E2E 冬日暖意节`，标签 `限时活动`，时间窗生效，商品 A1/A2/B1，id `7236c03c-b4dd-43f4-89eb-5bc7850dfb11`）。

### 阶段 4：商城购物、拆单、支付（`04-storefront-shopping.ts`，截图 17–29）

- 消费者在商城 `/register` 注册并登录：`e2e-customer-<suffix>@foxmall.test` / `e2e-customer-pass`，名称 `E2E 消费者`，id `9a219a0c-31e0-485e-a3da-87f8f17a8123`。
- 首页 `/` 展示 Banner 1 个、推荐位 1 个、活动专区 1 个（UI 与 `/storefront/home` API 双向核对）；关键词搜索 `香薰`；类目筛选；价格区间筛选；价格排序；分页：API 创建 13 个 `E2E 分页商品 01..13 <suffix>`（¥10.00）使该类目共 15 个商品，页大小 12 → 第 1 页 12 张卡片、第 2 页 1 张。
- 商品详情 A1：收藏 → 收藏页可见 → 加购；地址簿新增默认地址 `浙江省 杭州市 西湖区 文三路 478 号 A 座 1201`（id `664d0ed4-6c3e-4a70-960f-07f3027f9a5d`）；商户 B 商品 B1 加购。
- 购物车按商户分组为 2 组，每组选择 WELCOME 券：A 小计 19900 − 500 = 19400，B 小计 6900 − 500 = 6400，应付合计 25800。
- 结算一次提交按商户拆单为 2 笔订单（派生幂等键）：a1 `9290a135-6afb-405b-bac4-86fd3aeab37f`（ORD-1798125899929-abdb8f94）、b1 `8cfa1538-dbb2-43fb-8451-90b8ea61b398`（ORD-1798125899949-ca6af14c）。
- 两单分别进入模拟收银台 `/pay/:tenantId/:orderId/:paymentId` 支付确认 → `fulfilling`（自动生成发货单），支付 id 分别为 `3b259402-1cc2-46cc-8503-d0ba5abd77af`、`2492cbee-42e1-464d-8b37-fe1819f1353d`；5% 佣金 A=970、B=320。

### 阶段 5：履约、评价、取消、售后退款（`05-fulfillment-after-sales.ts`，截图 30–42）

- 商户 A 在 `/orders` 对 a1 发货：承运商 `顺丰速运`、运单号 `SF<suffix>A1` → 订单 `shipped`（发货单同步）。
- 消费者在商城订单详情看到承运商/运单号并确认收货 → `completed`。
- 消费者对 A1 评价 5 星 + `包装精致，香气干净，物流很快。`；商品详情展示平均分 5.0、1 条评价、作者脱敏 `E***`，不出现邮箱/`userId`。
- 消费者再下未支付订单（A2，小计 5900 − 500 = 应付 5400）并取消 → `cancelled`，A2 库存预占 1→0、可用 29→30 回补。
- 售后退款申请：
  - a1 部分申请 ¥30.00（3000 分），原因 `包装盒边角轻微磕碰，申请部分补偿。` → 商户 A 拒绝并填写原因 → 申请 `rejected`，订单仍 `completed`，`refundedCents=0`，无退款行，账本仍 1 笔交易 / 3 条分录，A1 库存不变（onHand 19 / available 19）。
  - b1 全额申请 ¥64.00（6400 分），原因 `不想要了，申请全额退款。` → 商户 B 同意 → 订单 `refunded`，退款 `succeeded` 金额 6400（`reason=full`），申请 `approved` 且写入 `refundId=49160404-3ca7-4a28-9c67-146b2053eabe`，支付 `refunded`，账本退款交易：借 `platform_commission` 320 + `merchant_receivable` 6080 / 贷 `refund` 6400（借贷平衡），商户 B 应收净额 0；B1 库存 39 → 40（reserved 0 / available 40）。

### 阶段 6：对账、结算、提现（`06-finance.ts`，截图 43–50）

- 运营端 `/reconciliation` 以业务日 `2026-12-24`（UTC 当日）运行对账：商户 A run `3bb8d91e-d0f9-4082-8303-5931eb47f85d`，三净额 `channelNetCents = ledgerNetCents = ordersNetCents = 19400`，`exceptionCount=0`，`matched`；商户 B run `84a37e7a-2ba4-472f-badd-8d28569d54ff`，三净额均 0（支付 6400 − 全额退款 6400），`exceptionCount=0`。
- 仅商户 A 生成 pending 结算单 `f7b16edd-54ee-4b76-a1d0-26fdee8aaa06` 金额 18430（19400 − 970 佣金）；商户 B 净额 0 不建单（符合设计）。
- 运营端 `/settlements` 确认 A 结算单 → `confirmed`；账本交易借 `merchant_receivable` 18430 / 贷 `merchant_balance` 18430；余额 API：`balanceCents=18430, receivableCents=0, pendingSettlementCents=0, availableCents=18430`。
- 商户 A `/finance` 通过 UI 申请提现 ¥100.00（10000 分）与 ¥50.00（5000 分）→ 待处理提现 15000、可用 3430。
- 运营端 `/withdrawals` 同意 ¥100 → `paid`，`payoutRef=MOCK-PAYOUT-8e929fc7-fe93-45f1-a772-bd130e44629c`，账本交易借 `merchant_balance` 10000 / 贷 `merchant_payout` 10000；余额 `balanceCents=8430, pendingWithdrawalCents=5000, availableCents=3430`。
- 运营端拒绝 ¥50 并填写原因 → `rejected`，余额不变（8430 / pendingWithdrawal 0 / available 8430），账本不新增交易（仍 3 笔 / 7 条）。
- 商户 B 余额全 0。

### 阶段 7：收尾、导出、权限与隔离、商城展示（`07-wrapup.ts`，截图 51–56 + `permission-redirect.png`）

- 运营端 `/reconciliation` 最终视图 + `/reports`/导出下载：下载的商户 A 导出包保存为 `export/export-da73c343-d222-41db-88f8-c59137ff5472.json`；断言 2 笔订单（a1 `completed`、未支付 `cancelled`）、3 笔账本交易 / 7 条分录、每笔交易借贷平衡、带符号账户合计：`user_payment +19400`、`platform_commission −970`、`merchant_receivable 0`、`merchant_balance −8430`、`merchant_payout −10000`、`refund 0`，总和 0。
- 商城 UI 展示：首页 Banner 1 / 推荐位 1 / 活动 1、类目筛选 15 个商品、活动专区页、店铺页。
- 权限与 RBAC 冒烟（API）：
  - 消费者令牌 `GET /merchant/products` 200（平台租户视角商品目录，不含商户 B 商品），但覆盖 `x-tenant` 到商户租户时 403；`/merchant/finance/balance`、`/merchant/orders`、`/platform/tenants`、结算确认均 403。
  - 商户 A 令牌读取商户 B 的商品/订单 404；`/platform/tenants` 403。
  - 平台客服令牌只读接口 200（`/platform/finance/settlements`），提现同意、创建类目 403。
- 全新浏览器上下文：商城登录态打开商户端 `/products` 或运营端 `/onboarding` 被重定向到 `/login`（截图 `screenshots/permission-redirect.png`）。
- 商户隔离列表：商户 A 商品 15、订单 2，跨租户读取被拒。

## 4. 最终 Run 2 关键数字（suffix `my1sgz1slvw`）

### 4.1 商户与配置

| 项 | 值 |
|---|---|
| 商户 A | `E2E 星河优选 my1sgz1slvw`，slug `e2e-shop-a-my1sgz1slvw`，tenant `da73c343-d222-41db-88f8-c59137ff5472`，仓库 `WH-A-MY1SGZ1SLVW`，店铺 `星河优选旗舰店` |
| 商户 B | `E2E 山野风物 my1sgz1slvw`，slug `e2e-shop-b-my1sgz1slvw`，tenant `70ac5940-52ce-488f-9cdc-fc2615edd570`，仓库 `WH-B-MY1SGZ1SLVW` |
| 新建类目 | 根 `e2e-picks-my1sgz1slvw`（`f9a3879f-…`）、子 `e2e-fragrance-my1sgz1slvw`（`b367f914-…`）；默认 `cat-general` / `cat-general-default` 保留 |
| 内容 | banner `E2E 焕新季 my1sgz1slvw`（`68b2973e-…`）、推荐位 `e2e-picks-my1sgz1slvw`（`1c95525a-…`）、活动 `E2E 冬日暖意节`（`7236c03c-…`） |
| 商品 | A1 ¥199.00×20；A2 ¥59.00×30；B1 ¥69.00×40；13 个分页商品 ¥10.00（该类目共 15 个） |
| 消费者 | `e2e-customer-my1sgz1slvw@foxmall.test`，地址 `浙江省 杭州市 西湖区 文三路 478 号 A 座 1201` |

### 4.2 订单 / 支付 / 退款 / 库存

| 对象 | 关键数字 |
|---|---|
| 拆单结算 | 购物车 2 个商户组；A 19900−500=19400（佣金 970），B 6900−500=6400（佣金 320）；合计 25800；一次结算拆 2 单（幂等） |
| a1 | 订单 `9290a135-…`；支付 19400 → `fulfilling`；发货 `顺丰速运 / SFmy1sgz1slvwA1` → `shipped` → 确认收货 `completed`；评价 5 星、平均 5.0、1 条、作者 `E***`；A1 库存 20→19 |
| b1 | 订单 `8cfa1538-…`；支付 6400 → `fulfilling`；全额退款 6400 → `refunded`（退款 `49160404-…`）；B1 库存 39→40 |
| 未支付单 | 订单 `b1c46ca5-…`；小计 5900 − 500 = 应付 5400；取消 → `cancelled`；A2 预占 1→0、可用 29→30 |
| 部分退款申请 | a1 ¥30.00（3000 分）申请 `39552337-…` 被商户 A 拒绝；订单仍 `completed`、`refundedCents=0`、无退款行、账本不变（A 1 笔 / 3 条）、库存不变（19/19） |
| 全额退款申请 | b1 ¥64.00（6400 分）申请 `92c91b53-…` 经商户 B 同意 → approved + `refundId`；退款交易借 `platform_commission` 320 + `merchant_receivable` 6080 / 贷 `refund` 6400（平衡）；B 应收净 0 |

### 4.3 对账 / 结算 / 提现 / 余额 / 账本

| 步骤 | 断言数字 |
|---|---|
| 对账（2026-12-24） | A run `3bb8d91e-…` `matched`，channel = ledger = orders = 19400，exceptions 0；B run `84a37e7a-…` `matched`，三净额 0，exceptions 0 |
| pending 结算单 | 仅 A：`f7b16edd-…`，18430 分（19400 − 970）；B 无 |
| 结算确认 | A `confirmed`；账本 借 `merchant_receivable` 18430 / 贷 `merchant_balance` 18430；余额 API：balance 18430、receivable 0、pendingSettlement 0、available 18430 |
| 提现申请 | A 申请 10000 + 5000 = pending 15000，available 3430 |
| 提现同意 | 10000 → `paid`；`payoutRef=MOCK-PAYOUT-8e929fc7-fe93-45f1-a772-bd130e44629c`；账本 借 `merchant_balance` 10000 / 贷 `merchant_payout` 10000；余额 balance 8430、pendingWithdrawal 5000、available 3430 |
| 提现拒绝 | 5000 → `rejected`；余额不变（8430 / 0 / 8430）；账本不新增（A 仍 3 笔 / 7 条） |
| 商户 B 余额 | receivable / balance / pending / available 全 0 |
| 导出包（A） | 2 笔订单（1 completed + 1 cancelled）、3 笔账本交易 / 7 条分录，每笔平衡；带符号合计 `user_payment +19400, platform_commission −970, merchant_receivable 0, merchant_balance −8430, merchant_payout −10000, refund 0`，总和 0 |

### 4.4 权限与隔离

| 检查 | 结果 |
|---|---|
| 消费者 token `GET /merchant/products` | 200（平台租户视角，不含商户 B 商品）；覆盖 `x-tenant` 为商户租户 403 |
| 消费者 token 访问财务/订单/平台租户/结算确认 | 403 |
| 商户 A token 读商户 B 商品/订单 | 404 |
| 商户 A token `/platform/tenants` | 403 |
| 平台客服只读 `/platform/finance/settlements` | 200 |
| 平台客服提现同意 / 创建类目 | 403 |
| 全新浏览器上下文：商城登录后打开商户端/运营端 | 重定向 `/login`（`permission-redirect.png`） |
| 商户 A 列表 | 商品 15、订单 2；跨租户读取被拒 |

## 5. 截图索引（按阶段）

| 阶段 | 截图 |
|---|---|
| 01 入驻审核 | `01-tenant-login.png`、`02-tenant-apply-submitted.png`、`03-operator-login.png`、`04-operator-onboarding-pending.png`、`05-operator-onboarding-approved.png` |
| 02 平台配置 | `06-operator-categories.png`、`07-operator-content-banner.png`、`08-operator-merchants.png` |
| 03 商户上架与内容 | `09-tenant-shop-profile.png`、`10-tenant-products-inventory.png`、`11-tenant-products-submitted.png`、`12-tenant-apply-b.png`、`13-operator-onboarding-b-approved.png`、`14-operator-product-review.png`、`15-operator-content-recommendations.png`、`16-operator-content-activities.png` |
| 04 商城购物/收银/待发货 | `17-storefront-register.png`、`18-storefront-home.png`、`19-storefront-search.png`、`20-storefront-products-pagination.png`、`21-storefront-product-detail.png`、`22-storefront-favorites.png`、`23-storefront-addresses.png`、`24-storefront-cart.png`、`25-storefront-checkout.png`、`26-storefront-checkout-success.png`、`27-storefront-cashier.png`、`28-storefront-cashier-success.png`、`29-storefront-order-fulfilling.png` |
| 05 履约/评价/取消/售后 | `30-tenant-orders.png`、`31-tenant-order-shipped.png`、`32-storefront-order-shipped.png`、`33-storefront-order-completed.png`、`34-storefront-order-reviewed.png`、`35-storefront-product-reviewed.png`、`36-storefront-checkout.png`、`37-storefront-checkout-2.png`、`38-storefront-order-cancelled.png`、`39-storefront-refund-requested.png`、`40-storefront-refund-requested-full.png`、`41-tenant-refund-rejected.png`、`42-tenant-refund-approved.png` |
| 06 对账/结算/提现 | `43-operator-reconciliation.png`、`44-operator-settlements.png`、`45-operator-settlements-confirmed.png`、`46-tenant-finance.png`、`47-tenant-finance-withdrawals.png`、`48-operator-withdrawals.png`、`49-operator-withdrawals-paid.png`、`50-operator-withdrawals-rejected.png` |
| 07 收尾/导出/商城展示 | `51-operator-reconciliation-final.png`、`52-operator-export.png`、`53-storefront-home-final.png`、`54-storefront-category-filter.png`、`55-storefront-activity.png`、`56-storefront-shop.png` |
| 权限隔离 | `permission-redirect.png` |

共 56 张编号截图 + 1 张权限重定向截图（截图 01–56 位于 `screenshots/`）。

## 6. 证据文件索引

| 文件/目录 | 内容 |
|---|---|
| `playwright-report.json` | Run 2 Playwright JSON 报告（`expected=1, unexpected=0, skipped=0, flaky=0`，duration 84720.66ms，用例 duration 53670ms，60 个步骤标题与耗时，60 步 stdout 日志） |
| `html-report/` | Run 2 Playwright HTML 报告（`open: never`） |
| `test-results/` | Playwright 输出目录（失败才保留 trace/截图；本次全绿为空目录） |
| `screenshots/` | 56 张阶段截图 + `permission-redirect.png` |
| `export/export-da73c343-d222-41db-88f8-c59137ff5472.json` | 运营端 UI 下载的商户 A 导出包（订单/账本分录/签名合计） |
| `run.log` / `run-2.log` | Run 2 Playwright 控制台输出（与 `run.log` 相同） |
| `run-1.log` | Run 1 Playwright 控制台输出（`1 passed (1.0m)`） |
| `run-1-meta.json` / `run-2-meta.json` / `run-meta.json` | 每次 `e2e:blackbox` 的退出码、起止时间、耗时、端口、数据目录、node/bun 版本（`run-meta.json` 等于 `run-2-meta.json`） |
| `state.json` / `state-2.json` | Run 2 全量实体 ID（商户 A/B、类目、内容、商品、消费者、订单、财务、退款；suffix `my1sgz1slvw`） |
| `state-1.json` | Run 1 全量实体 ID（suffix `my1sfdbd5zd`） |
| `run-events.log` | 用例按时间顺序的关键事件日志（截图、拆单、支付、发货、退款、对账、结算、提现、导出、RBAC/隔离断言） |
| `dev-stack.log` | Run 2 期间 `scripts/dev.ts` 启动/子进程完整日志（seed、API、三端 Vite、探活、退出） |
| `dev-stack.txt` | 2026-12-25 手工 `bun run dev` 启动 + 探活 + 账号登录/手机号 UI 检查 + `dev:reset` 文本记录（W8 更新） |
| `verify-openapi.txt` | `bun run verify:openapi` 原始输出（重新生成 `docs/openapi.json` 103 paths 与 `schema.d.ts`） |
| `ci-output.txt` | `bun run ci`（typecheck → lint → build:web → test → acceptance）原始输出 |
| `gate-exit.txt` | 门禁退出码记录（`verify:openapi` / `ci` 的退出码） |

### 门禁状态（以文件实际内容为准）

- `verify-openapi.txt`：`bun run verify:openapi` 输出——`wrote docs/openapi.json (103 paths, openapi 3.1.0)`、`openapi-typescript 7.13.0` 重新生成 `src/api/schema.d.ts`（后接 `git diff --exit-code` 检查）。
- `ci-output.txt`：`bun run ci` 全流程输出——typecheck（后端 + 三前端 + e2e）→ lint → build:web → test（`effect-ts` 12 个测试文件 / 72 项通过；`web-core`、`web-tenant` 4 项、`web-operator` 3 项、`web-storefront` 6 项通过）→ acceptance（8 个脚本：`seed-accounts`（新/旧/测试账号与 seed 重跑幂等）、`inventory-concurrency`、`cross-tenant-isolation` 22/22 拒绝 + 30 项非泄漏检查、`payment-callback`、`ledger-property` 120000 次随机操作 0 违例、`refund-consistency`、`config-behavior`、`closed-loop` 全部 PASS，`allPassed=true`）。
- `gate-exit.txt`：`verify:openapi exit=0`、`ci exit=0`。

## 7. 复现步骤

```powershell
# 1) 浏览器：本机 ms-playwright 为 chromium-1208，而 @playwright/test 1.66.1 期望 chromium-1260
$env:E2E_CHROMIUM_EXECUTABLE = "$env:LOCALAPPDATA\ms-playwright\chromium-1208\chrome-win64\chrome.exe"
#    或先安装匹配版本：bunx playwright install chromium

# 2) 一键：清理证据 + 删除 .data/pglite + 起 dev 栈（seed/API/三 Vite）+ Playwright + 拆栈
bun run e2e:blackbox

# 可选：复用已在运行的本地栈（不重置数据、不启动/停止 dev）
$env:E2E_REUSE_STACK = "1"; bun run e2e:blackbox

# 只跑 Playwright（需 8010/8011/8012/8013 已就绪）
bun run e2e:blackbox:only
```

- 端口/URL 可用 `E2E_API_URL`、`E2E_OPERATOR_URL`、`E2E_TENANT_URL`、`E2E_STOREFRONT_URL` 覆盖；`PORT` 可改 API 端口（默认 8010）。
- 浏览器缺失报错形态：`Executable doesn't exist ... chromium-1260\chrome.exe`；两种解法：设置 `E2E_CHROMIUM_EXECUTABLE` 指向本机已有的 Chromium，或 `bunx playwright install chromium` 安装 1.66.1 期望的版本。
- 本次两次绿灯运行均使用 `E2E_CHROMIUM_EXECUTABLE=%LOCALAPPDATA%\ms-playwright\chromium-1208\chrome-win64\chrome.exe`。
