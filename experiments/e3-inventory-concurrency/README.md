# E3 库存并发实验（inventory concurrency）

用真实 PostgreSQL 16.13（Docker，随机映射端口）对「最后 1 件库存被 100 个并发请求抢购，每个请求买 1 件」做三策略对比：悲观锁 `SELECT ... FOR UPDATE`（A）、乐观版本号 + 有限重试（B）、唯一约束 + 预占（C）。本目录是独立 bun 包，不属于根 workspace；`bun.lock` 随实验提交用于复现。

- 实测日期：2026-12-24
- 实测证据：`docs/adr/evidence/e3-inventory-concurrency/`（`summary.json`、`summary.csv`、`summary.md`、`rounds.json`、`rounds.csv`、`requests.csv`、`stdout.txt`）
- 决策记录：`docs/adr/0004-inventory-concurrency.md`

## 环境前置

- Bun `1.4.5`（`package.json` 已写 `"packageManager": "bun@1.4.5"`）
- Node `v26.15.1`（仅用于类型/版本记录；benchmark 本身跑在 Bun）
- Docker 可用（实测 Docker `29.1.2`），镜像 `postgres:16.13-alpine`（不存在会自动拉取，也可先 `docker pull postgres:16.13-alpine`）
- 无需手动建库/建表：脚本通过 testcontainers 启动一次性容器（`POSTGRES_USER=postgres`、`POSTGRES_PASSWORD=postgres`、`POSTGRES_DB=fox_mall`、随机宿主端口、`max_connections=200`），并在 `127.0.0.1:<mapped>` 上连接（Windows 上用 `127.0.0.1` 避免 `localhost` 走 `::1`）。
- 端口要求：只使用 Docker 随机映射端口，不占用 7000/7030/9000/9020/9230 等固定端口。

## 安装

在本目录执行（`node_modules` 已在根 `.gitignore` 中忽略：`experiments/**/node_modules`）：

```bash
cd experiments/e3-inventory-concurrency
bun install --frozen-lockfile
```

依赖全部精确 pin（无 `^`/`~`）：`effect@4.2.2`、`@effect/sql-pg@4.2.2`、`testcontainers@12.2.3`、`typescript@7.1.2`、`@types/bun@1.4.5`、`@types/node@26.6.12`。

## 一键重跑

```bash
cd experiments/e3-inventory-concurrency
bun run typecheck
bun run bench
bun run verify
```

- `bun run bench` 按默认参数完整跑 3 策略 ×（1 轮 warmup + 10 轮测量），覆盖写入 `docs/adr/evidence/e3-inventory-concurrency/` 全部证据文件（`summary.json`/`rounds.json`/`rounds.csv`/`requests.csv`/`summary.csv`/`summary.md`/`stdout.txt`），并把汇总表打印到 stdout。默认测量约十几秒到几十秒，主要耗时在策略 A 的 100 个事务串行等行锁。
- `bun run verify` 只读证据文件做一致性/不变式校验（不启动容器、不重跑压测）；校验失败时退出码非 0。
- 需要自定义参数时用环境变量（PowerShell 示例）：

```powershell
$env:ROUNDS='10'; $env:CONCURRENCY='100'; $env:WARMUP_ROUNDS='1'
$env:MAX_ATTEMPTS='5'; $env:POOL_MAX='100'; $env:INITIAL_STOCK='1'
$env:OUT_DIR='C:/Users/zcati/AppData/Local/Temp/opencode/e3-run'
bun run bench
```

```bash
# git-bash
ROUNDS=10 CONCURRENCY=100 WARMUP_ROUNDS=1 MAX_ATTEMPTS=5 POOL_MAX=100 \
OUT_DIR=/c/Users/zcati/AppData/Local/Temp/opencode/e3-run bun run bench
```

## 参数

| 变量 | 默认 | 说明 |
|---|---:|---|
| `ROUNDS` | `10` | 测量轮数（warmup 不计入） |
| `CONCURRENCY` | `100` | 每轮并发请求数（每个请求 1 个 fiber，买 1 件） |
| `WARMUP_ROUNDS` | `1` | 每策略预热轮数，样本记录在 `rounds.*`/`requests.csv` 但标记 `warmup=true`，不计入汇总统计 |
| `MAX_ATTEMPTS` | `5` | 策略 B 每个请求的最大尝试次数（含首次） |
| `POOL_MAX` | `100` | 共享 `@effect/sql-pg` 连接池 `maxConnections`；必须 `>= CONCURRENCY` |
| `INITIAL_STOCK` | `1` | 场景初始库存；默认「最后 1 件」 |
| `POSTGRES_IMAGE` | `postgres:16.13-alpine` | 一次性 Postgres 容器镜像 |
| `OUT_DIR` | `docs/adr/evidence/e3-inventory-concurrency/` | 证据输出目录 |

脚本对三个策略使用同一数据库、同一个共享连接池（`maxConnections=POOL_MAX`、`minConnections=0`、`idleTimeout=10 minutes`、`connectTimeout=10 seconds`、`applicationName=fox-mall-e3`），每轮开始前 `TRUNCATE orders, reservations` 并把 `inventory(sku-last-1)` 重置为 `available=INITIAL_STOCK, version=0`。

## 三个策略

- **A 悲观锁**：事务内 `SELECT available FROM inventory WHERE sku_id=$1 FOR UPDATE`；若 `available > 0` 则 `UPDATE inventory SET available = available - 1` 并插入 `orders`；否则返回 `sold_out`（无写入、提交释放锁）。
- **B 乐观版本号**：每个请求最多 `MAX_ATTEMPTS` 次尝试，每次尝试独立事务：读 `available, version`，若 `available <= 0` 立即 `sold_out`；否则执行 `UPDATE inventory SET available = available - 1, version = version + 1 WHERE sku_id=$1 AND version=$2 AND available > 0 RETURNING available`；返回 1 行则插入 `orders` 成功，返回 0 行计 1 次版本冲突并立即重试（无 sleep/退避），用完尝试次数则记为终止冲突 `conflict`。
- **C 唯一约束 + 预占**：事务内先 `INSERT INTO reservations (sku_id, request_id, status) VALUES ($1,$2,'active') ON CONFLICT DO NOTHING RETURNING sku_id`；表上有部分唯一索引 `UNIQUE (sku_id) WHERE status IN ('active','confirmed')`。插入 0 行即唯一冲突（终止 `conflict`）；插入成功则条件扣减 `available > 0`，扣减失败删除预占并返回 `sold_out`，成功则插入 `orders` 并把预占更新为 `confirmed`（同一事务提交）。

## 测量方法

- **真实并发**：每轮为 100 个请求各 fork 一个 fiber；每个 fiber 通过 `Ref` 计数并等待 `Deferred` 闸门，父 fiber 待全部 100 个 fiber 就绪后才释放闸门，请求随即同时开始。
- **延迟**：每个请求 fiber 内用 `performance.now()` 计时，从闸门释放（恢复执行）到请求完成（含连接池 checkout、SQL 执行、事务提交/回滚、策略 B 重试和策略 C 冲突返回）；不含闸门释放前的就绪等待。
- **百分位**：最近秩法（nearest-rank），升序排序后取 `index = ceil(p * n) - 1`。每轮 p95 基于 `n=CONCURRENCY`（100）个样本；汇总 p95 基于该策略全部测量样本（`n=ROUNDS*CONCURRENCY`，默认 1000）。warmup 样本单独记录、不进汇总。
- **样本量（默认）**：每策略 1000 个测量样本（10 轮 × 100），3 策略共 3000 个测量样本；另有每策略 100 个 warmup 样本（共 300 个）。
- **不变式（逐轮检查，warmup 与测量轮都检查）**：恰好 1 单成功；超卖订单数 `max(0, successes - INITIAL_STOCK) = 0`；`available >= 0` 且 `available + order_units = INITIAL_STOCK`；订单数/订单件数均等于成功数；策略 C 另需 `confirmed reservations = 1`、`active reservations = 0`、`available + confirmed reservations = INITIAL_STOCK`，A/B 不得有预占残留；`errors = 0`；`successes + sold_out + 终止冲突 + errors = CONCURRENCY`。任一不变式失败时 `bench` 仍写出证据但以非 0 退出。

## 输出文件

| 文件 | 内容 |
|---|---|
| `summary.json` | 参数、环境（OS/CPU/RAM、bun/node/docker、镜像 ID、Postgres 版本与 `max_connections`）、方法说明、每策略汇总、全部逐轮记录、`invariantFailures` |
| `summary.csv` / `summary.md` | 每策略汇总表（成功/超卖/冲突/p50/p95/p99/max/每轮 p95 范围/不变式） |
| `rounds.json` / `rounds.csv` | 每策略每轮记录（含 warmup 标记、成功/超卖/冲突/错误、p50/p95/p99/max、库存/订单/预占终态、violations） |
| `requests.csv` | 每个请求一行原始样本（策略、轮次、warmup、request_id、outcome、尝试次数、冲突数、延迟 ms） |
| `stdout.txt` | 该次运行完整原始 stdout |

## 容器清理

- 正常结束或抛错退出：`Effect.acquireRelease` 的 finalizer 会执行 `docker rm -f -v <容器 ID>`；testcontainers 的 Ryuk 容器在进程退出后自动清理自身。
- 若进程被强杀/中断：先 `docker ps` 找到本次创建的 `postgres:16.13-alpine` 随机端口容器（本实验不创建命名容器，也不触碰其他已有容器），再 `docker rm -f <容器 ID>`；必要时一并清理残留的 `testcontainers-ryuk-*`。不要删除 `fox-mall-e2-*`、`erp-*`、`fox-enterprise-*`、`refactor-pr1-*` 等非本实验容器。
- Windows + Docker Desktop 偶发新建连接被关闭（`ConnectionError: Connection closed during startup`）时，`bench` 会非 0 退出且不写半份证据；确认 Docker 正常后重跑 `bun run bench` 即可。
