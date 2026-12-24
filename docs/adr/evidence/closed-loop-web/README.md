# W5 三端前端冒烟与页面截图证据（closed-loop-web）

> **历史归档说明**：本目录是 W5（2026-12-24）的历史前端验证归档，原始输出与截图仍提到旧管理员凭据（`platform-admin@foxmall.test` / `platform-admin-pass` 等）。这些**不是**当前凭据；当前账号见根 `README.md`「演示/测试账号」与 `docs/runbook.md`。原始输出文件保持原样，不做改写。

- 日期：2026-12-24
- 环境：Windows，Bun 1.4.5，Node 26.15.1；API `bun run --cwd packages/effect-ts dev` 运行 PGlite 模式（未设置 `DATABASE_URL`，`PORT=8010`，数据目录 `packages/effect-ts/.data/pglite`）；三端 Vite 本地 dev 运行在 `http://localhost:8011`（运营端）、`8012`（商户端）、`8013`（消费者商城），`/api` 代理到 `http://127.0.0.1:8010`。
- 相关文档：`README.md`（W5 功能与路由）、`docs/runbook.md`（第 7/8 节与第 8 节命令表）、`docs/adr/0009-closed-loop.md`。

## 覆盖范围

冒烟脚本 `smoke.mjs` 通过 API 造数 + Playwright 真实浏览器操作，覆盖 W5 三端关键页面与交互，并保留 49 张截图。

- 账号/数据：平台管理员 `platform-admin@foxmall.test`；两家新入驻商户（星河优选贸易有限公司 / 山野风物商贸有限公司，含仓库、商品、SKU、库存、店铺资料）；平台类目（家居生活/食品茶饮/服饰鞋包 + 二级类目，以及通过运营端 UI 新增的数码配件/充电设备）；3 条首页 Banner、推荐位 `home-picks`、活动专区“冬日暖意生活节”；固定消费者 `linxi-*@w5.test`（地址、收藏、已完成/已发货/已退款/待支付订单与评价、售后申请）；UI 消费者 `suwan-*@w5.test` 完整注册与下单流程。
- 商城（`packages/web-storefront`，8013）：`/login`、`/register`、`/`（banner 轮播、两级类目、推荐位、活动专区，含 390×844 移动端）、`/products`（类目筛选）、`/products/:id`（SKU、评价）、`/shops`、`/shops/:slug`、`/activities/:id`、`/cart`（跨商户分组、优惠券可用/不可用、改量/删除）、`/checkout`（地址选择/新增、按商户优惠券与拆单试算）、`/pay/:tenantId/:orderId/:paymentId`（模拟收银台、成功页）、`/orders`、`/orders/:tenantId/:orderId`（已发货/已完成/已退款/待发货、确认收货、评价、退款申请）、`/favorites`、`/addresses`。
- 商户端（`packages/web-tenant`，8012）：`/products`（两级类目创建、商品编辑）、`/orders` 与发货、`/refund-requests`（详情弹窗、拒绝/同意）、`/finance`（余额与结算、提现申请）、`/shop-profile`（资料保存）。
- 运营端（`packages/web-operator`，8011）：`/categories`（一级/二级类目、重复 slug 校验）、`/content`（Banner/推荐位/活动专区三标签、Banner 新增）、`/merchants`（店铺资料展示）、`/settlements`（结算确认）、`/withdrawals`（通过/拒绝，含备注弹窗）、`/reconciliation`（对账批次）。

## 执行步骤与结果

| 步骤 | 操作 | 结果 |
|---|---|---|
| 1 | 重置 PGlite：停止 8010 进程，删除 `packages/effect-ts/.data/pglite`，执行 `bun run --cwd packages/effect-ts seed` | exit 0；输出 `seed: platform tenant + admin + support + 4 settings ready (migrations applied: 3)` |
| 2 | 后台启动 `$env:PORT="8010"; bun run --cwd packages/effect-ts dev` | `/health/ready` 返回 `{"status":"ready","database":true}`；`http://127.0.0.1:8010` 监听 |
| 3 | 后台启动 `bun run dev:operator` / `bun run dev:tenant` / `bun run dev:storefront` | `http://localhost:8011`、`8012`、`8013` 均返回 200 |
| 4 | `bun docs/adr/evidence/closed-loop-web/smoke.mjs` | exit 0；输出 `smoke complete`，生成 49 张截图；原始日志见 `smoke-output.txt` |

`smoke.mjs` 的阶段：

1. API 造数：两级类目、两家商户入驻并审核通过、仓库、6 个已审核商品（含多 SKU）、入库、店铺资料、3 条 Banner、推荐位、活动专区；固定消费者注册登录、两个地址、收藏、4 笔订单（A 已完成并带 5★/4★ 两条评价与待审核售后；B1 已发货且售后被拒；B2 已退款且售后已同意；C 待支付）以及购物车商品。
2. 运营端 UI：新增一级类目“数码配件”和二级类目“充电设备”，重复 slug 触发校验错误并同步截图；内容管理创建 Banner 并切换三个标签；商户与配置页展示店铺资料；商城匿名登录/注册页截图；固定消费者浏览首页、筛选商品、查看详情评价、店铺/活动页、购物车选券、结算选券、收藏、地址、订单列表与三种订单详情、模拟收银台支付成功；另截 390×844 移动端首页。
3. 商户端 + 商城交易 UI：商户创建带两级类目的商品并编辑标题；商户对 UI 新订单发货；拒绝固定消费者的售后申请；保存店铺公告；UI 消费者从 `/register` 开始搜索商品、加购、收藏、新增地址、用优惠券提交订单、收银台支付、确认收货、提交评价与退款申请；商户在退款申请页查看详情并通过该申请。
4. 资金闭环：调用对账 `POST /platform/reconciliation/run`（两家商户均 `matched`）生成待确认结算单；运营端确认星河优选结算；商户端基于可用余额发起 ¥300、¥100 两笔提现；运营端通过 ¥300、拒绝 ¥100；最后回访商城商品详情确认新评价展示。

## 冒烟与截图复核中发现并修复的问题

1. 商城购物车/结算不可用优惠券直接显示后端原因码 `coupon_threshold_not_met`：在 `packages/web-storefront/src/lib/labels.ts` 增加 `couponIneligibleReason`，购物车与结算页统一显示“当前商品金额未达到使用门槛 / 优惠券已过期 / 当前订单不满足使用条件”，并补充单元测试。
2. 商城首页 3 个 Banner SVG 内置了标题/副标题/CTA 文案，与 `BannerCarousel` 叠加的标题与“立即查看”按钮重复，桌面端按钮箭头压住标题、移动端内置标题被裁切：重绘 `packages/web-storefront/public/banners/*.svg` 为纯抽象图形背景，统一由轮播组件渲染标题与 CTA。
3. 运营端类目/运营位校验直接显示英文后端错误（如 `category slug exists`）：新增 `packages/web-operator/src/features/operator-errors.ts` 映射类目、Banner、推荐位、活动专区等已知错误为中文文案，`categories.tsx` 与 `content.tsx` 改用该 helper。
4. 运营端提现管理表格 9 列在 1440px 下拥挤（操作列竖排、展示完整申请人 UUID 与幂等键、已处理行过高）：精简为 7 列，商户/申请人/打款流水号使用短 ID + `title` 悬浮完整值，处理结果压缩为两行，操作列不换行。
5. 商户端店铺资料“最近更新”显示原始用户 UUID：改为“商户管理员（短 ID） · 时间”，并为商户端 W5 页面统一接入 `packages/web-tenant/src/lib/error-text.ts` 中文化错误提示。
6. 冒烟脚本本身：整页截图前滚回顶部避免 sticky 顶栏出现在截图中部；Banner 图片使用 `http://localhost:8013/banners/*.svg` 绝对地址使 8011 运营端缩略图正常加载；适配两级类目选择、优惠券选择器（仅点击可用券）、正确评价 SKU 映射与商户当前可提现余额（¥300/¥100）。

本轮未修改 `compose.yaml` 与后端业务逻辑，未发现需要后端补齐的 API 缺口；`docs/openapi.json` 与生成的 `packages/web-core/src/api/schema.d.ts` 无变化（`verify:openapi` 通过）。

## 截图索引

### 消费者商城（`storefront-*.png`，24 张）

- `storefront-07-login.png`、`storefront-08-register.png`：storefront 变体登录/注册页（沿用左侧封面与右侧 584px 表单布局）。
- `storefront-01-home.png`、`storefront-01b-home-mobile.png`：首页 Banner 轮播、两级类目、推荐位、活动专区（桌面与移动端）。
- `storefront-02-products.png`、`storefront-02b-products-filtered.png`、`storefront-03-product-detail.png`：商品列表、按“香氛蜡烛”筛选、商品详情与评价、加购/收藏。
- `storefront-04-shops.png`、`storefront-05-shop-detail.png`、`storefront-06-activity.png`：全部店铺、店铺详情、活动专区商品。
- `storefront-09-cart.png`、`storefront-10-checkout.png`：跨商户购物车（可用/不可用优惠券文案）、确认订单（地址选择、按商户优惠券、拆单金额）。
- `storefront-11-cashier.png`、`storefront-11b-cashier-success.png`、`storefront-11c-order-detail-fulfilling.png`：待支付订单收银台、支付成功、待发货订单详情。
- `storefront-12-orders.png`、`storefront-13-order-detail-completed.png`、`storefront-14-order-detail-shipped.png`、`storefront-15-order-detail-refunded.png`：订单列表与已完成/已发货/已退款详情（评价、售后记录、退款记录、物流、支付信息）。
- `storefront-16-favorites.png`、`storefront-17-addresses.png`、`storefront-18-checkout-success.png`：收藏、地址簿、提交订单成功。
- `storefront-19-order-detail-ui-flow.png`、`storefront-20-product-detail-reviewed.png`：UI 消费者注册后完整下单/收货/评价/申请退款详情，以及评价同步到商品详情。

### 商户端（`tenant-*.png`，11 张）

- `tenant-01-products-category.png`、`tenant-02-products-edit-dialog.png`：商品列表（两级类目展示与新建）、编辑商品弹窗。
- `tenant-03-order-detail-shipped.png`：商户订单发货后详情。
- `tenant-04-refund-requests.png`、`tenant-04b-refund-requests-decided.png`、`tenant-04c-refund-detail-dialog.png`、`tenant-05-refund-approve-dialog.png`：退款申请列表、拒绝/同意后状态、详情弹窗、同意备注弹窗。
- `tenant-06-finance.png`、`tenant-06b-finance-final.png`、`tenant-07-finance-withdrawals.png`：资金与提现（余额、结算记录、提现申请与提现记录）。
- `tenant-08-shop-profile.png`：店铺资料编辑与买家端预览。

### 运营端（`operator-*.png`，14 张）

- `operator-01-categories.png`、`operator-01b-category-validation-error.png`：类目管理列表、重复 slug 中文校验提示。
- `operator-02-content-banners.png`、`operator-02b-content-banner-created.png`、`operator-03-content-recommendations.png`、`operator-04-content-activities.png`：运营位管理三个标签与新增 Banner 后列表。
- `operator-05-merchants-shop-profile.png`：商户列表中的店铺资料展示。
- `operator-06-settlements.png`、`operator-06b-settlement-confirm-dialog.png`、`operator-06c-settlements-confirmed.png`、`operator-08-reconciliation.png`：结算列表、确认弹窗与确认结果、对账批次。
- `operator-07-withdrawals.png`、`operator-07b-withdrawal-approve-dialog.png`、`operator-07c-withdrawals-decided.png`：提现列表、通过打款弹窗、通过/拒绝后的处理结果。

## 本地验证

- `bun run typecheck`：exit 0（effect-ts、web-core、web-tenant、web-operator、web-storefront、e2e）。
- `bun run lint`：exit 0（仅有既有 effect-ts 仓库函数 warning）。
- `bun run build:web`：exit 0（三个前端均构建成功）。
- `bun run test`：exit 0（effect-ts 12 文件 72 用例；web-core、web-tenant、web-operator、web-storefront 全部通过）。
- `bun run verify:openapi`：exit 0（`docs/openapi.json` 与 `packages/web-core/src/api/schema.d.ts` 无 diff）。
- `bun run ci`：exit 0（等效 CI 流程：`typecheck` + `lint` + `build:web` + `test` + `acceptance`）。7 个 acceptance 脚本全部 PASS，`allPassed=true`：inventory-concurrency（并发 100 仅 1 单成功）、cross-tenant-isolation（22/22 越权用例全部拒绝）、payment-callback（100 个并发/乱序/重复回调、坏签名与缺签名均拒绝）、ledger-property（120000 随机操作、0 违规）、refund-consistency（超时/部分/全额退款与库存回补一致）、config-behavior（佣金/退款策略/结算周期/优惠券开关）、closed-loop（两商户下单/支付/发货/收货/评价/退款/对账/结算/提现全链路 `allPassed=true`）。原始日志见 `ci-output.txt`。

## 复现与边界

- 复现前请按“执行步骤”重置 PGlite 并 seed；`dev` 只重放迁移不 seed。PGlite 单连接，`seed` 与 `dev` 不能同时占用同一数据目录。
- 浏览器可执行文件：脚本默认使用 `%LOCALAPPDATA%\ms-playwright\chromium-1208\chrome-win64\chrome.exe`，也可通过 `SMOKE_CHROMIUM_EXECUTABLE` 指定本机 Chromium/Chrome 路径。
- Vite dev 监听 `localhost`（IPv6 `::1`），API 在 `127.0.0.1:8010`；脚本中的页面地址使用 `http://localhost:8013/8012/8011`。
- `smoke.mjs` 每次运行使用随机后缀创建商户与消费者，但 banner/类目按 slug/title 幂等复用；需要干净数据时请重置 PGlite。
- 本证据聚焦 W5 新增/补齐页面的本地 smoke 与截图；W3 的 `e2e/blackbox.spec.ts` 保持不变，三端完整浏览器黑盒链路按计划留待 W6；`compose.yaml` 未新增商城静态站，商城仅通过本地 dev 8013 提供。
- 真 Postgres/RLS 相关验收仍由 `bun run ci` 中的 acceptance 脚本与 `packages/effect-ts` 测试覆盖，证据输出到 `docs/adr/evidence/phase1/`（非本目录）。
