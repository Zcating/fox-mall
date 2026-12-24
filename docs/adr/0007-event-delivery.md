# ADR-0007 事件投递：Transactional Outbox 优先于直接调用

- 日期：2026-12-24
- 状态：已接受（实验结论，Phase 0）
- 环境与原始证据：`docs/adr/evidence/e6-event-delivery/`（`raw.json`、`summary.md`、`environment.txt`、`delivery-log.txt`、`README.md`）
- 实验代码：`experiments/e6-event-delivery/`（独立 Bun 包，`packageManager` 固定 `bun@1.4.5`）

## 问题

多租户商城的「订单已支付 / 退款 / 库存预占与扣减 / 账本记账 / 通知履约」这类业务写库后，还必须对 provider（支付渠道、履约、通知、账本等外部副作用）产生效果。需要回答：

1. 当 provider 超时（可能已产生副作用也可能未产生）或数据库事务失败时，直接调用会丢事件、重复副作用还是留下没有业务记录支撑的孤儿副作用？
2. 用事务性 outbox（业务写与事件记录同一 DB 事务、后台认领投递、失败退避、消费端按 event id 幂等、失败待人工与重放）能否把所有已提交事件最终一致地送达，代价与延迟是多少？
3. 什么场景该用 outbox，什么场景直接调用更合适，出现什么信号时换方案？

## 候选

1. **直接调用 + 与业务写同一事务（`direct-in-tx`）**：订单 INSERT 后在同一事务内调用 provider，失败在事务内朴素重试（无幂等键）；最终失败或 DB 失败则回滚。简单、同步，但外部调用发生在事务内，provider 已产生副作用后超时再回滚会留下孤儿副作用；provider 故障会回滚已尝试的订单；朴素重试会产生重复副作用。
2. **直接调用 + 提交后调用（`direct-after-commit`）**：订单先提交，再调用 provider（失败朴素重试 1 次，无幂等键）。不占事务锁，但订单提交后 provider 持续故障时事件直接丢失，无自动重试、无待人工队列，只能靠人工对账补偿；超时重试会造成重复副作用。
3. **Transactional Outbox + 轮询 dispatcher（本实验实现并实测）**：业务写与 outbox INSERT 在同一 DB 事务提交；后台多个 worker 用 `FOR UPDATE SKIP LOCKED` 批量认领（并发安全、不阻塞），失败按指数退避排 `next_attempt_at`，超过最大尝试进入 `dead_letter`（标记待人工/补偿）；provider 恢复后通过 `redrive` 重放；投递携带 `idempotency_key = event_id`，消费端按 event id 幂等去重；另提供全量重放探针验证幂等。代价是多一张表、异步延迟、至少一次语义与运维负担。
4. **事务 Outbox + CDC（如 Debezium/Kafka）/ 消息队列 / Saga/Workflow**：outbox 表作为可靠事件源，再由 CDC 扇出给多消费者，或由工作流编排跨系统的补偿（退款、释放库存）。本轮未实测，作为演进方向在「何时换」中给出条件。

## 实测数据

### 命令与样本

```powershell
cd experiments/e6-event-delivery
bun install --frozen-lockfile
bun run bench       # 真实运行并覆盖写 docs/adr/evidence/e6-event-delivery/{raw.json,summary.md,environment.txt}
bun run test        # vitest 5.1.2：3 个测试文件、7 个用例通过（含真实 Postgres 集成与 TestClock 退避测试）
bun run typecheck   # tsc --noEmit 通过
```

- 日期：2026-12-24（实测 UTC `2026-12-24T07:51:00Z`）。
- 机器：Windows 11 Home（win32 10.0.26300，x64），Intel Core i5-12400F（6 核 12 线程），RAM 31.8 GiB。
- 运行时：Bun 1.4.5，系统 Node v26.15.1（Bun 进程内 `process.version` v26.3.0），Docker 29.1.2；数据库为 testcontainers 启动的 `postgres:16.13-alpine`（随机映射端口，连接串 `127.0.0.1:<mapped>`，用完自动清理）。
- 版本复核（2026-12-24 `bun pm view`）：`effect@4.2.2`、`@effect/sql-pg@4.2.2`、`@effect/platform-bun@4.2.2`、`@effect/platform-node@4.2.2`、`@effect/vitest@4.2.2`、`testcontainers@12.2.3`、`vitest@5.1.2`、`typescript@7.1.2`、`@types/bun@1.4.5`、`@types/node@26.6.12`；全部在 `experiments/e6-event-delivery/package.json` 精确 pin（无 `^`/`~`）。
- 样本：每轮 1000 次业务操作；每场景 warmup 100 次；每场景实测 3 轮（每轮重建表）；下表数字为 3 轮中位数（3 轮计数完全一致，为固定故障计划下的确定值）。
- 固定 20 槽故障计划（按样本序号 `index % 20`）：槽 0（5%）provider 持续故障（前 3 次调用 `fail_before`）；槽 1（5%）业务写事务注入一次 DB 失败（`SimulatedDbFailure`，回滚）；槽 2–5（20%）provider 首次 `fail_before`；槽 6–7（10%）provider 已写入副作用后首次返回超时（`fail_after`）；槽 8–19（60%）正常。合计首次 provider 故障 35%，DB 写失败注入 5%。
- 两种直接基线：provider 失败时在本地朴素重试 1 次（无幂等键）；业务写失败不重试（返回失败、不调用 provider）。Outbox：DB 失败回滚后业务侧重试 1 次，因此 1000 个事件全部提交；dispatcher 4 workers、claim batch 8、poll 5ms、最大尝试 3 次、指数退避基数 25ms（25ms、50ms），mock provider 每次调用延迟 2ms；dispatcher 与业务写并发运行；provider 与业务使用各自独立的 PgClient 连接池（模拟外部服务，副作用不会跟随业务事务回滚）。
- 延迟测量：数据库 `clock_timestamp()` 记录每条 outbox 在业务事务内的插入时间 `created_at` 与 provider 成功返回并把 outbox 置为 `delivered` 的 `delivered_at`，延迟 = `delivered_at - created_at`；包含事务提交尾部、轮询等待、退避与重试、待人工后等待重放的时间。使用真实时钟（Bun live Clock），**未**用 `TestClock` 压缩基准时间；`TestClock` 仅用于 `test/backoff.test.ts` 验证退避（25/50/100ms 在测试时钟上产生 25/75/175ms 时间点）。分位数按线性插值计算（等价 `percentile_cont`）。

### 直接调用 vs Outbox（每场景 3 轮 × 1000 事件，中位数）

| 指标 | direct-in-tx | direct-after-commit | outbox |
|---|---:|---:|---:|
| 已提交订单数 | 900 | 950 | 1000 |
| 未提交订单数（业务失败/回滚） | 100 | 50 | 0（50 次 DB 注入失败均已重试成功） |
| 丢失事件数（已提交订单但无副作用） | 0 | **50** | **0** |
| 孤儿副作用行数（有副作用但无已提交订单） | **50** | 0 | **0** |
| 重复副作用行数（同一订单第 2 个及以后） | **100** | **100** | **0** |
| 不一致事件/订单数（丢失 + 重复订单 + 孤儿订单） | **150** | **150** | **0** |
| provider 总调用次数 | 1350 | 1300 | 1450 |
| 其中 `failed_before`（未产生副作用） | 300 | 300 | 350 |
| 其中 `failed_after`（已产生副作用但报超时） | 100 | 100 | 100 |
| 其中新副作用写入成功（`applied`） | 950 | 900 | 900 |
| 其中幂等去重命中（`deduped`） | 0 | 0 | 100 |
| provider 副作用表总行数 | 1050 | 1000 | 1000 |

解读：

- `direct-in-tx`：provider 持续故障回滚 50 单、DB 注入失败回滚 50 单（共 100 单业务失败）；DB 注入失败的事务里 provider 已产生 50 条孤儿副作用；超时后朴素重试造成 100 条重复副作用；合计 150 个不一致事件/订单。
- `direct-after-commit`：50 单已提交但 provider 持续故障，事件永久丢失（无自动补偿）；超时朴素重试造成 100 条重复副作用；不一致 150。
- `outbox`：1000 个订单全部提交且订单/outbox 同事务不变量成立（业务写完成后 `ordersWithoutOutbox=0`、`outboxWithoutOrders=0`、`duplicateOutboxPerOrder=0`）；1450 次 provider 调用中 350 次 `failed_before` 未产生副作用，100 次 `failed_after` 已落副作用、重试时 100 次命中幂等去重（`deduped=100`），最终 provider 副作用表恰好 1000 行 = 1000 个事件，无丢失、无重复、无孤儿。原始调用次数比事件数多 450 次，但重复副作用为 0。

### Outbox 故障补偿、重放与幂等（3 轮中位数）

- 首轮排空后进入 `dead_letter`：**50**（= 槽 0 的 50 个持续故障事件，标记待人工/补偿 `manualReviewParked=50`）；其余 950 个在首轮已送达。
- provider 恢复后 `redrive` 重新入队：**50**，重放后成功送达并恢复：**50**，最终 `dead_letter`：**0**，最终 `delivered`：**1000**。
- attempt 日志（全量重放前）：`delivered=1000`、`retry_scheduled=400`、`dead_lettered=50`、`redriven=50`；最终尝试次数分布：`attempt=1` 为 700、`attempt=2` 为 300（被重放的 50 个事件在 redrive 时 `attempt` 归零，恢复后以 attempt=1 送达）。
- 全量幂等重放探针（主流程 + redrive 完成后，把全部 1000 个 `delivered` 事件重置再重投一次，provider 幂等键保留）：重放 **1000** 个事件，provider 调用增量 **1000**，`deduped` 增量 **1000**，新增副作用行 **0**，去重后副作用总数仍为 **1000**，重放后丢失 **0**、重复 **0**。
- 结论：在 20 槽故障计划下，outbox 的「丢失=0、重复副作用=0、孤儿=0、最终一致=1000/1000」在 3 轮中完全一致。

### Outbox 延迟（从业务事务内写入 outbox 到成功送达，ms，3 轮中位数/范围）

| 分组 | 样本数 | p50 | p95 | max | mean |
|---|---:|---:|---:|---:|---:|
| 全部送达事件 | 1000 | **164.27**（161.47–178.93） | **860.53**（844.61–883.61） | 7409.23（6848.23–7564.21） | 387.88（383.92–392.73） |
| clean（首次即成功） | 600 | 128.95（124.64–132.33） | 276.56（273.64–366.53） | 560.00（476.38–704.35） | 147.91（143.76–151.70） |
| provider 首次 `fail_before` 后重试成功 | 200 | 273.66（229.86–275.83） | 683.00（550.04–733.68） | 918.62（876.31–923.89） | 296.22（294.41–311.27） |
| provider 超时（已产生副作用）后去重重试 | 100 | 277.46（219.09–295.79） | 551.42（509.46–633.64） | 880.84（844.68–889.93） | 305.70（298.55–318.27） |
| DB 写失败后业务重试成功 | 50 | 118.78（112.57–123.34） | 282.49（269.48–357.40） | 395.91（332.84–568.18） | 142.27（140.56–149.59） |
| 持续故障 → 待人工 → redrive 恢复 | 50 | 4255.75（3630.07–4292.31） | 7186.86（6556.37–7330.14） | 7409.23（6848.23–7564.21） | 4058.36（3956.26–4070.45） |

说明：以上绝对延迟仅对应本次落盘运行与配置（mock provider 2ms、poll 5ms、退避基数 25ms、并发 dispatcher、固定故障注入方式，主机同时有其他容器运行）。同一套代码在共享 Windows 主机上跨次运行观察到数倍波动，且 5% 待人工事件主导了 p95/max；不要把 164.27ms/860.53ms 当作生产承诺。结构性事实是：正常路径只多一次异步派发；需要重试的事件叠加 25ms/50ms 退避与轮询；持续故障事件进入待人工后要等到恢复重放，尾部延迟由人工/运维节奏决定（表中约 4–7s 是基准脚本在写完后立即恢复并 redrive、且主流程 drain 耗时数秒的结果）。

### 环境与文件索引

- 原始 JSON（warmup + 3 轮原始记录 + 聚合 + 机器信息）：`docs/adr/evidence/e6-event-delivery/raw.json`
- 可读汇总（同次运行生成）：`docs/adr/evidence/e6-event-delivery/summary.md`
- 环境版本记录：`docs/adr/evidence/e6-event-delivery/environment.txt`
- 最近一次 bench 完整输出：`docs/adr/evidence/e6-event-delivery/delivery-log.txt`
- 复现说明：`docs/adr/evidence/e6-event-delivery/README.md`

### 边界

- DB 失败用事务内 `SimulatedDbFailure` 触发回滚，不是真实断网或 `COMMIT` 结果未知故障；provider 用独立连接池的 mock 表模拟外部服务，不是真实跨主机网络分区。
- 本轮未在基准中实测 dispatcher 进程崩溃后租约回收、乱序消费、超过 1000 事件的持续积压、jitter 退避与 outbox 归档清理；设计建议中必须补齐这些项。
- 小样本集成测试（40 事件）在真实 Postgres 上独立验证了与基准一致的丢失/重复/孤儿数字（`test/outbox.postgres.test.ts`）。

## 推荐

**推荐采用 Transactional Outbox + `FOR UPDATE SKIP LOCKED` 轮询 dispatcher + 消费端幂等，作为 fox-mall 跨聚合/跨服务/外部副作用事件（如 `order.paid` 后的履约通知、支付回调后的账本记账、退款、库存扣减/释放、商户通知）的默认投递方式。**

落地约束：

1. **业务写与 outbox 必须同一事务**：用 `sql.withTransaction` 同时写业务表和 outbox；禁止先提交业务再单独写 outbox。Outbox 行携带稳定 `event_id`（作为幂等键）和 `event_type` / payload。
2. **认领**：dispatcher 独立于请求事务运行，用 `WITH candidates AS (... FOR UPDATE SKIP LOCKED LIMIT n) UPDATE ... RETURNING` 批量认领并递增 `attempt`，支持多 worker 水平并发。
3. **投递**：至少一次；每次调用 provider 都带 `idempotency_key = event_id`。消费端/ provider 必须按 event id 幂等（唯一索引 / inbox 表），不能假设网络层只投一次。
4. **重试与补偿**：指数退避（建议加 jitter）+ `max_attempts`；超过上限进入 `dead_letter` 并告警，提供人工复核/`redrive` 重放工具；重放保留原 `event_id`；对确实无法恢复的业务再走显式补偿事件（如退款/释放预占），不要把补偿混入普通重试。
5. **可观测与运维**：监控 outbox 最老未送达年龄、pending/dead_letter 数量、重试率、去重命中；定期归档已送达行；对 `processing` 行增加 `locked_at` 租约超时回收（本轮实验未触发崩溃回收，Phase 1 必须实现并测试）。
6. **不要在请求-响应路径里同步等 dispatcher 结果**：调用方提交业务事务后即可返回；需要强同步反馈的场景另行设计。

**不推荐**：在业务事务内直接调用外部 provider；在提交后裸调 provider 且无重试/无幂等/无待人工队列。两者在本实验故障计划下都产生了 150 个不一致事件/订单。

## 代价

- **写放大与存储**：每次业务写多一条 outbox INSERT 及索引写入；outbox 表与 `outbox_attempts` 需要归档/清理策略。
- **额外进程与 DB 负载**：dispatcher 轮询（本实验 poll 5ms、4 workers）和批量更新占用连接与 I/O；流量大时需调参或改通知机制（LISTEN/NOTIFY）。
- **至少一次与幂等成本**：故障计划下 1000 个事件产生 1450 次 provider 调用（+45%），其中 350 次未产生副作用、100 次被消费端幂等吸收；全量重放再产生 1000 次调用。消费端必须实现并长期维护幂等去重，否则 outbox 会把重复从「极端情况」变成「常态下的可能」。
- **延迟异步化**：正常路径 p50/p95 约 129/277ms、整体 p50/p95 约 164/861ms（本次落盘运行、共享主机负载、本配置），重试叠加退避；持续故障事件会停在待人工，尾部延迟（p95/max 数秒级）取决于告警、主流程排空与 redrive 操作，可能远高于正常路径。
- **顺序与租约**：批量认领 + 并发投递不保证同一聚合的事件严格有序；若业务需要顺序，需要按聚合键分区认领/单并发或版本号校验。`processing` 行在 worker 崩溃后的租约回收与幂等重放必须配套，否则可能长期卡住。
- **运维负担**：`dead_letter` 队列、告警、人工复核/重放工具、补偿流程都需要值班与 runbook。
- **实验局限**：结果来自单机 Windows + Docker + mock provider + 1000 事件/轮；在共享主机上 p50/p95 跨次运行出现数倍波动（本次落盘值为 164.27/860.53ms），说明绝对延迟对主机与容器负载敏感；DB 失败为事务内注入；未覆盖真实网络分区、提交结果未知、长时间积压、多实例 dispatcher 故障切换与 jitter 退避。

## 何时换

- **不用 Outbox，直接调用/进程内处理**：变更完全在同一进程内且无外部副作用（纯读、同库事务内状态推进、本地缓存刷新、可丢失的统计日志等）。此时直接写在业务事务里即可，outbox 只会增加写放大与运维负担。
- **不用 Outbox，直接提交后调用**：仅限「事件可丢且产品接受」或「provider 支持与业务同事务的强一致接口且失败可同步返回给调用方、不会出现已提交业务无副作用」的情况；否则至少要有持久化重试/补偿。本实验表明 provider 超时后朴素重试会重复，失败不重试会丢失。
- **从轮询 Outbox 换成 CDC/消息队列（如 Debezium + Kafka/Redpanda）**：当同一事件需要扇出给多个下游消费者、需要流式订阅、跨服务/跨仓库消费、或 outbox 轮询/认领成为 DB 热点或吞吐瓶颈时。保留「业务写 + outbox 同事务」原则，只把投递层换成 CDC；仍需处理消费端幂等与死信。
- **从 Outbox 升级为 Saga/Workflow 编排**：当业务变成跨多个外部系统的长流程，需要在失败时显式执行补偿分支（例如支付成功后履约失败要自动退款、释放库存预占、冲正账本），且补偿状态机复杂时。Outbox 只保证「事件可靠送达」，不替代流程编排与补偿决策；可用 Effect workflow 等编排器消费 outbox 事件推进流程。
- **换回同步强一致/两阶段**：仅当业务明确不能接受异步延迟或至少一次重复、且 provider/渠道提供幂等且可同步确认的接口（或允许同步阻塞与失败回滚）时；若 provider 既不支持幂等键又要求零重复外部副作用，Outbox 本身无法保证恰好一次，必须改产品约束或引入人工对账/对账冲正，而不是简单换回直接调用。
- **低量/次要事件降级**：对数量极少、可容忍人工对账、丢失影响可接受的次要通知，可退化为提交后带朴素重试的直接调用 + 告警，不必为每个次要事件都建 outbox；但订单/支付/退款/库存/账本等核心链路不在此列。
