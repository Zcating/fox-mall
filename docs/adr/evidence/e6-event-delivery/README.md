# E6 事件投递实验：直接调用 vs Transactional Outbox

- 日期：2026-12-24
- 对应 ADR：`docs/adr/0007-event-delivery.md`
- 结论来源：本目录 `raw.json`（3 轮 × 1000 事件 + 每场景 100 事件 warmup，真实 `postgres:16.13-alpine` 容器）与 `summary.md`（由 bench 自动生成）。

## 环境前置

- Windows 10/11、Linux 或 macOS，可运行 Bun 与 Docker。
- Bun `1.4.5`（`package.json` 已设置 `"packageManager": "bun@1.4.5"`；根目录和实验目录都使用同一版本）。
- Docker 可用，且能拉取/运行 `postgres:16.13-alpine`；容器使用 testcontainers 随机映射端口，连接串固定写 `127.0.0.1:<mappedPort>`（避免 Windows 下 `localhost` 解析到 `::1` 导致 `ECONNRESET`）。不占用 7000/7030/9000/9020/9230 等固定端口。
- 运行测试需要系统 `node`（实测 `v26.15.1`）与 `vitest@5.1.2`（`@effect/vitest` 在 Node 上跑）。
- 版本已于 2026-12-24 用 `bun pm view <pkg> version` 复核并精确 pin 在 `experiments/e6-event-delivery/package.json`：`effect@4.2.2`、`@effect/sql-pg@4.2.2`、`@effect/platform-bun@4.2.2`、`@effect/platform-node@4.2.2`、`@effect/vitest@4.2.2`、`testcontainers@12.2.3`、`vitest@5.1.2`、`typescript@7.1.2`、`@types/bun@1.4.5`、`@types/node@26.6.12`。

## 安装

```powershell
cd experiments/e6-event-delivery
bun install --frozen-lockfile
```

该目录是独立 Bun 包，不在根 `workspaces` 里；根目录 `bun install` 不受影响，也不会把本实验的依赖带进根 `bun.lock`。

## 一键重跑

```powershell
cd experiments/e6-event-delivery
bun run bench
```

这一条命令会：

1. 用 testcontainers 启动一个随机端口的 `postgres:16.13-alpine` 容器，建表；
2. 对 `baseline-in-tx`、`baseline-after-commit`、`outbox` 三个场景各跑 1 轮 100 事件 warmup；
3. 每场景跑 3 轮、每轮 1000 次业务操作的真实基准（含故障注入、重试退避、待人工/重放、全量幂等重放）；
4. 退出作用域时停止并移除本次创建的容器；
5. 覆盖写本目录的 `raw.json`、`summary.md`、`environment.txt`。

其他校验命令：

```powershell
bun run test        # 3 个测试文件、7 个用例（含 TestClock 退避测试与真实 Postgres 集成测试）
bun run typecheck   # tsc --noEmit
```

## 输出文件

- `raw.json`：结构化原始输出。包含 `metadata`（日期、机器 OS/CPU/RAM、Bun/Node/Docker 版本、样本数、配置、故障计划、测量方法）、`warmup`、3 轮完整 `rounds`、跨轮 `aggregate`（median/min/max）。所有数字来自真实运行。
- `summary.md`：由 `src/bench.ts` 根据 `raw.json` 同次运行数据生成的中文汇总表（环境、方法、基线 vs Outbox、故障补偿/重放/幂等、延迟分位、每轮明细）。
- `environment.txt`：机器与运行时版本文本记录。
- `delivery-log.txt`：最近一次 `bun run bench` 的完整 stdout/stderr（由运行命令重定向保存）。

## 测试与布局

- 实验代码：`experiments/e6-event-delivery/src/`
  - `faults.ts` / `backoff.ts`：固定 20 槽故障计划、指数退避与 `dead_letter` 判定（纯函数）。
  - `schema.ts`：`orders`、`outbox`、`outbox_attempts`、`provider_effects`、`provider_calls` 表。
  - `provider.ts`：mock provider，通过**独立 PgClient 连接池**写入 `provider_effects` / `provider_calls`（模拟外部服务，不会随业务事务回滚）；支持 `fail_before`、`fail_after`（已落副作用后报超时）、可选 `idempotency_key` 原子去重。
  - `outbox.ts`：业务写 + outbox 同事务、`FOR UPDATE SKIP LOCKED` 批量认领、并发 dispatcher、重试退避、`dead_letter`、`redriveDeadLetters`、`replayAllDelivered`。
  - `baseline.ts`：`direct-in-tx` 与 `direct-after-commit` 两种直接调用基线。
  - `metrics.ts` / `scenarios.ts`：丢事件、重复副作用、孤儿副作用、一致性、延迟分位、故障补偿与重放统计。
  - `bench.ts`：容器生命周期、warmup/3 轮实测、聚合与证据文件写出。
- 测试：`experiments/e6-event-delivery/test/`
  - `backoff.test.ts`：纯函数退避 + `TestClock` 确定性推进（25/50/100ms → 25/75/175ms）。
  - `faults.test.ts`：故障计划分槽与注入规则。
  - `outbox.postgres.test.ts`：真实 Postgres 下 40 事件的小样本集成测试（Outbox 丢/重/孤儿均为 0、dead_letter→redrive、全量幂等重放；两个直接基线的丢失/重复/孤儿/不一致数字）。

## 说明与边界

- 延迟使用 live 真实时钟（数据库 `clock_timestamp()` 与 Bun 运行时 `Clock`），未用 `TestClock` 压缩；`TestClock` 仅用于退避单测。
- mock provider 每次调用固定 2ms 延迟；退避基数 25ms、最大尝试 3 次；dispatcher 4 workers、claim batch 8、poll 5ms。绝对延迟数值只对应此配置；结构性结论（丢失去重、重复、补偿）由故障计划和断言支撑。
- DB 失败注入是事务内 `SimulatedDbFailure` 触发回滚，不是真实断网/提交结果未知故障；provider 由独立连接池模拟外部服务，不是真实跨主机网络分区。相关风险与切换条件见 ADR-0007。
- 若进程被强杀导致 testcontainers 容器残留，先确认容器名/标签属于本实验（`docker ps --filter label=org.testcontainers=true`，容器镜像必须为 `postgres:16.13-alpine` 且由本次 `e6-event-delivery` 启动），只清理自己的容器；不要动其他服务的容器或固定端口。
