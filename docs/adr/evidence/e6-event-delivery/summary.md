# E6 事件投递实验原始汇总（2026-12-24）

> 本文件由 `experiments/e6-event-delivery/src/bench.ts` 真实运行后生成；结构化原始数据见同目录 `raw.json`。表中为 3 轮实测的中位数（括号内为 3 轮的最小值–最大值）；三列分别为两种直接调用基线与 Outbox。

## 环境与运行

- 实测时间（UTC）：2026-12-24T07:51:00.563Z
- OS：win32 10.0.26300，Windows 11 Home，arch=x64
- CPU：12th Gen Intel(R) Core(TM) i5-12400F，逻辑核 12
- RAM：31.8 GiB
- Bun：1.4.5，Node（系统 PATH）：v26.15.1（Bun 进程内 process.version=v26.3.0），Docker version 29.1.2, build 890dcca
- Postgres 容器镜像：postgres:16.13-alpine（testcontainers，随机映射端口，连接串 127.0.0.1:<mapped>）
- 样本：每轮 1000 次业务操作；warmup 每场景 100 次；每场景实测 3 轮；每次运行重建表。
- 配置：业务写并发=8，dispatcher workers=4，claim batch=8，poll=5ms，drain poll=2ms，mock provider 延迟=2ms，退避基数=25ms（指数退避），最大尝试=3

## 测量方法

- 固定 20 槽故障计划（按样本序号 `index % 20`）：槽 0 为持续 provider 故障（前 3 次 `fail_before`）；槽 1 为首次业务写事务注入 DB 失败（`SimulatedDbFailure`，回滚）；槽 2–5 为 provider 首次 `fail_before`；槽 6–7 为 provider 首次已落副作用后返回超时（`fail_after`）；槽 8–19 为正常。
- `direct-in-tx`：订单 INSERT 与 provider 调用在同一 DB 事务，provider 失败在事务内朴素重试 1 次（无幂等键）；任一次最终失败或 DB 注入失败都会回滚事务。业务写失败不重试。
- `direct-after-commit`：订单先提交事务，再直接调用 provider（无幂等键，失败朴素重试 1 次）；业务写遇 DB 注入失败即返回失败、不重试、不调用 provider。
- `outbox`：订单与 outbox 在同一事务提交；DB 注入失败回滚后业务侧重试 1 次（故 1000 个事件全部提交）。dispatcher 在业务写开始前启动、与业务写并发运行，以 `FOR UPDATE SKIP LOCKED` 批量认领，失败按指数退避（25ms、50ms）排 next_attempt_at，超过 3 次进入 `dead_letter`（标记待人工）；业务写全部完成且 pending/processing 排空后，模拟 provider 恢复并 `redrive` 重新入队。投递带 `idempotency_key = event_id`，mock provider 用唯一索引原子去重（消费端按 event id 幂等）。
- 延迟：由数据库 `clock_timestamp()` 记录每条 outbox 插入时间 `created_at`（其业务事务内）与成功投递时间 `delivered_at`（provider 成功返回后更新），延迟 = `delivered_at - created_at`，包含剩余提交时间、轮询等待、退避、重试与待人工重放等待；使用真实时钟（Bun 运行时 live Clock），未使用 TestClock 压缩/推进时间。分位数为线性插值（等价 `percentile_cont`）。
- 全量幂等重放探针：主流程与 redrive 完成后，把全部 delivered 事件重置为 pending（保留 provider 侧幂等键）再全部重投一次，验证重复投递被消费端去重。

## 基线 vs Outbox

| 指标 | direct-in-tx | direct-after-commit | outbox |
|---|---:|---:|---:|
| 业务尝试数 | 1000 | 1000 | 1000 |
| 已提交订单数 | 900 | 950 | 1000 |
| 未提交订单数 | 100 | 50 | 0 |
| DB 写失败注入（首事务回滚） | 50 | 50 | 50 |
| 副作用行数（provider_effects） | 1050 | 1000 | 1000 |
| 有副作用的已提交订单数 | 900 | 900 | 1000 |
| 恰好一个副作用的订单数 | 800 | 800 | 1000 |
| 丢失事件数（已提交但无副作用） | 0 | 50 | 0 |
| 重复订单数（>1 副作用） | 100 | 100 | 0 |
| 重复副作用行数 | 100 | 100 | 0 |
| 孤儿订单数（有副作用无订单） | 50 | 0 | 0 |
| 孤儿副作用行数 | 50 | 0 | 0 |
| 不一致事件/订单数 | 150 | 150 | 0 |
| provider 调用总次数 | 1350 | 1300 | 1450 |
| 调用前失败（未产生副作用） | 300 | 300 | 350 |
| 副作用已产生但报超时 | 100 | 100 | 100 |
| 新副作用写入成功 | 950 | 900 | 900 |
| 幂等去重命中（deduped） | 0 | 0 | 100 |
| provider 副作用表总行数 | 1050 | 1000 | 1000 |

## Outbox 故障补偿 / 重放 / 幂等

| 指标 | outbox（3 轮中位数，括号为范围） |
|---|---:|
| 业务写完成后：outbox 行数 | 1000 |
| 业务写完成后：有订单无 outbox | 0 |
| 业务写完成后：有 outbox 无订单 | 0 |
| 业务写完成后：单订单多条 outbox | 0 |
| 首轮 drain 后 dead_letter（待人工/补偿） | 50 |
| 标记待人工复核（manualReviewParked） | 50 |
| 重放 re-drive 重新入队数 | 50 |
| 重放后成功送达数 | 50 |
| 最终 dead_letter 数 | 0 |
| 最终 delivered 状态数 | 1000 |
| 最终 attempt=1 的事件数 | 700 |
| 最终 attempt=2 的事件数 | 300 |
| 最终 attempt=3 的事件数（重放后 attempt 归零，故通常为 0） | - |
| attempt 日志：delivered | 1000 |
| attempt 日志：retry_scheduled | 400 |
| attempt 日志：dead_lettered | 50 |
| attempt 日志：redriven | 50 |
| re-drive 后 replay_count>0 的事件数（全量重放前） | 50 |
| 全量幂等重放：重放事件数 | 1000 |
| 全量幂等重放：provider 调用增量 | 1000 |
| 全量幂等重放：deduped 增量 | 1000 |
| 全量幂等重放：新增副作用行 | 0 |
| 全量幂等重放：去重后副作用总数 | 1000 |
| 全量幂等重放后丢失事件 | 0 |
| 全量幂等重放后重复副作用 | 0 |

## Outbox 延迟（从 outbox 插入到成功送达，ms）

| 分组 | 样本数 | p50 | p95 | max | mean |
|---|---:|---:|---:|---:|---:|
| 全部送达事件 | 1000 | 164.27 (161.47–178.93) | 860.53 (844.61–883.61) | 7409.23 (6848.23–7564.21) | 387.88 (383.92–392.73) |
| clean（首次即成功） | 600 | 128.95 (124.64–132.33) | 276.56 (273.64–366.53) | 560 (476.38–704.35) | 147.91 (143.76–151.70) |
| provider 首次失败后重试成功 | 200 | 273.66 (229.86–275.83) | 683 (550.04–733.68) | 918.62 (876.31–923.89) | 296.21 (294.41–311.27) |
| provider 超时（已产生副作用）后去重重试 | 100 | 277.46 (219.09–295.79) | 551.42 (509.46–633.64) | 880.84 (844.68–889.93) | 305.70 (298.55–318.27) |
| DB 写失败后业务重试成功 | 50 | 118.78 (112.57–123.34) | 282.49 (269.48–357.40) | 395.91 (332.84–568.18) | 142.27 (140.56–149.59) |
| 持续故障 → 待人工 → 重放恢复 | 50 | 4255.75 (3630.07–4292.31) | 7186.86 (6556.37–7330.14) | 7409.23 (6848.23–7564.21) | 4058.36 (3956.26–4070.45) |

## 每轮明细

- **baseline-in-tx**：第 1 轮：lost=0，duplicate=100，inconsistent=150；第 2 轮：lost=0，duplicate=100，inconsistent=150；第 3 轮：lost=0，duplicate=100，inconsistent=150
- **baseline-after-commit**：第 1 轮：lost=50，duplicate=100，inconsistent=150；第 2 轮：lost=50，duplicate=100，inconsistent=150；第 3 轮：lost=50，duplicate=100，inconsistent=150
- **outbox**：第 1 轮：lost=0，duplicate=0，inconsistent=0，p50=161.47ms，p95=844.61ms；第 2 轮：lost=0，duplicate=0，inconsistent=0，p50=164.27ms，p95=883.61ms；第 3 轮：lost=0，duplicate=0，inconsistent=0，p50=178.93ms，p95=860.53ms

## 原始文件

- `raw.json`：元数据、warmup、3 轮完整指标、聚合结果。
- `environment.txt`：机器与运行时版本纯文本记录。
- `delivery-log.txt`（如存在）：本次运行的 stdout/stderr。
