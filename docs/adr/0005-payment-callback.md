# ADR-0005 支付回调：幂等键 + outbox + 状态机

- 日期：2026-12-24
- 状态：实验通过，推荐进入 Phase 1 支付/订单纵向切片
- 范围：E4 支付回调实验（`experiments/e4-payment-callback`）；不决定支付渠道、佣金比例、退款政策或 Merchant of Record（仍见 `docs/choices-for-owner.md`）
- 版本：`effect@4.2.2`、`@effect/sql-pglite@4.2.2`、`@electric-sql/pglite@0.6.4`、`@effect/vitest@4.2.2`、`vitest@5.1.2`、`typescript@7.1.2`、`@types/node@26.6.12`（2026-12-24 用 `bun pm view` 复核并精确 pin）

## 问题

支付渠道的异步回调会重复、乱序、迟到，甚至被伪造篡改。系统必须在这些情况下保证：

1. 同一回调（同一 `event_id` 与 `idempotency_key`）无论重放多少次，只产生一次记账与一次发货；
2. 乱序或迟到事件不能让支付/订单状态非法回退，且在所有必要事件到齐后收敛到正确终态；
3. 坏签名回调被拒绝，不产生任何状态、账务、outbox 或发货副作用；
4. 下游发货服务长时间不可用（例如 30 分钟）时，事件不丢、至少一次重试，恢复后副作用仍不重复；
5. 业务时间来自 `Clock`，测试可用 `TestClock` 确定性推进，不依赖真实等待。

同时要确定：回调处理应直接同步完成所有副作用，还是引入幂等收件箱、事务 outbox 与显式状态机；以及持久化与服务如何分层，便于 Phase 1 替换为 PostgreSQL 与真实渠道适配器。

## 候选

1. **直接处理：无幂等、无 outbox、无状态机缓冲**
   回调里直接改支付/订单状态、写账、调用发货。实现最小，但重复回调会重复记账/发货；乱序或旧事件会覆盖新状态；下游故障只能依赖渠道重试，回调失败时本地事务与外部调用无法原子提交。否决。

2. **仅幂等键去重 + 同步副作用（无 outbox）**
   收件箱唯一键挡住重复，但发货仍在回调事务内同步调用：下游挂起时回调失败或回滚，渠道重试压力大，且没有可控的退避/恢复轨迹；乱序仍缺少缓冲与收敛规则。部分解决重复，未解决可用性与乱序。否决。

3. **幂等键 + 事务 outbox + 线性状态机（选定并实测）**
   - 先 HMAC-SHA256 验签，失败直接返回 `InvalidSignature`，不触达数据库；
   - `payment_callbacks` 以 `event_id` 为主键、`idempotency_key` 唯一；重复 eventId 返回 `duplicate` 幂等成功，同 key 不同 eventId 返回 `IdempotencyConflict`；
   - 状态机：`initiated → created → paid → captured → refunded`；先到的后续事件以 `buffered` 落库，缺失事件到达后在同一个数据库事务内按阶段级联应用并写迁移轨迹；迟到旧阶段事件记为 `stale` 且不回退；
   - `captured` 迁移在同一事务内写 capture 账本交易（借 `user_payment`，贷 `merchant_receivable` 与 `platform_commission`，借贷平衡）和 `shipment.requested` outbox 事件；`refunded` 写平衡的冲正交易；
   - outbox relay 从 `Clock` 取当前时间，按退避（1/2/4/8/15 分钟，封顶 15 分钟）投递；发货服务按 `payment_id` 唯一约束幂等，ack 丢失重投也不会重复发货；
   - 仓储与服务均用 `Context.Service` + `Layer`：`PaymentRepository` / `LedgerRepository` / `OutboxRepository` 封装 SQL，`SignatureVerifier` / `PaymentService` / `ShipmentProvider` / `OutboxRelay` 封装业务。
   本实验用 PGlite 在进程内验证；生产持久化适配器换成 PostgreSQL，语义不变。

4. **外部消息队列 / CDC 事务消息**
   本地事务提交后通过 CDC（如 Debezium）或事务消息投递到 Kafka/RabbitMQ，可水平扩展消费与重试。语义与本方案相同（仍需幂等消费与事件排序），但引入额外基础设施与运维面，超出 Phase 0 本地 compose 范围；作为后续扩容路径保留。

5. **只靠渠道重试 + 状态覆盖写（last-write-wins）**
   后到旧事件会把终态改回旧状态，重复请求重复记账；无幂等键时无法识别重复。否决。

## 实测数据

- **日期与环境**：2026-12-24；Windows 11 家庭中文版 10.0.26300（64 位）；Intel i5-12400F（6 核 12 线程）；RAM 34,180,374,528 bytes（约 31.84 GiB）；Bun 1.4.5；Node v26.15.1（vitest 运行，Bun 内置 Node 兼容 v26.3.0）；Docker 29.1.2（本实验未使用容器）；Git 2.48.1。完整版本核对见 `docs/adr/evidence/e4-payment-callback/versions.txt`。
- **复现命令**（在 `experiments/e4-payment-callback` 下）：
  - `bun install`
  - `bun run typecheck`
  - `bun run test`
  - `bun run src/evidence.ts ../../docs/adr/evidence/e4-payment-callback/evidence.json`
- **测量方法**：`src/scenarios.ts` 的同一组场景函数同时被 vitest 测试与证据脚本调用；每个场景使用独立内存 PGlite layer、固定虚拟起始时间 `2026-12-24T00:00:00Z`（`1798070400000` ms）与 `TestClock`；金额为整数最小单位（订单 10000 分，佣金占位 500 bps = 500 分）；样本为 100 次并发重复回调、7 步乱序序列、6 次坏签名尝试、30 分钟故障窗口（6 个 tick）。所有数字来自当次运行，原始结构化结果见 `docs/adr/evidence/e4-payment-callback/evidence.json`，原始 stdout 摘要见 `evidence-run.txt`，测试原始输出见 `vitest-output.txt`，类型检查输出见 `typecheck-output.txt`。
- **重复回调（100 次并发）**：`Effect.all(..., { concurrency: 100 })` 重放同一 `captured` 回调 100 次 → 1 次 `accepted:applied`、99 次 `duplicate`；回调表 3 条（created/paid/captured），支付终态 `captured`；发货 1 条（`shp_pay_dup_100`）；账本交易 1 笔、分录 3 条、借方 10000 分 = 贷方 10000 分（平衡）；outbox 1 条且已投递（attempts=1）。迁移轨迹：`initiated->created(evt_dup_created)`、`created->paid(evt_dup_paid)`、`paid->captured(evt_dup_captured)`。
- **乱序回调**：按 `refunded → captured → 重复 captured → paid → created → 旧 paid（新 eventId）→ 重复 captured` 到达 → 前 4 步为 3 次 `buffered` + 1 次 `duplicate`，状态保持 `initiated`；`created` 到达后单次事务级联应用 4 个事件（`appliedEventIds` 依次为 created/paid/captured/refunded），终态 `refunded`；迁移轨迹 4 条：`initiated->created(evt_ooo_created)`、`created->paid(evt_ooo_paid)`、`paid->captured(evt_ooo_captured)`、`captured->refunded(evt_ooo_refunded)`；之后旧 paid 记 `stale_ignored`（状态仍 `refunded`），重复 captured 返回 `duplicate`；回调表 5 条（4 applied + 1 stale）；发货 1 条；账本 2 笔交易、6 条分录，借方 20000 分 = 贷方 20000 分（平衡）；outbox 1 条已投递。
- **坏签名**：5 次错误密钥签名 + 1 次篡改正文（保留原签名）共 6 次 → 拒绝 6 次，全部 `InvalidSignature`；支付状态前后均为 `initiated`，`updatedAt` 不变（`stateChanged=false`）；回调、迁移、账本交易、账本分录、outbox、发货的前后计数均为 0，增量全为 0。
- **provider 挂 30 分钟**：以 `TestClock.adjust` 依次推进 1、2、4、8、15 分钟（合计 30 分钟，1800000 ms），每次推进后 tick。第 1–5 次尝试（t+0、t+1、t+3、t+7、t+15 分钟）均 `ProviderUnavailable`；第 5 次后 outbox 仍 `pending`（attempts=5，`lastError=ProviderUnavailable`），发货 0；t+30 分钟（`1798072200000` ms）第 6 次尝试成功并标记 `delivered`（attempts=6），发货 1 条，账本交易仍 1 笔、借贷平衡，支付状态 `captured`；投递尝试记录共 6 条。随后对同一 outbox 事件再投递一次（模拟至少一次重投）→ `deduped: true`，发货仍 1 条、账本交易仍 1 笔，provider 调用数 7（accept 1、dedupe 1、unavailable 5）。
- **边界（vitest 额外断言）**：ack 丢失场景中首次投递已写入发货但返回 `AckLost`（outbox 仍 pending、attempts=1、发货 1），推进 1 分钟后重投结果为 `duplicate_ignored`（attempts=2、`deliveredAt=t0+60000`），发货仍 1 条；同一 `idempotency_key` 换不同 `eventId` 返回 `IdempotencyConflict`，outbox 与发货均 0 条。

## 推荐

推荐候选 3：**验签前置 + 幂等收件箱（event_id 主键 / idempotency_key 唯一）+ 同事务 outbox + 显式线性状态机 + `Clock` 驱动退避投递 + 消费端幂等**。

- 费用与复杂度可控：只增加少量表（回调收件箱、状态迁移、账本交易/分录、outbox、投递尝试、发货）与一个可测试的 relay，不引入消息队列与分布式事务；
- 正确性由数据库唯一约束与单事务保证：重复回调不会重复记账/发货，乱序事件不丢且最终收敛，坏签名在进入业务前被拒；
- 时间完全可测：业务层不读系统时钟，故障与恢复用 `TestClock` 确定性复现；
- 边界清晰：业务状态机、账本分录、outbox 投递各自是可替换模块，Phase 1 只需把 PGlite layer 换为 PostgreSQL layer，并按真实渠道实现签名适配器。

## 代价

- **更多表与清理成本**：收件箱、迁移轨迹、投递尝试与 outbox 会持续增长，需要保留期、归档与分区策略（本实验未实现）。
- **outbox 轮询延迟与单 worker 假设**：当前 `OutboxRelay.tick` 由测试/调用方驱动，单进程顺序处理，未实现多实例认领、`FOR UPDATE SKIP LOCKED`、租约与死信队列；生产并发投递需补齐，否则吞吐受限或可能重复占用同一行。
- **严格线性状态机假设**：当前把 `created → paid → captured → refunded` 当作必经全链；若真实渠道不发送某些事件（例如没有 `created` 回调）或支持部分退款/拒付，需要改成事实集合/子状态机，否则事件会长期停在 `buffered`。
- **仅覆盖全额退款与固定佣金占位**：账本按平台收款再分账占位账户与 500 bps 佣金写死演示；部分退款、多次退款、chargeback、多币种、多租户隔离、真实渠道非对称验签尚未验证。
- **PGlite 仅实验替身**：内存库不跨进程持久化，且并发 100 次回调在单 PGlite 客户端上串行化；真实 PostgreSQL 下的锁竞争、连接池与延迟未测量。
- **测试耗时**：每个场景新建内存 PGlite 实例，完整 6 个 vitest 用例运行约数十秒（实测一次 41.20s、一次 9.64s，随机器负载波动），因此测试配置放宽了超时；这是实验基建成本，不是回调处理延迟。

## 何时换

- **多实例部署或 outbox 吞吐成为瓶颈**：保留本地 outbox 写入，投递侧改为 PostgreSQL `FOR UPDATE SKIP LOCKED` / 租约 worker 集群，或 CDC 到 Kafka/RabbitMQ；增加死信队列、指标与人工重放工具。
- **接入真实支付渠道**：按渠道替换 `SignatureVerifier`（平台公钥/证书、时间戳防重放、报文解密），保留收件箱唯一键与状态机；渠道不给的事件序号或缺失事件出现时，改用事实集合驱动的聚合状态与定时对账补偿。
- **需要部分/多次退款、拒付或分账结算**：把单一 `refunded` 扩展为退款/拒付子聚合与独立账本交易键（按退款单幂等），并补齐对账（渠道流水 ↔ 账本 ↔ 订单）差异队列。
- **Merchant of Record 切换为商户直收**：按 `docs/choices-for-owner.md` 第 5 项替换账本账户与分录模板、回调验签主体与结算流程；幂等收件箱/outbox/状态机骨架不变。
- **持久化或合规要求变化**：从 PGlite 切 PostgreSQL（或托管数据库），金额列保持整数最小单位，增加多租户行级隔离、密钥管理与审计留存；本地 compose 不再满足部署目标时再评估 K8s/云托管。
