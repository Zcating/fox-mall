# ADR-0004 库存并发：唯一约束 + 预占优先，悲观锁保底

- 日期：2026-12-24
- 状态：Phase 0 实验结论（推荐供 Phase 1 采用，待 owner 确认）
- 实验目录：`experiments/e3-inventory-concurrency/`
- 证据目录：`docs/adr/evidence/e3-inventory-concurrency/`

## 问题

多租户商城的库存扣减必须满足硬约束：在「最后 1 件库存被 100 个并发请求同时抢购、每个请求买 1 件」下，**恰好 1 单成功、0 超卖、库存不为负、订单与预占一致**；同时要决定 Phase 1 下单/预占路径采用哪种数据库并发控制策略，并给出可复现的真实 Postgres 对比数据。

`GLOSSARY.md` 已定义 Order 只能由显式事件推进，Inventory Reservation 是下单到支付期间对库存的临时占用，释放与扣减只能由显式事件触发。本 ADR 只回答「并发扣减/预占用什么并发控制」，不决定支付、退款、结算规则。

实验固定条件：

- 真实 `postgres:16.13-alpine`（Docker / testcontainers 12.2.3，随机映射端口，连接串写 `127.0.0.1:<mapped>`，避免 Windows 上 `localhost` 解析到 `::1` 导致 `ECONNRESET`）。
- 同一套 `@effect/sql-pg` 4.2.2 `PgClient` 驱动与共享连接池（`maxConnections=100`、`minConnections=0`、`idleTimeout=10 minutes`、`connectTimeout=10 seconds`、`applicationName=fox-mall-e3`），所有策略使用同一个库 `fox_mall`。
- 场景：SKU `sku-last-1`，每轮重置 `available=1, version=0`，清空 `orders`/`reservations`；`CONCURRENCY=100` 个请求（每个请求 1 个 fiber，买 1 件），真实并发同时释放闸门，不做串行化压测。
- 每策略 1 轮 warmup（排除统计）+ 10 轮测量，每轮 100 个请求 ⇒ **每策略 1000 个测量样本，3 策略共 3000 个测量样本**（另有 300 个 warmup 样本，仅记录不参与汇总）。测量轮按 A→B→C 轮转顺序执行，使机器状态与预热对三策略公平。

需要回答：三种候选策略在真实并发下的成功数、超卖数、冲突/错误数、p95 延迟与不变式是否成立，以及如何选择与何时切换。

## 候选

| 策略 | 并发控制机制 | 冲突/失败语义 | 重试与实现要点 |
|---|---|---|---|
| **A 悲观锁** | 事务内 `SELECT available FROM inventory WHERE sku_id=$1 FOR UPDATE` 锁行，检查 `available > 0` 后 `UPDATE inventory SET available = available - 1` 并插入订单 | 无版本冲突；等锁后看到 `available <= 0` 返回 `sold_out`（无写入，提交释放锁） | 无重试；实现最直接；等待期间占用数据库连接，锁按到达顺序串行释放 |
| **B 乐观版本号** | 每次尝试独立事务：读 `available, version`；`UPDATE inventory SET available = available - 1, version = version + 1 WHERE sku_id=$1 AND version=$2 AND available > 0 RETURNING available`；更新 1 行则插入订单，0 行计 1 次版本冲突 | 版本冲突可重试；读到 `available <= 0` 返回 `sold_out`；用完最大次数返回终止冲突 `conflict` | 最多 `MAX_ATTEMPTS=5` 次尝试，冲突后立即重试（无 sleep、无退避），记录总冲突次数与尝试次数 |
| **C 唯一约束 + 预占** | 事务内先插入预占：`INSERT INTO reservations (sku_id, request_id, status) VALUES ($1,$2,'active') ON CONFLICT DO NOTHING RETURNING sku_id`；部分唯一索引 `UNIQUE (sku_id) WHERE status IN ('active','confirmed')` 保证同一 SKU 只有一个活跃/已确认预占。插入 0 行即唯一冲突（终止 `conflict`）；插入成功者条件扣减 `available > 0`（失败则删除预占返回 `sold_out`），再插入订单并把预占置为 `confirmed`，同一事务提交 | 唯一索引冲突即终止失败（**fail-fast，不自动重试**）；不会出现版本号重试循环 | 仅需预占表 + 部分唯一索引；赢家一个事务完成「预占→扣库存→建订单→确认预占」；输家在唯一索引插入处等赢家提交后得到 0 行冲突返回 |

三者都满足 `available >= 0` 的数据约束（`CHECK (available >= 0)` + 策略 B 额外 `AND available > 0` + 策略 C 条件扣减），差异在争用时的排队/重试/快速失败行为与延迟。

## 实测数据

### 运行命令与环境

- 复现命令：`cd experiments/e3-inventory-concurrency && bun install --frozen-lockfile && bun run bench && bun run verify`
- 本次证据生成时间：`2026-12-24T07:28:58.452Z`（本地 2026-12-24 15:28:58 +08:00）；记录日期：2026-12-24
- 机器：Windows 11 Home（`Windows_NT 10.0.26300`，x64），12th Gen Intel(R) Core(TM) i5-12400F，12 逻辑 CPU，RAM 31.83 GiB（34,180,374,528 字节）
- 运行时：Bun 1.4.5；PATH 上 Node v26.15.1（Bun 内兼容版本 v26.3.0）；Docker 29.1.2 build 890dcca
- 数据库：`postgres:16.13-alpine`（镜像 ID `sha256:4e6e670bb069649261c9c18031f0aded7bb249a5b6664ddec29c013a89310d50`），Postgres server 16.13，`max_connections=200`，testcontainers 随机映射端口、经 `127.0.0.1:<mapped>` 连接
- 参数：`rounds=10`、`concurrency=100`、`warmupRounds=1`、`maxAttempts=5`、`poolMax=100`、`initialStock=1`
- 证据文件（全部位于 `docs/adr/evidence/e3-inventory-concurrency/`）：
  - `summary.json`（环境、参数、方法、汇总、逐轮记录、`invariantFailures`）
  - `summary.csv`、`summary.md`（汇总表）
  - `rounds.json`、`rounds.csv`（每策略每轮记录，含 warmup 标记与不变式明细）
  - `requests.csv`（3300 行原始请求样本：策略、轮次、warmup、request_id、outcome、attempts、conflicts、延迟 ms）
  - `stdout.txt`（本次运行原始 stdout）
- 校验：`bun run verify` 输出 `verify ok: records=33 measuredSamples=3000 warmupSamples=300 strategies=A,B,C`；`summary.json` 中 `invariantFailures` 为空数组。

### 样本与测量方法

- **并发方式**：每轮 fork 100 个 fiber，每个 fiber 先自增 `Ref` 计数并通过 `Deferred` 通知就绪，父 fiber 等 100 个 fiber 全部就绪后才释放闸门；100 个请求同时放行，不是串行队列。
- **延迟口径**：请求 fiber 内用 `performance.now()` 从闸门释放（恢复执行）计时到请求完成，包含连接池 checkout、SQL 执行、事务提交/回滚、策略 B 的重试与策略 C 的冲突返回；不包含闸门释放前的就绪等待。
- **百分位**：最近秩法，升序排序后取 `index = ceil(p * n) - 1`。每轮 p95 的 `n=100`；汇总 p95 的 `n=1000`（该策略全部测量样本）。`mean` 为算术平均，`p50/p95/p99/max` 均按同一排序规则计算。
- **warmup**：每策略先跑 1 轮 warmup（100 请求，建立连接池与 SQL 缓存），记录在 `rounds.*`/`requests.csv` 但标记 `warmup=true`，不计入汇总统计。warmup 原始 p95：A 433.400 ms、B 252.583 ms、C 51.915 ms。
- **样本量**：每策略 10 个测量轮 × 100 请求 = 1000 个测量样本；三策略共 3000 个测量样本、300 个 warmup 样本；`rounds.json` 共 33 条记录（3 策略 × (10 测量 + 1 warmup)）。
- **不变式（逐轮检查）**：恰好 1 次成功；超卖订单数 `max(0, successes - 1) = 0`；`available >= 0` 且 `available + order_units = 1`；订单数与订单件数等于成功数；策略 C 额外要求 `confirmed reservations = 1`、`active reservations = 0`、`available + confirmed reservations = 1`，A/B 不得有预占残留；`errors = 0`；`successes + sold_out + 终止冲突 + errors = 100`。

### 汇总结果（仅 10 轮测量样本，warmup 排除）

| 策略 | 轮数×并发 | 成功总数（每轮） | 超卖订单 | 冲突总数（含重试） | 终止冲突请求 | sold_out | 错误 | mean ms | p50 ms | p95 ms | p99 ms | max ms | 每轮 p95 范围 ms | 不变式 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| A `SELECT ... FOR UPDATE` | 10×100 | 10（1/轮） | 0 | 0 | 0 | 990 | 0 | 248.993 | 199.182 | **624.256** | 746.792 | 868.235 | 216.334–761.815（中位 353.093） | PASS |
| B 乐观版本号 | 10×100 | 10（1/轮） | 0 | **990** | 0 | 990 | 0 | 261.399 | 227.034 | **576.063** | 648.184 | 688.064 | 242.726–670.578（中位 330.277） | PASS |
| C 唯一约束+预占 | 10×100 | 10（1/轮） | 0 | **990** | **990** | 0 | 0 | 48.956 | 45.827 | **81.449** | 85.473 | 88.270 | 38.713–87.509（中位 46.737） | PASS |

原始每轮数字见 `docs/adr/evidence/e3-inventory-concurrency/rounds.csv` 与 `rounds.json`；每个请求的延迟明细见 `requests.csv`。

### 不变式与逐轮结果

- 30 个测量轮 + 3 个 warmup 轮全部 `invariantOk=true`、`violations=[]`：每轮 `successes=1`、`oversoldOrders=0`、`negativeStock=false`、`availableAfter=0`、`orderCount=1`、`orderUnits=1`、`errors=0`。
- A/B 每轮 `confirmedReservations=0`、`activeReservations=0`；C 每轮 `confirmedReservations=1`、`activeReservations=0`，且 `availableAfter + confirmedReservations = 1`。
- 请求记账：A 每轮 `1 success + 99 sold_out = 100`；B 每轮 `1 success + 99 sold_out = 100`（另有 99 次版本冲突被重试消化，每轮总尝试 `attempts=199`）；C 每轮 `1 success + 99 conflict = 100`。
- 三策略均未超卖，也均无错误；但「代价」分布完全不同：

### 观测

1. **C p95 最低：81.449 ms**，约为 A（624.256 ms）的 1/7.7、B（576.063 ms）的 1/7.1；C 的 max 仅 88.270 ms，尾部明显更短。原因是 99 个失败者在唯一索引插入处等赢家提交后立刻得到唯一冲突并返回，没有 A 的 `FOR UPDATE` 行锁串行排队，也没有 B 的版本冲突后再读一轮的重试成本。
2. **A p95 最高且波动最大（216.334–761.815 ms）**：100 个事务在行锁上排队，锁持有时间随并发近似线性累积；但实现最简单，且没有任何版本冲突或重试。实测在 100 并发下仍保持 1 成功/0 超卖。
3. **B p95 576.063 ms，与 A 同量级**，但产生 **990 次版本冲突**（每轮 99 次：100 个请求先读到 `available=1`，赢家提交后其余 99 个条件 `UPDATE` 返回 0 行，随后重试再读到 `available=0` 转为 `sold_out`，没有请求耗尽 5 次尝试）。每轮 `attempts=199`，说明 99 个失败请求各多花了一次重试查询。若库存 >1 或争用更热，重试次数和耗尽风险会上升（本实验只测了最后 1 件场景）。
4. **C 的低延迟以「990/1000 个请求终止冲突」换来**：它不是通用银弹。C 在争用时是快速失败而不是排队等待或自动重试；应用层必须把唯一冲突映射为「售罄/请重试」，若产品要求排队购买，需在 C 之上再加队列或有界重试层。另外本次 C 的 `UNIQUE(sku_id)` 预占模型只直接覆盖「单 SKU 单活跃预占」的最后一件场景；多单位库存需要扩展为槽位/分片模型或换回条件扣减 + 其他并发控制。
5. **环境限制**：数据来自单台 Windows 11 + Docker Desktop 的随机端口转发环境，绝对毫秒数包含本机 Docker 网络栈开销，不能直接当作生产 SLO；可比较的是同机同连接池下的相对关系、冲突/重试结构与不变式结果。生产前仍需在目标部署环境复测。

## 推荐

**推荐 C（唯一约束 + 预占）作为 Phase 1 高争用/最后一件下单路径的首选并发控制**，理由基于实测：

- 正确性：10 轮 × 100 并发全部恰好 1 成功、0 超卖、0 错误、库存不为负、预占/订单/库存守恒（`available=0`、`confirmed reservations=1`、`orders=1`）。
- 延迟：p95 81.449 ms，显著低于 A 的 624.256 ms 与 B 的 576.063 ms，且每轮 p95 范围 38.713–87.509 ms 更稳定。
- 实现语义清晰：唯一索引保证同一 SKU 只有一个活跃/已确认预占；赢家在同一事务内完成「预占 → 条件扣库存 → 建订单 → 确认预占」，失败者得到确定的唯一冲突，没有重试放大。

**但必须明确 C 的取舍与边界（不是通用银弹）：**

- C 的 p95 优势伴随 990 次终止冲突：这是 **fail-fast** 语义，适用于「抢到就下单、抢不到立即告知售罄/稍后重试」的流程；如果业务要求所有请求排队等待或自动重试，需要在 C 外层加有界重试/队列，或改用 A 的排队语义。
- 若 Phase 1 首版需要单事务原子锁多 SKU/多仓库存、或不想引入预占表与过期释放/清理生命周期，**先用 A（`SELECT ... FOR UPDATE`）保底**：本次实测 A 同样 0 超卖/0 错误，p95 624.256 ms 是 100 并发下的代价，低争用场景足够。
- B 适合低争用、希望避免长事务行锁的场景；本次最后一件高争用下 990 次冲突且 p95 与 A 同量级，不作为默认首选。
- 推荐落地组合：**默认走 C 的单 SKU 预占；多 SKU 合并下单/需要排队/预占模型未就绪时用 A；C 的预占生命周期（active/confirmed/released/expired、超时释放、幂等 request_id）在 Phase 1 一并设计。**

## 代价

- **C 的代价**：新增 `reservations` 表与部分唯一索引 `UNIQUE (sku_id) WHERE status IN ('active','confirmed')`；需要预占状态机与释放/过期清理（超时未支付、取消订单必须释放或推进预占，且只能由显式事件触发）；高争用时冲突是常态（本次 990/1000），调用方必须处理 `conflict` 并做指标/告警；多单位库存需要槽位模型（如每件一行 `UNIQUE(sku_id, slot_no)`）或额外条件扣减，表与索引维护成本上升；唯一索引上的并发插入在赢家提交前会让输家等待，若赢家事务变长，输家延迟也会被拖长。
- **A 的代价**：`FOR UPDATE` 行锁持有到事务提交，100 并发下 p95 624.256 ms、max 868.235 ms；长事务、跨多 SKU 加锁顺序不一致会放大死锁风险；连接在等锁期间被占用，满池时拖累其他接口；需要固定加锁顺序与短事务纪律。
- **B 的代价**：每轮 990 次版本冲突、每轮 199 次尝试（多一轮查询/写入往返）；需要有限重试策略（本次 `MAX_ATTEMPTS=5` 且无退避；生产应加抖动/退避与幂等 `request_id`）；库存 >1 或热点更高时可能重试耗尽返回终止冲突，错误路径更多；p95 576.063 ms 与 A 同量级。
- **三者共同代价与验证边界**：本次只覆盖单 SKU、单单位、最后一件、内存级并发客户端 + 单实例 Postgres；未测多 SKU 订单、多仓、多单位库存、预占超时释放、支付回调重放、崩溃恢复与网络分区。Windows/Docker Desktop 绝对延迟不代表生产 SLO；上述方案落地前应在目标环境用同一套 `bench`/`verify` 方法复测并补充这些用例。
- **证据可复现性**：实验为独立 bun 包（不在根 workspace），自有 `bun.lock`，依赖全部精确 pin；`bun run verify` 只读校验证据文件。本次运行前曾出现过一次 Windows Docker 新建连接被关闭（`Connection closed during startup`）导致运行非 0 退出且未写新证据，随后重跑成功；该现象已写入实验 README 的注意事项。

## 何时换

- **继续用 C**：高争用最后一件/秒杀类下单；产品接受 fail-fast 冲突语义，或已有明确的重试/排队层；单 SKU 预占模型与超时释放生命周期可维护。
- **从 C 换回 A（悲观锁）**：需要单事务原子锁多行/多 SKU/多仓（按固定顺序加锁防死锁）；或业务要求请求排队等待而非直接失败；或低争用且不想承担预占表/清理/迁移复杂度；或唯一索引冲突等待导致输家延迟被赢家长事务拖高且不可接受。注意高争用下 A 的 p95 随并发上升（本实验 624.256 ms）。
- **从 C/A 换 B（乐观版本号）**：争用低（冲突率远低于本实验的 99/100）、读多写少、希望避免行锁与长事务，并愿意实现带抖动/退避的有限重试与幂等 `request_id`；若冲突重试率升高或开始出现重试耗尽，应换回 A 或 C。
- **扩展 C 或换其他方案**：库存单位数 >1 时，把 C 扩展为槽位/分片模型；若单行/单索引热点超出单 Postgres 的承受能力，或出现多仓、分库分表、跨地域等新约束，再评估数据库条件扣减单语句、按库存分片、队列串行化等方案，并用同一 E3 方法重新实测后另开 ADR。

## 实施后修订（Phase 1）

- 结论不变：高争用最后一件仍以 C 的 fail-fast 思路为目标；Phase 1 采用本 ADR「推荐」中明确允许的**保底策略 A（事务内固定顺序 `FOR UPDATE` 行锁 + 条件扣减 + `CHECK (available >= 0)`）**。
- 采用 A 的原因：Phase 1 通用下单需要支持多 SKU、多件数、多仓库合并扣减（预占表 `inventory_reservations` 记录 `sku_id + warehouse_id + quantity`），C 的 `UNIQUE (sku_id) WHERE status IN ('active','confirmed')` 单活跃预占模型无法表达多单位/多仓。
- 实现事实：`packages/effect-ts/src/infra/repos/catalog.ts` 与 `src/infra/catalog.ts` 在下单事务内按 `(sku_id, warehouse_id)` 排序 `SELECT ... FOR UPDATE`，检查 `available - reserved >= quantity` 后条件扣减并写入 `inventory_movements`；库存不足返回 `InsufficientStockError`（由订单用例映射为售罄/拒绝下单）。
- 证据：Phase 1 验收脚本 `scripts/acceptance/inventory-concurrency.ts` 在真实 Postgres + 真实 HTTP API 上以 100 并发抢最后 1 件：HTTP 200×1、422×99，恰好 1 单成功、0 超卖、库存 `onHand=1, reserved=1, available=0`（非负），库存流水无负值；结构化结果与原始输出归档于 `docs/adr/evidence/phase1/inventory-concurrency.json` 与 `inventory-concurrency.txt`（汇总见 `docs/adr/evidence/phase1/summary.md`）。
- 何时回到 C：若产品接受 fail-fast 且只需单 SKU 单件高争用，或引入槽位/分片模型后按本 ADR 方法重新实测。
