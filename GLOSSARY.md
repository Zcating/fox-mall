# fox-mall 术语表

**Tenant（租户）**:
平台上独立经营的一个商户；数据、配置、权限都按租户隔离。
_Avoid_: 店铺（口语可用）、商家账号（账号 ≠ 租户）

**Platform / Super-tenant（平台方）**:
经营整个市场的运营方；可跨租户管理，但每次越租户访问都要显式授权并留痕。

**Operator（平台运营）**:
平台方的工作人员，使用运营端；负责商户入驻审核、费率配置、全局商品审核与对账。
_Avoid_: 管理员（有歧义）

**Merchant Admin（商户管理员）**:
单个租户内的管理员，只能读写本租户数据。
_Avoid_: 店主、selller admin

**Support（客服）**:
受限角色，只能在授权范围内查看/处理订单问题。

**SKU**:
可售的最小单元（同一商品的不同规格）；带价格与库存。

**Warehouse（仓库）**:
库存归属的物理或逻辑地点；一个 SKU 可以有多个仓库的库存。

**Inventory Reservation（库存预占）**:
下单到支付期间对库存的临时占用；释放与扣减只能由显式事件触发。

**Order（订单）**:
消费者的一次购买承诺；状态只由显式事件推进：
`created → pending_payment → paid → fulfilling → shipped → completed / cancelled / refunding / refunded`。
`shipped` 由商户发货（承运商 + 运单号）进入，`completed` 由消费者确认收货进入；`cancelled` 仅允许未支付订单。

**Storefront（消费者商城）**:
面向消费者的公开只读浏览（首页/类目/搜索/店铺/活动/评价）与登录后的购物车、跨商户拆单结算、支付确认、收货、评价、售后申请；公开读取使用只读事务与显式字段白名单。

**Shop Profile（店铺资料）**:
商户租户的公开店铺信息（名称、简介、Logo 等）；随商户入驻审核通过创建，公开只读接口仅暴露公开字段。

**Category（类目）**:
全局两级类目树（`categories`，根类目 + 二级类目）；商品必须归属一个启用的二级类目，迁移提供默认根 `cat-general` 与默认二级类目 `cat-general-default`。

**Cart（购物车）**:
消费者跨商户加购的持久化购物车（存平台租户 `tenant_id='platform'`）；结算 `checkout` 时按商户拆单，每商户一笔订单。

**Coupon Rules（优惠券规则）**:
有效配置 `coupon_rules` 中定义的可选券（门槛/面额/有效期）；结算时每个商户子单最多使用一张该商户有效规则内的券。

**Refund Request（售后/退款申请）**:
消费者针对已支付订单发起的独立申请（`pending/approved/rejected`），不直接改变订单或账本；商户审核同意后才调用既有退款服务，拒绝需填写原因且不动账本/库存。与既有商户直退（`Refunds`）并存。

**Review（订单评价）**:
消费者对本人 `completed` 订单商品项的 1–5 星 + 文字评价，每条订单项一次；公开只展示脱敏作者名、星级、文字与时间。

**Settlement Statement（结算单）**:
对账 `matched` 时按商户生成的待结算记录（`pending → confirmed`）；确认时过账 借 `merchant_receivable` / 贷 `merchant_balance`，幂等键 `settlement:<statementId>`。金额口径为 `merchant_receivable` 账本净额 − pending 结算单合计，≤0 不建单。

**Withdrawal（提现）**:
商户从可用余额发起的提现申请（`requested → paid / rejected`）；可用余额 = `merchant_balance` − pending 提现合计。平台同意时 mock 打款（`MOCK-PAYOUT-<id>`）并过账 借 `merchant_balance` / 贷 `merchant_payout`；拒绝需原因且不动账本。

**PGlite 本地开发模式**:
`DB_DRIVER=pglite` 或未配置 `DATABASE_URL` 时使用进程内 PGlite（持久化 `.data/pglite`、单连接、应用层 `TenantId` 过滤），用于无需 Docker/Postgres 的本地运行与演示；配置 `DATABASE_URL` 时仍走 Postgres `app_user` + RLS，见 ADR-0009 对 ADR-0003 的追加修订。

**Payment（支付）**:
针对订单的一次收款；经支付适配器与渠道交互，渠道结果只通过回调进入系统。

**Payment Callback（支付回调）**:
渠道的异步通知；重复、乱序、伪造签名都可能出现，必须幂等处理。

**Refund（退款）**:
全额、部分或超时触发的退款；必须同时调整库存、金额与账本。

**Ledger（账本）**:
复式记账；每笔交易 `sum(debit) = sum(credit)`；金额用整数最小货币单位。常见账户：用户支付、平台佣金、商户应收、退款、商户余额、商户打款；交易种类：`payment`、`refund`、`settlement`、`withdrawal`。

**Outbox**:
与业务写同一事务提交的事件记录，再由后台异步投递；保证至少一次投递。

**Reconciliation（对账）**:
日结时对比渠道流水、账本与订单；差异进入异常队列。

**Merchant of Record**:
法律上向消费者收款的一方：平台（平台收款再分账）或商户（商户直收）。差异见 `docs/choices-for-owner.md`。

**RLS（Row-Level Security，行级安全）**:
Postgres 行级策略；Phase 1 对全部租户表启用 `ENABLE` + `FORCE ROW LEVEL SECURITY`，应用角色通过事务内 `set_config('app.tenant_id', ..., true)` 声明当前租户。

**Schema / 迁移（Migration）**:
`packages/effect-ts/migrations/<id>_<name>.ts` 中的 DDL 步骤，启动或 `migrate` 时按 id 重放，已应用则跳过。

**Effective Config（有效配置）**:
平台默认 ← 平台覆盖 ← 商户覆盖合并后的配置；键包括 `commission_bps`、`settlement_cycle`、`refund_policy`、`coupon_rules`。

**Settlement Preview（结算预览）**:
按结算周期从对账区间账本汇总推导出的应结金额与日期，不产生资金移动。

**Reconciliation Exception（对账异常）**:
日终对账中渠道净额、账本净额、订单净额不一致（或缺单/多单）时进入异常队列的记录，等待人工核对。

**Dead Letter（死信）**:
outbox 事件在最大尝试次数后仍投递失败的状态；平台管理员可 redrive 重放。

**Readiness（就绪探针）**:
`GET /health/ready` 检查数据库连通与迁移状态；未就绪返回 503。`GET /health/live` 仅检查进程存活。

**Idempotency Key（幂等键）**:
客户端或事件携带的唯一键；写入以唯一约束/查重保证重复请求返回一致结果，冲突时明确报错（如 `IdempotencyConflictError`）。

