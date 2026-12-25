# 给 owner 的选择题（尚未决定的产品/偏好）

> 本文件只列尚未由 owner 决定的事项；本轮实现用**可配置占位**跑通，不替 owner 做最终选择。
> 每项后面写清：当前占位、需要 owner 决定什么、选完后要改哪里。

## 0. 本轮（W5 + W6 + W7）已结项、不再待决

- **前端与视觉**：W5 已交付消费者商城 `packages/web-storefront`（8013）并补齐商户端/运营端全部业务页面；视觉按「克制但完整」交付（统一登录封面/壳层/组件，三端页面有加载/空/错误状态、真实接通后端 API）；W6 已用三端真实浏览器闭环黑盒验收（7 阶段 60 步，连续两次从空数据全绿，证据 `docs/adr/evidence/closed-loop/`）。
- **本地运行**：`bun run dev` 一条命令从空数据起 PGlite 栈（seed + API 8010 + 三端 Vite 8011/8012/8013），`bun run dev:reset` 重置；无需 Docker/Postgres。`bun run e2e:blackbox` 自动重置 + 起栈 + 三端 Playwright + 拆栈。
- **W7 本地 Compose 部署**：`compose.yaml` 与 `deploy/Dockerfile.*` 已更新到 W4–W6 代码：5 个服务（`postgres` 8000 + `api` 8010 + `web-operator` 8011 + `web-tenant` 8012 + 新增 `web-storefront` 8013，均带健康检查、宿主端口仅绑 `127.0.0.1`），保留真实 Postgres 16.13 + `app_user`/RLS 双连接与容器入口 `migrate → seed → main`；新增 `bun run deploy:local` / `bun run deploy:local:stop`（构建/启动/轮询就绪/打印横幅；停止不带 `-v`、保留卷 `fox-mall_foxmall_pgdata`），支持 `FOX_COMPOSE_PROJECT` 与 `FOX_*_PORT` 覆盖。已在隔离空卷项目 `fox-mall-deploytest` 与默认卷 `fox-mall_foxmall_pgdata` 上验证，证据 `docs/adr/evidence/deploy-local/`。`bun run dev`（PGlite + Vite）与 `bun run e2e:blackbox` 不变；两栈共用 8010–8013 端口，不可同时运行。
- **W4 闭环占位**：店铺资料、类目、内容运营位、跨商户购物车/拆单/券、模拟收银台、`shipped`/确认收货、评价、售后退款申请、对账、结算单确认、提现 mock 打款/拒绝、导出、RBAC 均已在三端 UI + API 上验证通过（数字见 `docs/adr/evidence/closed-loop/summary.md`）。
- **仍待 owner 决定**：真实支付渠道（第 2 节）、云/K8s/域名 TLS/生产 Postgres/对象存储部署（第 4 节；本地 Compose 已更新验证，但仍无云/K8s 清单与生产部署形态）、商户 MoR（第 5 节）、以及产品规则类（手续费、最低提现、负应收追偿、售后仲裁/退货物流、评价图片、类目层级、内容个性化/素材上传，见第 3、6 节）。

## 1. 是否做前端与视觉设计

- 现状（owner 2026-12-24 指定）：本轮做两个可运行前端（`packages/web-tenant` 商户端、`packages/web-operator` 运营端）+ 最小业务页（登录/入驻申请、商品与库存、订单与发货/退款、入驻审核、商户与配置、商品审核、对账与导出），不做大量视觉设计投入；保留原登录封面（左封面右 584px 表单）。
- 已交付（W3/W5）：两个前端共用 `packages/web-core`（由 `docs/openapi.json` 生成的类型化客户端、会话封装、登录封面、基础组件与壳层）；页面只覆盖最小业务闭环。
- W4 追加：后端已补齐消费者商城 API（公开只读、注册/登录、地址簿/收藏/评价、购物车/拆单/支付/收货、售后退款申请）、商户店铺/内容与资金接口、平台内容与结算/提现接口；消费者端前端页面已在 W5 交付。
- W5 已交付：消费者商城 `packages/web-storefront`（8013）与商户端（退款审核、资金、店铺资料、商品类目/编辑）、运营端（类目、内容运营位、结算、提现）页面；视觉「克制但完整」。
- W6 已验证：`bun run e2e:blackbox` 三端真实浏览器闭环（7 阶段 60 步）连续两次从空 `.data/pglite` 全绿；`bun run dev` 本地 PGlite 一键栈可用；本项本轮无待决。
- 若后续仍要扩展（如运营看板、消息通知、完整权限管理、视觉深化），可另立优先级；当前范围已闭环验收。

## 2. 支付渠道的最终商务选择

- 现状：只做支付适配器接口 + mock/沙箱实现；不接真实渠道。
- 待 owner 决定：微信支付 / 支付宝 / Stripe 等；商户进件模式；手续费承担方；结算币种与周期。
- 占位：`packages/effect-ts` 内 mock/sandbox 支付适配器，配置项 `PAYMENT_PROVIDER=mock`；真实渠道实现预留适配器接口（`PaymentGateway` / `MockPaymentChannel`，`src/application/orders.ts`）。
- 改哪里：新增 `PaymentGateway` 的渠道实现并在 `src/infra/appLayers.ts` 替换 `MockPaymentsLive`；回调仍走 `POST /payments/webhook` 与同一状态机，不改订单/账本状态机。

## 3. 佣金比例、结算周期、退款政策、优惠券规则

- 现状：全部配置化（DB 配置 + 管理 API），改配置不改代码；默认值只用于演示。
- 当前占位（`DEFAULT_CONFIG`，`src/domain/config.ts`）：
  - `commission_bps = 500`（5% 平台佣金；有效范围 0–10000，按 `floor(amount * bps / 10000)` 计）
  - `settlement_cycle = T+1`（可选 `T+0` / `T+1` / `weekly`；仅影响对账结算预览日期）
  - `refund_policy = { allowPartialRefund: true, restockOnFullRefund: true, restockOnPartialRefund: false, fulfillmentTimeoutSeconds: 86400, paymentTimeoutSeconds: 1800 }`
  - `coupon_rules = { enabled: true, coupons: [{ code: "WELCOME", minSubtotalCents: 5000, discountCents: 500, validUntilMs: <默认有效期末尾 2027-01-01> }] }`
- 配置层级：平台默认（`platform_settings`）+ 商户级覆盖（`tenant_settings`），有效值 = 默认 ← 平台覆盖 ← 商户覆盖；商户可读取本租户有效配置，平台管理员可读写默认值并可查看任意商户。
- API：`GET/PUT /platform/config`、`GET /platform/config?tenantId=`（平台）；`GET/PUT/DELETE /merchant/config`（商户管理员）。每次配置变更写审计。
- 待 owner 决定：各类目佣金、结算周期（T+0/T+1/周结…）、退款政策（全额/部分/超时/谁承担费用）、优惠券规则（叠加、门槛、有效期）。
- 改哪里：默认值改 `DEFAULT_CONFIG`，线上值通过配置 API / `seed` 写入；优惠券只支持单张规则匹配（`coupon_rules`），叠加/多张需扩展 `src/domain/orders.ts` 的折扣计算。

## 4. 部署目标

- 现状：只做本地部署；W7 已将 `compose.yaml` + `deploy/Dockerfile.api` / `deploy/Dockerfile.web` 更新到 W4–W6 代码并验证（真实 Postgres 16.13 + `app_user`/RLS 双连接、容器入口 `migrate → seed → main`、5 个服务含 `web-storefront` 8013；宿主端口 8000/8010/8011/8012/8013 均绑定 `127.0.0.1`；根命令 `bun run deploy:local` / `bun run deploy:local:stop`，证据 `docs/adr/evidence/deploy-local/`）；W6 的 `bun run dev` PGlite 单进程栈保留用于本地开发/黑盒；仍无 K8s/云/生产清单。
- 待 owner 决定：云 / 自建 / K8s；托管 Postgres 与对象存储；GitHub Actions 之外的发布方式；外网入口的 TLS/域名/反代与 CORS 策略；生产形态仍需独立设计（本地 compose 不能直接当生产用）。
- 占位：`.env.example` + `docs/runbook.md`；无 K8s/云清单。
- 改哪里：在 `compose.yaml` / `deploy/` 上新增云或 K8s 清单；应用只需 `DATABASE_URL`、`APP_DATABASE_URL` 与 `.env.example` 中其余变量。

## 5. 谁做 Merchant of Record（平台收钱再分账 vs 商户直收）

- 现状：Phase 1 仅按「平台收钱再分账」占位跑通（`MERCHANT_OF_RECORD=platform`）；账本账户：`user_payment` / `platform_commission` / `merchant_receivable` / `refund`；`MERCHANT_OF_RECORD=merchant` 目前会启动失败并给出明确提示（未实现，避免静默错账）。
- 待 owner 决定：选哪种模式；切换方式按配置 + 支付适配器，不改核心状态机。
- 若选商户直收（Merchant MoR），对当前实现的影响：
  - 支付适配器：每商户独立进件/凭证/回调路由（回调需按 channel + merchant 定位密钥），`PaymentGateway` 需增加商户级配置来源。
  - 账本：收款进入商户自有账户，平台只记佣金应收；需新增账户（如 `merchant_payment` / `platform_commission_receivable`）并改 `LedgerService.postPayment`/`refundReversal` 的过账模板。
  - 分账与结算：平台不再代收代付，结算预览与对账范围改为「单商户渠道流水 ↔ 商户账本 ↔ 订单净额」，平台只对佣金对账。
  - 订单：跨商户购物车需按商户拆单支付（当前单订单单支付）。
  - 合规/运营：拒付与收款合规责任转移到商户，平台端审核需增加商户支付资质（进件）字段。
  - 状态机（订单/支付/退款/outbox）不变，改动集中在渠道适配器、账本模板与对账口径。

| 维度 | 平台收钱再分账（Platform MoR） | 商户直收（Merchant MoR） |
|---|---|---|
| 收款主体 | 平台 | 各商户 |
| 渠道接入 | 平台统一接入一次 | 每商户独立进件、凭证与回调配置 |
| 分账 | 平台收款后按佣金把应收分给商户 | 渠道直付商户，平台另收佣金 |
| 退款 | 平台发起，资金从平台退给消费者 | 商户发起；平台只处理佣金退回 |
| 对账 | 一条渠道流水 ↔ 平台账本 ↔ 订单 | 各商户独立流水 ↔ 商户账本；平台只对佣金 |
| 结算 | 平台按结算周期与商户结算 | 渠道结算给商户，平台另行结算佣金 |
| 拒付/纠纷 | 平台承担 | 商户承担 |
| 资金合规 | 平台承担收款/二清等合规责任 | 商户承担收款合规 |
| 账本主账户 | 用户支付 / 平台佣金 / 商户应收 / 退款 | 商户收款 / 平台佣金应收 / 退款 |
| 跨商户订单 | 单次支付由平台统一收款后分账 | 需按商户拆单支付 |
| 实施复杂度 | 高（分账、结算、余额、提现） | 中（商户进件与凭证管理） |

## 6. W4 已落地占位（闭环后端，供 owner 后续细化）

以下为 W4 为跑通完整闭环采用的占位口径（详见 `docs/adr/0009-closed-loop.md`），不是最终产品决定：

- **结算/提现**：对账 `matched` 自动生成 pending 结算单（金额 = `merchant_receivable` 净额 − pending 结算单合计，≤0 不建单）；平台确认时过账 `merchant_receivable → merchant_balance`；提现申请以 `merchant_balance − pending 提现` 为可用余额，平台同意时 mock 打款（`MOCK-PAYOUT-<id>`）并过账 `merchant_balance → merchant_payout`；无手续费、无最低额、无打款渠道。
- **已结算后退款**：只冲回 `merchant_receivable`（可为负），不自动从 `merchant_balance` 扣回、不冻结提现；负值由未来销售应收在后续结算抵消。若 owner 希望自动扣余额/冻结或追偿，需改结算与提现口径。
- **售后退款申请**：独立 `refund_requests`，商户同意才调用既有退款政策；每单每商户一张券；默认无图片评价、无退货物流、无仲裁流程。
- **类目/内容**：两级全局类目；banner/推荐位/活动专区为全局运营内容（无商户自定义）；静态字段无对象存储上传。
- **PGlite 本地开发**：单连接、应用层租户过滤，仅本地开发/演示；W6 已提供 `bun run dev` 一键本地栈与 `bun run e2e:blackbox` 三端闭环黑盒（跑在 PGlite 上）；生产/并发/RLS 证据以 Postgres RLS 路径为准。
- 状态：以上 W4 占位已由 W5 页面 + W6 三端真实浏览器闭环验证（见 `docs/adr/evidence/closed-loop/summary.md`），但仍是占位口径而非最终产品决定。
- 待 owner 决定：真实打款/提现审核风控、结算手续费/最低提现金额、负应收追偿、售后仲裁/退货物流、评价图片与审核、类目层级扩展、内容个性化与素材上传。改哪里：`packages/effect-ts/src/domain/finance.ts`、`domain/ledger.ts`、`infra/finance.ts`、`infra/storefront*.ts` 与相关验收/文档。

## 7. 本轮（商家端 18 页，ADR-0010）已交付范围与仍待决定占位

- **已交付不再待决**：18 页范围、路由/菜单分组（6 组）、5 角色 RBAC 与后端二次校验、3 个新服务（37 + 20 + 4 端点）、迁移 `0004_merchant_ui`、演示租户「中山火炬母婴生活馆」（`tenant-demo-zhongshan`）与 6 个演示账号、CSV 导出/商品导入、打印 `window.print()`、C 端优惠券/秒杀/满减/拼团展示与算价、`merchant-ui` 验收与 `e2e/merchant-ui.spec.ts`、`FOX_*_PORT` 端口覆盖。详见 `docs/adr/0010-merchant-ui.md`；通过状态由全量门禁验证。
- **手机预览二维码**：当前占位（点击提示 toast，不生成真实二维码；本轮不做手机端）。需 owner 决定是否做 H5/移动端与二维码落地。选后改哪里：`packages/web-tenant/src/pages/shop-profile.tsx` 的预览区块 + 如需真实落地链接另加公开路由。
- **演示 CRM 客户身份**：当前演示客户（`demo-customer-*`）只写 `users` 作为展示/统计记录，无 `mock_idp_identities` 登录身份；需登录的 C 端流程请用 `test customer`（`13800000000`）或新注册客户。需 owner 决定演示客户是否应可登录。选后改哪里：`packages/effect-ts/scripts/seedMerchantDemo.ts` 增补身份记录。
- **商品 CSV 导入**：当前生成草稿商品 + 单一 SKU（不上架、不多规格）。需 owner 决定是否支持直接上架/多规格/更新已有商品。选后改哪里：`packages/effect-ts/src/infra/merchantOpsCore.ts` 的 `importProducts` 与商品页导入入口。
- **CSV 导出占位列**：部分导出列无真实来源时写占位 `—`（售后原因/联系人/合同号/查看/开票等），`finance` 导出在无真实行时可为仅表头。需 owner 决定哪些列必须补真实数据与对账口径。选后改哪里：`merchantOpsCore.ts` 各 `kind === ...` 导出分支（`exportCsv`）。
- **满减满赠**：活动模板沿用原型名「满减满赠」，当前仅实现多档阶梯满减算价（`fullreduce` + `tiers`），无独立赠品记录实体、不扣赠品库存。需 owner 决定是否补真正满赠（赠品选择/库存/账单）。选后改哪里：`domain/merchantUi.ts` 的 `CampaignRule`、`infra/storefrontOrders.ts` 算价、订单/库存服务。
- **电子签**：当前为状态机假签（部门会签 → 财务审金额 → 老板终审 → 电子签归档，额度 300 总额/已用 114 真实落库；不接第三方服务商，对方同意/拒签由动作模拟）。需 owner 决定服务商与计费口径。选后改哪里：`infra/merchantOpsBiz.ts` 的 `contractAction` 增加签署适配器/回调。
- **协同沟通与通知**：当前会话/消息与通知开关租户内落库，不接 WebSocket/推送/短信，顶栏铃铛仅为 `/chat` 入口；资料完整度提醒、CRM 发券为记录动作。需 owner 决定是否接真实推送/短信/IM。选后改哪里：`infra/merchantOpsCore.ts`（chat/offline/remind）、`infra/merchantOpsBiz.ts`（sendMemberCoupon）与新增渠道适配器。
- **原型硬编码统计**：原型 KPI/分布/GMV 等固定字面值（如好评率 96%、评价分布、活动 GMV、售后看板数字）以 `merchant_kpi_cards`/`merchant_distribution_stats` 等 seed 值展示，不全部由实时库重算。需 owner 决定哪些改为实时聚合或保留展示口径。选后改哪里：`seedMerchantDemo.ts` 与 `merchantOpsCore.ts`/`merchantOpsBiz.ts` 对应聚合查询。
- **子账号密码与角色**：当前 5 个固定角色（`merchant_admin`/`merchant_order`/`merchant_goods`/`merchant_support`/`merchant_finance`），新建/重置子账号临时密码固定 `Abcd1234`，无自助改密/密码强度/更细角色；主管理员不可停用/重置（422 `primary_admin_immutable`）。需 owner 决定密码策略、是否自助改密与扩展角色/权限点授权粒度。选后改哪里：`infra/merchantOpsCore.ts`（子账号）、`packages/web-tenant/src/lib/merchant-nav.ts` 与后端 `authorize`。
- **打印与导出文件**：当前打印调用浏览器 `window.print()`，导出/导入经浏览器下载 UTF-8 BOM CSV（内容 JSON 包装 `{kind,filename,content}`），无服务端 PDF/异步导出任务。若需正式单据 PDF/批量大文件导出需 owner 决定。选后改哪里：`packages/web-tenant/src/lib/download.ts` 与 `merchantOpsCore.ts` 的 `exportCsv`/`importProducts`。
- **离线补录设备**：当前设备状态与补录规则为 seed 数据，补录流程为人工新建 → 提交复核 → 通过/驳回，未接真实打卡机/扫码枪/PLC。需 owner 决定是否接设备/同步。选后改哪里：`merchant_offline_devices` 相关展示与 `merchantOpsCore.ts` 的 offline 分支 + 新适配器。

- 状态：以上均为本轮为跑通 18 页与真实 API 的占位/口径，不是最终产品决定；改哪里与重评触发另见 `docs/adr/0010-merchant-ui.md`「取舍与已知限制 / 何时重评」。
