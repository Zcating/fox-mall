# E2 租户隔离实验（RLS vs 应用层 `tenant_id`）

独立 Bun 包，不加入根 workspace；只用于实测 ADR-0003 的两种租户隔离方案。所有依赖版本在 2026-12-24 用 `bun pm view <pkg> version` 复核并精确 pin（无 `^`/`~`）：

| 包 | 版本 |
|---|---|
| `effect` | 4.2.2 |
| `pg` | 8.23.1 |
| `@types/pg` | 8.23.1 |
| `@types/node` | 26.6.12 |
| `typescript` | 7.1.2 |
| Bun | 1.4.5（`packageManager`） |
| PostgreSQL 镜像 | `postgres:16.13-alpine` |

## 环境前置

- Windows 主机（PowerShell 或 git-bash）、Docker Desktop 可用（实测 Docker 29.1.2，daemon 已启动）。
- Bun 1.4.5（`packageManager` 固定；本机 bun 1.5 会自动切到 1.4.5）。
- 能访问本地 Docker daemon 并拉取/已有 `postgres:16.13-alpine` 镜像。
- 不需要预置端口：脚本用 `-p 127.0.0.1::5432` 随机映射端口，连接串统一用 `127.0.0.1:<mapped>`；不触碰既有容器或固定端口。
- 本轮验证环境：Windows 11 Home 10.0.26300 x64、12th Gen Intel Core i5-12400F（12 逻辑核）、31.83 GiB RAM、Bun 1.4.5、Node CLI v26.15.1（Bun 进程内 `process.version` 报 v26.3.0）、Docker 29.1.2、PostgreSQL 16.13。

## 安装

```powershell
cd experiments/e2-tenant-isolation
bun install --frozen-lockfile
```

本目录自带 `bun.lock` 用于复现；`node_modules` 已被根 `.gitignore` 忽略，不提交。根目录 `bun install` 不受影响。

## 一键重跑

```powershell
cd experiments/e2-tenant-isolation
bun run src/run.ts
```

等价于 `bun run start`。脚本自动完成：启动随机端口临时容器 → 建角色与两个数据库 → seed → 跑越权矩阵 → 跑遗漏 `where` 演示 → 跑查询基准 → 写证据 → `docker rm -f` 清理自己创建的容器（`finally` 中兜底）；不会触碰非本次创建的容器。也可显式指定参数：

```powershell
bun run src/run.ts --warmup=100 --samples=1000 --out=C:/path/to/out
```

默认 `--warmup=100 --samples=1000`，默认输出目录 `docs/adr/evidence/e2-tenant-isolation/`。运行失败或中途退出时 `finally` 仍会尝试删除容器；如进程被强杀，可用 `docker ps -a --filter label=fox-mall.e2.tenant-isolation=1` 找到并删除带该标签的实验容器。

类型检查（本目录）：

```powershell
bun run typecheck
```

## 实验结构

- 一个容器内两个数据库、相同 schema / 索引 / 数据（每库 20 万 `orders`：`tenant-a`、`tenant-b` 各 10 万；`customers` 各 1000）：
  - `e2_rls`：表 owner 为 `postgres`，`ENABLE` + `FORCE ROW LEVEL SECURITY`，`orders` 与 `customers` 均有策略 `tenant_id = current_setting('app.tenant_id', true)`（`USING` + `WITH CHECK`）。应用连接使用 `app_user`（`NOSUPERUSER NOBYPASSRLS`，非表 owner）。
  - `e2_app`：不启用 RLS；应用层用 Effect v4 `Context.Service`（`TenantId`）+ `Layer` 注入当前租户，仓储方法从上下文取 `tenant` 并拼 `WHERE tenant_id = $tenant`（`customers` join 同样双表过滤）。
- 两方案共用 `pg@8.23.1` Pool（基准 `max=10`）、同一 `OrdersService` 接口、同一 `ManagedRuntime` + 每请求 `TenantId` Layer、同一套 `Effect.tryPromise` 执行路径，避免驱动/运行时偏差。
- seed 方式：`INSERT ... SELECT FROM generate_series` 集合式写入；先建无主键/identity 的表，灌数后再加主键、identity、索引、`ANALYZE`、授权（仅 `e2_rls` 建 RLS 策略）。

## 越权矩阵

`src/attacks.ts` 定义 15 条越权/边界用例 + 1 条读取本租户对照，共 16 条；每条对两个方案各跑一次。每次尝试前后由 `postgres` 超级用户对目标行 `id in (1,2,100001,100002)` 和探针行（`id > 200000` 或 `order_no LIKE 'ATTACK-%'`）做快照 diff，随后恢复并校验两库 baseline 完全一致（200000 行、各租户 100000 行、金额和一致），避免用例之间互相污染。`foreign_rows_modified` 来自快照 diff 而不是只信 `RETURNING`。另有单独遗漏 `where` 演示：应用方案里一个忘了租户过滤的仓储方法 `listRecentWithoutTenantFilter(50)`，与同一 SQL 在 RLS 下的行为对比。

## 基准测量方法

- 样本：每个查询 × 每方案先 warmup 100 次，再测 1000 次（`3 × 2 × 1000 = 6000` 条原始样本，写入 `benchmark-samples.csv`；warmup 共 600 次不计入统计）。
- 查询（全在 `tenant-a`，参数用固定种子 20261224 预生成，两方案用完全相同的参数序列）：
  - `point_read_by_id`：按主键随机读 `tenant-a` 一条订单（`id` 取 1..100000）；RLS 为事务内 `SELECT ... WHERE id = $1`，应用方案为 `WHERE tenant_id = $1 AND id = $2`。
  - `list_page_20`：按 `id` 键集分页取 20 条，cursor 随机取 0..99979；RLS 为事务内 `WHERE id > $cursor ORDER BY id LIMIT 20`，应用方案为 `WHERE tenant_id = $1 AND id > $cursor ORDER BY id LIMIT 20`。
  - `aggregate_count_sum`：`count(*)` + `sum(amount_cents)`；RLS 为事务内全表聚合（策略过滤），应用方案为 `WHERE tenant_id = $1` 聚合。
- 计时：`performance.now()` 包住一次 `runtime.runPromise(...)`（含 Effect 上下文注入与 pg 往返）；两方案交替先后顺序（偶数轮 RLS 先、奇数轮应用先），同池 `max=10`。RLS 方案每次操作完整包含 `BEGIN` + `SELECT set_config('app.tenant_id', $1, true)` + 查询 + `COMMIT`（失败 `ROLLBACK`），即包含每事务 `SET LOCAL` 开销；应用方案为单条带 `tenant_id` 条件的查询。
- 统计：对每组 1000 个样本升序排序，percentile 用 nearest-rank（`index = ceil(p/100 * n) - 1`）；汇总表保留 4 位小数（ms），原始 CSV 保留 6 位小数。汇总前先校验两方案点读/列表/聚合结果一致。
- 说明：测量环境是 Windows + Docker Desktop 端口转发，单次往返延迟会体现在绝对值里；相对差异反映额外事务往返与策略过滤成本。

## 证据输出

写到 `docs/adr/evidence/e2-tenant-isolation/`：

- `run-manifest.json`：日期、环境（OS/CPU/RAM/Bun/Node/Docker）、Postgres 版本与镜像 ID、容器/端口/连接串、seed 各阶段耗时、两库 baseline、角色与 RLS 校验、矩阵/遗漏/基准摘要、清理结果。
- `run.log`：一键命令的完整文本输出。
- `privilege-matrix.json` / `privilege-matrix.csv`：16 条用例 × 两方案结果与原始证据字段。
- `omission-demo.json`：遗漏 `where` 方法对比。
- `benchmark-summary.json` / `benchmark-samples.csv`：p50/p95/p99/mean 与 6000 条原始耗时。

## 主要源码

- `src/database.ts`：Docker 随机端口容器、两库建库/seed/RLS 策略、角色校验、清理。
- `src/domain.ts`：`TenantId` / `OrdersService` 两个 `Context.Service`、数据类型与错误映射。
- `src/rls-scheme.ts`：RLS 方案（每事务 `SET LOCAL`、无应用层 `tenant_id` 过滤；另含 raw probe）。
- `src/app-scheme.ts`：应用层方案（`WHERE tenant_id`、`TenantId` 上下文；含 `OmissionService` 遗漏方法）。
- `src/scheme-runtime.ts`：`ManagedRuntime` + `Layer` 注入 `TenantId`。
- `src/attacks.ts`：16 条用例、快照 diff 与恢复、遗漏 `where` 演示。
- `src/benchmark.ts`：查询基准、校验、percentile 与 CSV。
- `src/run.ts`：入口编排、证据写入与容器清理。
