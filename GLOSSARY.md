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
`created → pending_payment → paid → fulfilling → completed / cancelled / refunding / refunded`。

**Payment（支付）**:
针对订单的一次收款；经支付适配器与渠道交互，渠道结果只通过回调进入系统。

**Payment Callback（支付回调）**:
渠道的异步通知；重复、乱序、伪造签名都可能出现，必须幂等处理。

**Refund（退款）**:
全额、部分或超时触发的退款；必须同时调整库存、金额与账本。

**Ledger（账本）**:
复式记账；每笔交易 `sum(debit) = sum(credit)`；金额用整数最小货币单位。常见账户：用户支付、平台佣金、商户应收、退款。

**Outbox**:
与业务写同一事务提交的事件记录，再由后台异步投递；保证至少一次投递。

**Reconciliation（对账）**:
日结时对比渠道流水、账本与订单；差异进入异常队列。

**Merchant of Record**:
法律上向消费者收款的一方：平台（平台收款再分账）或商户（商户直收）。差异见 `docs/choices-for-owner.md`。
