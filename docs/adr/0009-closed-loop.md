# ADR-0009 完整闭环：消费者商城、售后申请、资金结算/提现与 PGlite 本地开发

- 日期：2026-12-24
- 状态：已接受（W4 交付记录 + W6 闭环集成验收；未推翻 ADR-0001–0008，对 ADR-0003 与 ADR-0006 作追加修订）

## 问题

在既有平台多商户商城（M1–M5：身份/租户/入驻、商品/SKU/库存、购物车/订单/支付/退款、对账/导出/outbox、配置化）之上，需要把「消费者商城 → 下单 → 支付 → 发货 → 收货/评价 → 售后 → 对账 → 结算 → 提现」跑成完整闭环，同时回答：

1. 消费者、类目、内容运营位、地址簿、收藏、评价、售后申请、结算单、提现这些新数据如何建模，哪些是全局表、哪些归属哪个租户？
2. 订单状态机增加 `shipped` 后，旧状态机、退款、验收脚本、前端展示如何兼容？
3. 已支付订单的退款申请与既有商户直退/超时退款如何并存，且不破坏账本守恒、库存与退款政策？
4. `merchant_receivable` 结转为 `merchant_balance`、提现打款到 `merchant_payout` 的过账模板、幂等与并发约束如何定义？已结算后退款如何记账？
5. 本地 `bun run dev` 不依赖 Docker/Postgres 时如何运行？PGlite 单连接与应用层租户过滤相对 ADR-0003（Postgres RLS）如何取舍？真 Postgres 路径是否保留？
6. 公开跨租户只读（首页/搜索/店铺/活动/评价）如何避免泄漏未审核商品、下架 SKU、停用商户与私有字段？

## 候选

- **数据建模**：A. 全部塞进现有表 + JSON 字段；B. 为每类业务对象新建明确列的表（全局内容表 + 租户业务表），沿用迁移/约束/RLS 守卫。→ 选 B。
- **售后**：A. 复用现有 `refunds` 并让消费者直接触发退款、改变订单状态；B. 新增独立 `refund_requests` 申请单（pending/approved/rejected），商户审核同意后才调用既有退款逻辑，订单状态仍由现有 `refund.requested/refund.settled` 事件推进；拒绝不改订单/账本/库存。→ 选 B。
- **结算/提现**：A. 结算单直接写余额字段；B. 结算单是状态实体（pending→confirmed），确认时才走复式账本过账；提现申请（requested→paid/rejected）审批同意时 mock 打款并过账。→ 选 B。
- **运行时**：A. 仅 Postgres（Docker）；B. 未设置 `DATABASE_URL` 或 `DB_DRIVER=pglite` 时使用内嵌 PGlite（持久化 dataDir，单连接，应用层 TenantId 过滤），设置 `DATABASE_URL` 时保持原 Postgres owner/app_user 双连接 + RLS；真 PG 测试保留作 RLS 证据。→ 选 B，并明确差异与风险。
- **公开读取**：A. 让匿名请求走普通租户连接靠 RLS；B. 独立 `PublicStorefrontService` 使用 owner/平台只读事务（`SET TRANSACTION READ ONLY`），仅显式 SELECT 公开列，绝不提供写端点；查询层过滤可见性。→ 选 B。

## 决定

### 1. 数据模型（迁移 `0003_closed_loop.ts`）

**全局表**（无 `tenant_id`，不加 RLS；加入 `test/schema-rls.test.ts` 守卫清单）：`categories`（两级类目树，`parent_id` 自引用，迁移写入默认根 `cat-general` 与默认二级类目 `cat-general-default`）、`banners`、`recommendation_slots` + `recommendation_items`、`activity_sections` + `activity_section_products`。

**租户表**（`tenant_id` + 索引 + `ENABLE/FORCE ROW LEVEL SECURITY` + `tenant_id_isolation` 策略，租户表总数 30→37）：`shop_profiles`（tenant_id PK）、`refund_requests`、`settlement_statements`、`withdrawals`（这三张归属商户租户）；`customer_addresses`、`customer_favorites`、`customer_reviews`（消费者数据存平台租户 `tenant_id='platform'`，`customer_reviews.merchant_tenant_id` 记录商品所属商户，`UNIQUE(tenant_id, order_item_id)`）。

**既有表变更**：
- `products.category_id`（回填默认二级类目；创建/更新必须传有效、启用、二级类目 `categoryId`；返回类目引用）。
- `shipments.carrier`、`shipments.tracking_no`，状态集合加入 `shipped`（`pending → shipped → delivered`）；商户发货写入承运商+运单号。
- `orders` 状态 CHECK 加入 `shipped`；新增收货地址快照列（`address_recipient/phone/province/city/district/detail`，映射为 `Order.shippingAddress`，旧购物车流程为 null）。
- `ledger_transactions.kind` 加入 `settlement`、`withdrawal`；`ledger_entries.account` 加入 `merchant_balance`、`merchant_payout`。非订单类账本交易 `order_id`/`payment_id` 写空字符串，对账查询只统计 `kind IN ('payment','refund')` 的订单交易与分录。
- 所有新表迁移可重放且幂等（`ON CONFLICT DO NOTHING`）；seed 幂等且不覆盖已修改配置。

### 2. 订单状态机

`created → pending_payment → paid → fulfilling → shipped → completed`，另有 `cancelled`（仅未支付：`created/pending_payment`）、`refunding`、`refunded`。
- `shipment.created`（outbox 消费，支付后自动发货单）：`paid → fulfilling`。
- 商户发货 `POST /merchant/orders/:id/deliver`（必填 `{carrier, trackingNo}` 非空）：`fulfilling → shipped`，记录事件 `shipment.shipped`、发货单 `status=shipped` + `carrier/trackingNo`。
- 消费者确认收货 `POST /storefront/orders/:tenantId/:orderId/confirm-receipt`：`shipped → completed`，事件 `shipment.delivered`，发货单 `delivered`；重复调用幂等返回当前状态，非 `shipped` 返回非法转移（422）。
- 消费者取消仅允许未支付订单；已支付订单只能走售后退款申请；商户旧取消接口保持仅未支付语义。
- 可退款状态扩展为 `paid / fulfilling / shipped / completed`；部分退款结算后按 `preRefundStatus` 恢复（含 `shipped`）。

### 3. 接口分组

- `storefront`（公开只读，无登录）：`/storefront/home`、`/storefront/categories`、`/storefront/products`（`category/q/sort=price_asc|price_desc|sales|newest/minPrice/maxPrice/page/pageSize`）、`/storefront/products/:id`、`/storefront/shops`、`/storefront/shops/:slug`、`/storefront/activities`、`/storefront/activities/:id`。
- `storefrontAuth`：`POST /storefront/auth/register`、`POST /storefront/auth/login`（邮箱+密码 mock IdP/Session，角色 `customer`，会话与 `/auth/me` 兼容）。
- `customer`（登录且仅 `customer`，仅可访问自己的数据）：地址簿 CRUD/设默认、收藏列表/添加/删除、跨商户购物车（按商户聚合、每商户有效 `coupon_rules` 与可用券试算）、结算拆单、订单列表/详情、支付与 mock 确认、取消未支付、确认收货、退款申请/记录、订单商品评价（1–5 星+文字，无图，每条 item 一次，仅 completed 订单）。
- 路径说明：`customer` 组挂在 `/storefront/*` 下（`/storefront/addresses*`、`/storefront/favorites*`、`/storefront/cart*`、`/storefront/checkout`、`/storefront/orders*` 含 `:tenantId/:orderId/pay`、`:paymentId/confirm`、`cancel`、`confirm-receipt`、`refund-requests`、`items/:itemId/review`、`/storefront/refund-requests`）；`storefrontAuth` 挂在 `/storefront/auth/register|login`；`merchantStorefront` 为 `/merchant/shop-profile` 与 `/merchant/refund-requests*`；`merchantFinance` 为 `/merchant/finance/*`；`platformContent` 为 `/platform/categories|banners|recommendation-slots|activity-sections*`；`platformFinance` 为 `/platform/finance/settlements*` 与 `/platform/finance/withdrawals*`。
- `merchantStorefront`：店铺资料 GET/PUT、退款申请列表/详情/同意/拒绝（`refund.decide`，商户客服 403）。
- `merchantFinance`：余额、结算单列表、提现列表、提现申请（`finance.manage`，商户客服只读/403）。
- `platformContent`：类目 CRUD、banner CRUD、推荐位/推荐商品管理、活动专区 CRUD（平台管理员可写，平台客服只读 403）。
- `platformFinance`：结算单列表/确认、提现列表/同意/拒绝（平台管理员可写，平台客服只读 403）。
- 既有组最小修改：`merchantCatalog` 新增 `PUT /merchant/products/:id`、创建商品要求 `categoryId`；`orders` 的 deliver 增加 payload；`platformMerchants` 商户列表返回 `shop` 资料（列表查询时回填/迁移创建 `shop_profiles`）。

### 4. 跨商户购物车与拆单 / 券

- 消费者购物车存平台租户（`carts.tenant_id='platform'`、`customer_id` 为平台 customer），`cart_items` 可包含多个商户的 SKU；加购/改量校验商品 `approved`、SKU `active`、商户 `active`、可售库存足够；按商户分组返回小计、店铺摘要、每个商户生效 `coupon_rules`（平台默认 ← 平台覆盖 ← 商户覆盖）与可用券试算。
- 结算 `POST /storefront/checkout` 接收 `{idempotencyKey, addressId, coupons:[{tenantId, code}]}`：按商户拆单（每个商户一笔订单，订单落该商户租户，`customer_id` 为平台消费者 id，地址快照写入订单）；每商户子单最多一张券，按该商户有效配置计算；每单派生幂等键 `${idempotencyKey}:${merchantId}`；重放同一幂等键返回同一批订单（跨商户查询幂等记录）；库存预占、订单创建、订单事件、审计在同一商户事务内完成；全部前置校验（地址归属、SKU 可售、库存充足、券有效）在创建任何订单之前完成。
- 每单一次 mock 支付：`POST /storefront/orders/:tenantId/:orderId/pay`（幂等键）→ 发起 mock 支付；`POST /storefront/orders/:tenantId/:orderId/payments/:paymentId/confirm` 复用既有回调处理/入账逻辑完成模拟收银台确认。
- 地址簿默认地址唯一（部分唯一索引 + 应用层互斥逻辑）；删除默认地址后提升最早剩余地址。
- 评价仅允许本人 `completed` 订单的商品项，每条 item 唯一；商品详情公开只展示脱敏作者名、星级、文字、时间，不泄漏 customerId/orderId/orderItemId。

### 5. 售后退款申请（独立于订单状态机）

- 表 `refund_requests`（商户租户）：`order_id/customer_id/amount_cents/reason/status(pending|approved|rejected)/decision_note/decided_by/decided_at_ms/refund_id/idempotency_key/created_at_ms/updated_at_ms`，`UNIQUE(tenant_id, idempotency_key)`。
- 消费者申请：仅本人已支付订单（`paid/fulfilling/shipped/completed`），金额为正整数且 `order.refunded_cents + pending 申请金额合计 + 本次金额 ≤ order.paid_cents`；`reason` 非空；幂等键重放返回同一申请（同单同额同因）否则冲突；写审计 + outbox `refund_request.created`；**不改变订单状态**。
- 商户审核：
  - 同意（`refund.decide`，仅商户管理员）：锁申请；若已 approved 幂等返回；若已 rejected 拒绝（422）。根据申请金额是否等于当前剩余可退金额决定 `reason` 为 `full` 或 `partial`，调用既有 `RefundService.requestRefund`（走现有退款政策、库存回补、账本冲回、渠道流水、支付/订单状态机、关联 `refunds` 行）。若政策禁止部分退款等，`RefundService` 返回 4xx 且申请保持 pending、账本/库存不变。成功后在同一商户事务内把申请置 `approved` 并写入 `refund_id`、`decided_by/at`、`decision_note`，写审计与 outbox `refund_request.approved`。
  - 拒绝：`note` 必填非空；pending→rejected；不改订单/账本/库存；写审计与 outbox `refund_request.rejected`；已 approved 不可拒绝（422）；重复拒绝幂等返回。
- 既有商户直退 `POST /merchant/orders/:id/refund`（全额/部分/超时）与超时退款保持不变；与申请单互不替代。

### 6. 资金闭环：结算单与提现

**账本账户与过账模板**（保持每笔交易借贷平衡，`sum(debit)=sum(credit)`）：

| 业务 | 借方（debit） | 贷方（credit） | ledger kind | 幂等键 |
|---|---|---|---|---|
| 支付 | `user_payment` | `platform_commission` + `merchant_receivable` | `payment` | `payment:<paymentId>` |
| 退款 | `platform_commission` + `merchant_receivable` | `refund` | `refund` | `refund:<refundId>` |
| 结算确认 | `merchant_receivable` | `merchant_balance` | `settlement` | `settlement:<statementId>` |
| 提现打款 | `merchant_balance` | `merchant_payout` | `withdrawal` | `withdrawal:<withdrawalId>` |

- **结算单生成**：对账 run 成功创建且 `status='matched'` 时，在同一商户事务内自动生成一张 `settlement_statements`（`pending`）。金额 = 当期未结转的 `merchant_receivable` 净额 = 账本 `merchant_receivable` 累计贷方减借方 − 该商户所有 `pending` 结算单金额；仅当金额 > 0 时生成（≤0 不建单，由后续期间对冲）。`UNIQUE(tenant_id, reconciliation_run_id)` 与 `UNIQUE(tenant_id, business_date)` 防止重跑重复；重跑已有 run 直接返回原 run，不重复建单。
- **结算确认**（运营端 `POST /platform/finance/settlements/:id/confirm`，`finance.manage`，仅平台管理员）：锁结算单；已 `confirmed` 幂等返回且不再记账；`pending → confirmed` 时过账借 `merchant_receivable`/贷 `merchant_balance`，记录 `ledger_transaction_id`、`confirmed_by/at`、审计、outbox `settlement.confirmed`。
- **提现申请**（商户端 `POST /merchant/finance/withdrawals`，`finance.manage`，仅商户管理员）：金额为正整数且 ≤ 可用余额；可用余额 = `merchant_balance`（贷方减借方）− 全部 `requested` 提现申请金额；通过锁定商户 `shop_profiles` 行串行化同租户并发申请，避免并发超提；幂等键 `UNIQUE(tenant_id, idempotency_key)`（同额重放返回原申请，异额冲突）；无手续费、无最低额；写审计 + outbox `withdrawal.requested`。
- **提现审批**（运营端 `POST /platform/finance/withdrawals/:id/approve|reject`，`finance.manage`）：同意时 `requested → paid`，mock 打款生成 `payoutRef = MOCK-PAYOUT-<id>`，过账借 `merchant_balance`/贷 `merchant_payout`，再校验 `merchant_balance ≥ 金额` 防负余额，记录 `ledger_transaction_id`、`decided_by/at`、审计、outbox `withdrawal.paid`；重复同意幂等返回不再记账。拒绝 `note` 必填，`requested → rejected`，不动账本，写审计 + outbox `withdrawal.rejected`；已支付不可拒绝（422）、已拒绝不可同意（422）。
- **可用余额口径**：余额接口返回 `receivableCents`（`merchant_receivable` 贷方减借方，可为负）、`balanceCents`（`merchant_balance` 贷方减借方）、`pendingSettlementCents`（pending 结算单合计）、`pendingWithdrawalCents`（requested 提现合计）、`availableCents = balanceCents - pendingWithdrawalCents`。
- **已结算后退款边界（明确口径）**：结算确认后发生退款时，退款仍按现有规则冲回 `merchant_receivable`（可为负，代表商户对平台欠款）；不自动从 `merchant_balance` 扣回、不自动冻结提现；后续期间结算单金额按「累计未结转应收 − pending 结算单」计算，负数期间不建单，未来销售应收先抵消负值；`merchant_balance`/提现仅在结算确认时增加，因此提现不可能超过已结算余额。此边界由单元/验收测试覆盖（结算后退款 → `receivableCents` 为负 → 后续结算抵消；历史 `settlement_statements` 不被修改）。
- **账本守恒不变量**：新增账户纳入 `balancesFromEntries` 与不变式检查：`user_payment + platform_commission + merchant_receivable + merchant_balance + merchant_payout + refund = 0`（带符号借贷），`merchant_balance/merchant_payout/platform_commission` 不出现借方余额（不得为正向净借方），`merchant_receivable` 允许负值；每笔交易 `sum(debit)=sum(credit)` 由数据库延迟约束触发器与账本服务双重保障，结算/提现交易同样受约束。

### 7. 公开只读通道与守卫

- `PublicStorefrontService`（`src/infra/storefrontRead.ts`）只依赖 `PlatformDb` 的只读事务（进入事务后先执行 `SET TRANSACTION READ ONLY`），仅执行显式 SELECT；不引用任何写仓储/写服务，避免写 SQL。
- 可见性过滤：商品必须 `approved`；SKU 必须 `active`；商户必须 `kind='merchant' AND status='active'`；类目必须 `active`；banner/活动需 `active` 且在 `[start_at_ms, end_at_ms)` 时间窗内（时间取 `Clock`）；店铺列表只列活跃商户；推荐位/专区商品按同一可见性过滤。
- 响应 Schema 只包含显式公开字段（商品公开字段/价格区间/可售量/店铺摘要/评分/公开评价脱敏作者名等），不包含审核备注、幂等键、联系方式、地址、租户状态等内部字段。
- 守卫测试：未审核/驳回商品、下架 SKU、停用商户、未启用类目、窗口外 banner/活动不可见；公开响应无私有字段；只读事务内写 SQL 会被数据库拒绝；公开服务不暴露写接口。

### 8. PGlite 本地开发模式与 ADR-0003 的关系

- 驱动选择：`DB_DRIVER=pglite` 或未设置 `DATABASE_URL`/为空 → PGlite；设置 `DATABASE_URL`（或 `DB_DRIVER=postgres`）→ 保持现有 Postgres owner（`DATABASE_URL`）与 app_user（`APP_DATABASE_URL`）双连接 + RLS（ADR-0003 继续有效）。`compose.yaml` 本轮不改。
- PGlite 模式：`@effect/sql-pglite` 单连接 + 持久化 `dataDir`（`PGLITE_DATA_DIR`，默认 `.data/pglite`，加入 `.gitignore`；启动客户端前自动创建缺失的父目录）；`bun run --cwd packages/effect-ts dev` 自动执行迁移 + 启动 API（含 outbox relay），`seed`/`migrate` 同样支持 PGlite（首次使用先 `seed` 一次，`dev` 不自动 seed）；`/health/ready` 做真实数据库探针；同一进程内迁移与服务共享同一个 PGlite 客户端实例；`Ctrl+C`/SIGTERM 优雅停机。迁移 0003 仍会执行 RLS DDL/GRANT（PGlite 以超级用户运行，策略不强制生效）。`POST /storefront/auth/register` 将消费者注册到平台租户（`tenant_id='platform'`），无需 `x-tenant` 头；旧 `/auth/register-customer` 行为不变。
- **差异与风险（对 ADR-0003 的追加修订）**：PGlite 单连接无 RLS 双角色隔离，租户隔离依赖应用层 `TenantTx.run(tenantId)` + 所有 SQL 显式 `tenant_id` 过滤 + 越权测试；PGlite 写事务串行（单连接），并发语义与真 PG 不同（并发验收/RLS 证据仍以真 Postgres 测试与验收脚本为准）。真 Postgres 路径（含 `test:pg` 与现有 Docker 验收）保留为 RLS 证据，不得因 PGlite 模式弱化 Postgres 的 RLS、角色或守卫测试。应用层新增测试需同时覆盖：租户 `tenant_id` 过滤、跨租户读写拒绝、公开只读可见性守卫。若最终仅以 PGlite 作为单一运行形态或性能/并发成为瓶颈，应重新评估（见 ADR-0003「何时换」）。

## 代价与风险

- 跨商户拆单在 PGlite/单连接下逐商户顺序提交，不是跨商户原子事务；已通过「创建前完成地址/SKU/库存/券全部校验」将中途失败概率降到最低，但创建阶段仍可能因并发抢库存失败而留下已创建商户订单（重放幂等键会返回已创建批次）；生产化应引入跨商户补偿或平台级事务编排。
- 旧验收脚本、demo、单测、W3 黑盒与前端展示需同步更新 `shipped` 状态、发货 payload 与商品 `categoryId`；前端页面完整改造留待 W5。
- 结算仅在对账 `matched` 时生成；异常日不生成结算单，需人工先处理异常并对账重跑（人工流程沿用既有 runbook）。
- `merchant_receivable` 允许为负用于吸收已结算后退款；平台需后续对账/催收流程处理长期负值。
- PGlite 为单连接，写入并发吞吐有限、无 RLS 双角色保障（见上）；仅用于本地开发/演示，不适用于生产。
- 公开只读通道使用 owner 只读事务跨租户读取，安全性依赖显式 SELECT 列白名单与可见性守卫测试；新增公开字段/查询必须同步更新守卫测试。
- 新全局内容表（类目/banner/推荐/活动）无租户隔离，仅平台运营可写；如未来需要商户自定义内容，应新建租户表或增加 tenant_id 列与 RLS。

## 何时重评

- 引入真实支付渠道/商户直收（Merchant MoR）时重评账本账户、结算/提现模板与对账口径（见 `docs/choices-for-owner.md`）。
- 流量/并发需要 PGlite 之外的数据库，或决定不再保留 Postgres 双路径时，重评 ADR-0003 与 PGlite 差异、恢复统一 RLS 双角色。
- 跨商户拆单需要原子性/补偿时，改用平台级事务编排或订单 saga。
- 公开只读流量增长时，为公开读引入独立只读副本/连接池与索引优化。
- 类目超过两级、内容需要租户定制、或需真实对象存储上传时，重评内容模型与存储边界。

## 验收与证据

- 单元/集成测试（PGlite + `@effect/vitest`）：`packages/effect-ts/test/storefrontRead.test.ts`（公开只读可见性/字段白名单/脱敏、消费者地址收藏评价）、`packages/effect-ts/test/closedLoopStorefront.test.ts`（购物车/拆单/幂等/支付/发货/收货/评价/售后退款申请/越权与 RBAC）、`packages/effect-ts/test/closedLoopFinance.test.ts`（对账结算单/确认过账/提现/已结算后退款边界/内容与店铺资料/RBAC/账本不变式）；既有 `catalog.test.ts`、`orders.test.ts`、`identity.test.ts`、`onboarding.test.ts`、`reconciliation.test.ts`、`migrations.*.test.ts`、`schema-rls.test.ts` 同步覆盖 `categoryId`、`shipped`、`FinanceService` 注入、迁移 0003 与 37 租户表/10 全局表守卫。
- 真 Postgres 验收（Docker + 真实 HTTP）：`scripts/acceptance/closed-loop.ts`（W4 闭环全流程）、既有 6 个验收脚本（已适配 `categoryId`、发货 `{carrier, trackingNo}` 与 `shipped`）；`bun run demo` 全链路通过。原始证据归档在 `docs/adr/evidence/phase1/`（`closed-loop.json`/`.txt`、`summary.json`/`summary.md`、`demo.txt` 等）。
- PGlite 本地开发冒烟（无 Docker/Postgres）：`seed` 两次幂等、`dev` 启动 `/health/ready`、公开只读/平台管理员/消费者注册登录/地址/购物车/订单 API、重启后数据持久化；原始输出与说明见 `docs/adr/evidence/closed-loop-backend/README.md` 及同目录 `pglite-*.txt`。
- 门禁：`bun run ci`（typecheck + lint + build:web + test + acceptance）、`bun run verify:openapi`（`docs/openapi.json` 103 路径与 `packages/web-core/src/api/schema.d.ts` 无漂移）、`bun run demo`、PGlite 冒烟。
- **W6 闭环集成验收（2026-12-24 追加）**：`bun run e2e:blackbox` 三端真实浏览器黑盒（7 阶段 60 步、`retries: 0`）连续两次从空 `.data/pglite` 全绿；证据 `docs/adr/evidence/closed-loop/`（`summary.md`、`playwright-report.json`、`html-report/`、`screenshots/`、`export/`、`run*.log`、`run*-meta.json`、`state*.json`、`run-events.log`、`dev-stack.log`、`dev-stack.txt`）；门禁原始输出 `verify-openapi.txt`、`ci-output.txt`，退出码见 `gate-exit.txt`。旧 W3 用例 `e2e/blackbox.spec.ts` 已退役，覆盖并入 W6 各阶段；`docs/adr/evidence/blackbox/` 仅作 W3 历史证据保留。

## W6 完整闭环集成验收（2026-12-24 追加）

### 1. `bun run dev` 本地 PGlite 单命令栈

- 实现：`scripts/dev.ts` 从空数据目录一条命令拉起完整本地栈——预检 8010（`PORT` 可覆盖）/8011/8012/8013 端口占用 → 独立子进程运行 `packages/effect-ts/scripts/seed.ts`（迁移 + 幂等 seed）→ 启动 API（`packages/effect-ts/src/main.ts`，强制 `DB_DRIVER=pglite`、移除 `DATABASE_URL`/`APP_DATABASE_URL`、`HOST=127.0.0.1`、`PORT=8010`、`PGLITE_DATA_DIR` 默认 `<repo>/.data/pglite`）与三端 Vite（`VITE_API_PROXY_TARGET=http://127.0.0.1:8010`）→ 轮询 `/health/ready` 与三端首页 200 → 打印 URL 与演示账号横幅；`Ctrl+C`/SIGTERM 清理整个进程树（Windows `taskkill /pid <pid> /T /F`）；端口占用/子进程提前退出/seed 失败/就绪超时均明确报错并退出 1。`scripts/dev-reset.ts`（`bun run dev:reset`）删除 `.data/pglite`（或 `PGLITE_DATA_DIR`）。
- 与 ADR-0003 的关系（沿用第 8 节结论，不改变）：PGlite 模式仍为单连接、无 RLS 双角色强制，租户隔离依赖应用层 `TenantTx` + 显式 `tenant_id` 过滤 + 越权测试；真 Postgres `app_user` + RLS 双连接路径与 `test:pg`/Docker 验收保留为 RLS 证据，不因本地栈而弱化。`compose.yaml` 本轮未修改、未验证（部署时再走）。

### 2. 三端真实浏览器黑盒（`bun run e2e:blackbox`）

- `scripts/e2e-run.ts`：清理证据生成物 → 删除 `.data/pglite`（`E2E_REUSE_STACK=1` 时跳过）→ 启动 `scripts/dev.ts` → 等就绪 → `playwright test -c playwright.config.ts` → tee 到 `run.log` → 写 `run-meta.json` → 清理 dev 进程树 → 返回 Playwright 退出码。`playwright.config.ts`：`testDir ./e2e`、workers 1、`fullyParallel: false`、`retries: 0`、`forbidOnly: true`、超时 900s、list + JSON + HTML 报告、`E2E_CHROMIUM_EXECUTABLE` 仅在其存在时作为 `launchOptions.executablePath`。
- 用例：`e2e/closed-loop.spec.ts` 单条顺序用例，7 个阶段 `e2e/phases/01-onboarding.ts` … `07-wrapup.ts`，共 60 步；每步同时断言 UI 与后端状态（API/数据库结果一致）。测试 URL 默认 operator `http://localhost:8011`、tenant `http://localhost:8012`、storefront `http://localhost:8013`、API `http://127.0.0.1:8010`，可用 `E2E_*_URL` 覆盖。
- 结果：连续两次从空 `.data/pglite` 运行均退出码 0，Playwright `expected=1, unexpected=0, skipped=0, flaky=0`，60 步通过；Run 1 `durationMs=63505`（用例 56.6s），Run 2 `durationMs=76830`（报告总耗时 67.4s、用例 66.3s）。最终证据来自 Run 2（suffix `my1ppmte91v`），`state-1.json`/`state-2.json` 保留两次运行 ID。
- W3 旧用例 `e2e/blackbox.spec.ts` 已退役，其覆盖（登录封面 SVG `<text>` 数为 0、入驻申请/审核、仓库/商品/SKU/送审/审核、mock 支付、发货、退款、对账、导出）并入上述阶段并扩展到三端真实浏览器与消费者商城全链路；`docs/adr/evidence/blackbox/` 仅作 W3 历史存档。

### 3. 最终 Run 2 验证数字（`state-2.json` / `export/`）

- 商户与内容：商户 A `E2E 星河优选 my1ppmte91v`（slug `e2e-shop-a-my1ppmte91v`，tenant `533ef2f9-8986-4301-81d2-e1ab4f5ab2c8`，仓库 `WH-A-MY1PPMTE91V`，店铺名 `星河优选旗舰店`、公告 `满 99 包邮，7 天无理由退换。`）；商户 B `E2E 山野风物 my1ppmte91v`（slug `e2e-shop-b-my1ppmte91v`，tenant `d3e4a4b9-daff-414f-8533-f3ac90fc6945`，仓库 `WH-B-MY1PPMTE91V`）；新建两级类目 `e2e-picks-my1ppmte91v` / `e2e-fragrance-my1ppmte91v` 且 seed 默认 `cat-general` / `cat-general-default` 保留；Banner、推荐位（3 商品 A1/A2/B1）、活动专区（标签 `限时活动`）生效；商品 A1 ¥199.00×20、A2 ¥59.00×30、B1 ¥69.00×40 + 13 个分页商品（该类目共 15 个，页大小 12 → 12 + 1）。
- 购物与拆单：购物车按 2 个商户分组，各选一张 WELCOME 券（小计 19900 + 6900 = 26800，各减 500，应付 25800：A 19400 / B 6400）；一次结算拆 2 单（幂等键），两单经模拟收银台支付 → `fulfilling`，5% 佣金 A 970 / B 320。
- 履约、评价、取消：商户 A 对 a1 发货（`顺丰速运` / `SFmy1ppmte91vA1`）→ `shipped`，消费者看到承运商/运单号并确认收货 → `completed`；5 星评价 `包装精致，香气干净，物流很快。`，商品详情平均 5.0、1 条评价、作者脱敏 `E***`（无邮箱/`userId`）；A2 未支付订单（小计 5900 − 500 = 应付 5400）取消 → `cancelled`，库存预占 1→0、可用 29→30。
- 售后退款申请：a1 部分申请 3000 分（`包装盒边角轻微磕碰，申请部分补偿。`）被商户 A 拒绝 → 订单仍 `completed`、`refundedCents=0`、无退款行、账本不变（A 1 笔 / 3 条）、A1 库存不变（19/19）；b1 全额申请 6400 分（`不想要了，申请全额退款。`）经商户 B 同意 → 订单 `refunded`、退款 `succeeded`（6400、`reason=full`）、申请 approved + `refundId`、支付 `refunded`，退款交易 借 `platform_commission` 320 + `merchant_receivable` 6080 / 贷 `refund` 6400（平衡），B 应收净 0，B1 库存 39→40。
- 对账：业务日 `2026-12-24`，商户 A `matched`（`channelNetCents = ledgerNetCents = ordersNetCents = 19400`，异常 0），商户 B `matched`（三净额 0，异常 0），异常队列空。
- 结算：仅商户 A 自动生成 pending 结算单 18430（19400 − 970 佣金；B 净额 0 不建单，符合设计）；运营端 UI 确认 → `confirmed`，账本 借 `merchant_receivable` 18430 / 贷 `merchant_balance` 18430；余额 API `balanceCents=18430, receivableCents=0, pendingSettlementCents=0, availableCents=18430`。
- 提现：商户 A 经 UI 申请 10000 + 5000（待处理 15000、可用 3430）；运营端同意 10000 → `paid`、`payoutRef=MOCK-PAYOUT-9e05b0a8-a226-4b4e-8893-cb3d1b1f87d4`，账本 借 `merchant_balance` 10000 / 贷 `merchant_payout` 10000，余额 `balanceCents=8430, pendingWithdrawalCents=5000, availableCents=3430`；拒绝 5000（填原因）→ `rejected`，余额不变（8430 / 0 / 8430），账本不新增（仍 3 笔 / 7 条）。商户 B 余额全 0。
- 导出与账本：运营端 UI 下载商户 A 导出包（`export/export-533ef2f9-8986-4301-81d2-e1ab4f5ab2c8.json`）：2 笔订单（a1 `completed` + 未支付 `cancelled`）、3 笔账本交易 / 7 条分录、每笔交易借贷平衡；带符号账户合计 `user_payment +19400`、`platform_commission −970`、`merchant_receivable 0`、`merchant_balance −8430`、`merchant_payout −10000`、`refund 0`，总和 0。
- 权限与隔离：消费者令牌 `GET /merchant/products` 200（平台租户目录，不含商户 B 商品），覆盖 `x-tenant` 到商户租户 403，`/merchant/finance/balance`、`/merchant/orders`、`/platform/tenants`、结算确认均 403；商户 A 读商户 B 商品/订单 404、`/platform/tenants` 403；平台客服只读 `/platform/finance/settlements` 200，提现同意/创建类目 403；全新浏览器上下文商城登录后打开商户端 `/products` 或运营端 `/onboarding` 重定向 `/login`（`screenshots/permission-redirect.png`）；商户 A 列表 15 商品 / 2 订单，跨租户读取被拒。

### 4. 与 W4 决定的对照

- `shipped` 状态机端到端验证：`fulfilling → shipped → completed`（含承运商/运单号、消费者确认收货、评价、未支付取消回补库存）。
- 账本新增账户与模板验证：`merchant_balance`/`merchant_payout` 与 `settlement`/`withdrawal` 交易过账平衡，结算/提现/退款/支付合计为 0；结算单仅 `matched` 生成、`≤0` 不建单、确认幂等语义由单测/验收与本次 UI 流程共同覆盖。
- 已结算后退款边界不变（W4 第 6 节）：本次新开空库在结算确认前完成全额退款，未在 W6 真实浏览器流程中重演「结算后退款」场景；该边界仍由单元/验收测试覆盖（`closedLoopFinance.test.ts`、`scripts/acceptance/closed-loop.ts`），口径不改。

### 5. 证据与门禁

- 入口：`docs/adr/evidence/closed-loop/summary.md`、`README.md`、`playwright-report.json`、`html-report/`、`screenshots/`（56 张编号截图 + `permission-redirect.png`）、`export/`、`run.log` / `run-1.log` / `run-2.log`、`run-1-meta.json` / `run-2-meta.json` / `run-meta.json`、`state.json` / `state-1.json` / `state-2.json`、`run-events.log`、`dev-stack.log`、`dev-stack.txt`。
- 门禁：`bun run verify:openapi`（`docs/openapi.json` 103 路径、`schema.d.ts` 生成）与 `bun run ci`（typecheck + lint + build:web + test + acceptance）原始输出为 `verify-openapi.txt`、`ci-output.txt`；`gate-exit.txt` 记录 `verify:openapi exit=0`、`ci exit=0`（acceptance 7 个脚本全部 PASS，`allPassed=true`）。

### 6. 遗留风险与重评触发

- PGlite 单连接栈仅用于本地开发/演示，不适用于生产；`compose.yaml`/K8s/云部署本轮未修改、未验证（部署时再走并重评）。
- 真实支付渠道/MoR/产品规则（手续费、最低提现、负应收追偿、售后仲裁、评价图片、类目层级、内容个性化等）仍待 owner 决定（`docs/choices-for-owner.md`）。
- W6 黑盒跑在 PGlite 上，未覆盖 Postgres RLS 双角色路径；RLS 证据仍由真 Postgres 测试与验收脚本提供。
- 单条顺序用例 60 步耗时约 1 分钟（加起栈/拆栈约 63–77s）；若拆分为多用例或并行，需重评状态隔离与端口策略。
- 浏览器版本漂移：`@playwright/test` 1.66.1 期望 `chromium-1260`，本机缓存为 `chromium-1208` 时需 `E2E_CHROMIUM_EXECUTABLE` 或 `bunx playwright install chromium`；CI/新环境应固定安装匹配版本。
