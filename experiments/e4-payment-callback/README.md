# E4 支付回调：幂等键 + outbox + 状态机

独立 Bun 包（不在根 `workspaces` 内），用 Effect v4（`effect@4.2.2`）与 `@effect/sql-pglite@4.2.2`（`@electric-sql/pglite@0.6.4`，进程内 PostgreSQL 兼容库）验证支付回调处理：

- 回调验签（HMAC-SHA256）在任何数据库写入之前完成；
- 幂等键：`event_id` 主键 + `idempotency_key` 唯一约束；重复回调返回 `duplicate` 幂等成功；同 key 不同 eventId 返回 `IdempotencyConflict`；
- 状态机：`initiated → created → paid → captured → refunded`。先到的合法后续事件进入 `buffered`，缺失事件到达时按阶段级联应用；迟到旧事件记为 `stale` 且不回退；
- 同一事务内：`captured` 写一条 capture 账本交易（3 条借贷分录，借贷平衡）+ 一条 `shipment.requested` outbox 事件；`refunded` 写一条平衡的冲正交易；
- Outbox relay：`Clock` 驱动到期判断与退避（1/2/4/8/15 分钟，封顶 15 分钟）；发货服务按 `payment_id` 唯一约束幂等去重；投递失败/ack 丢失均至少一次重投且不重复副作用；
- 所有业务时间来自 Effect `Clock`，测试使用 `effect/testing` 的 `TestClock`（`setTime` / `adjust`），没有 `Date.now()` 或真实 sleep。

## 目录结构

```text
experiments/e4-payment-callback/
  package.json               独立包，packageManager bun@1.4.5，依赖精确 pin
  bun.lock                   本实验复现用锁文件
  tsconfig.json / vitest.config.ts
  src/
    domain/payment.ts        状态机阶段、决策、Schema
    domain/ledger.ts         借贷分录与平衡
    domain/outbox.ts         outbox 负载 Schema、退避、幂等键
    errors.ts                Schema.TaggedError 领域错误
    db/Database.ts           PGlite layer + DDL
    repository/              PaymentRepository / LedgerRepository / OutboxRepository（Context.Service + Layer）
    service/                 SignatureVerifier / PaymentService / ShipmentProvider / OutboxRelay
    layers.ts                应用 Layer 组装（AppLive）
    scenarios.ts             5 个可复现场景（测试与证据脚本共用）
    evidence.ts              运行场景并输出 JSON/摘要
  test/payment-callback.test.ts   @effect/vitest it.effect 断言
```

## 环境（2026-12-24 实测）

- Windows 11 家庭中文版 10.0.26300（64 位）
- 12th Gen Intel Core i5-12400F，6 核 12 线程
- RAM 34,180,374,528 bytes（约 31.84 GiB）
- Bun 1.4.5；Node v26.15.1（vitest 运行）；Bun 内置 Node 兼容 v26.3.0；Docker 29.1.2（未使用容器）
- 依赖版本先用 `bun pm view` 核对，详见 `docs/adr/evidence/e4-payment-callback/versions.txt`

## 安装与运行

在 `experiments/e4-payment-callback` 目录执行（不触发根 workspace 安装）：

```powershell
bun install
bun run typecheck
bun run test
bun run src/evidence.ts ../../docs/adr/evidence/e4-payment-callback/evidence.json
```

- `bun run test`：vitest 5.1.2 + `@effect/vitest` 4.2.2 的 `it.effect`，共 6 个测试（4 个主场景 + ack 丢失重投 + 幂等键冲突），每次测试用独立内存 PGlite；默认超时在 `vitest.config.ts` 放宽到 180s。
- `bun run src/evidence.ts <out.json>`：用 `TestClock.layer()` 依次运行同一组场景函数，把完整结果写入 JSON（无 BOM）并打印摘要；参数可省略（只打印摘要）。
- 证据文件位于 `docs/adr/evidence/e4-payment-callback/`：`evidence.json`（原始结构化结果）、`evidence-run.txt`（脚本 stdout 摘要）、`vitest-output.txt`（原始测试输出）、`typecheck-output.txt`、`versions.txt`。

## 样本与场景

1. **重复回调**：`created`、`paid` 各发一次后，同一 `captured` 回调（同 eventId + idempotencyKey）用 `Effect.all(..., { concurrency: 100 })` 并发重放 100 次；随后 relay tick 一次。断言 1 次 applied、99 次 duplicate、`shipments=1`、`ledger_transactions=1`、`ledger_entries=3`、借贷各 10000 分（订单 10000 分，佣金 500 bps = 500 分）。
2. **乱序回调**：顺序 `refunded → captured → 重复 captured → paid → created → 旧 paid（新 eventId）→ 重复 captured`；断言前 4 个未来事件进入 buffered/duplicate，`created` 到达后一次事务内级联 `created→paid→captured→refunded`，最终 `refunded`；旧 paid 记 `stale_ignored`；账本 2 笔交易 6 条分录、借贷各 20000 分平衡；发货 1 条。
3. **坏签名**：5 次错误密钥签名 + 1 次篡改正文（保留原签名）= 6 次；全部 `InvalidSignature`，支付单仍 `initiated`、`updatedAt` 不变，回调/迁移/账本交易/分录/outbox/发货增量均为 0。
4. **provider 故障 30 分钟**：虚拟时间 t0 下单并推进到 captured，outbox 待投递；provider 在 `[t0, t0+30min)` 返回 `ProviderUnavailable`。按退避 `TestClock.adjust("1 minute") / "2 minutes" / "4 minutes" / "8 minutes" / "15 minutes"`（合计 30 分钟）逐次 tick：t0/t+1/t+3/t+7/t+15 分钟失败 5 次，t+30 分钟第 6 次投递成功；outbox 最终 `delivered`、attempts=6，发货 1 条，账本交易 1 笔且平衡。随后对同一事件再投递一次（模拟 at-least-once 重投），返回 `deduped: true`，发货仍 1 条、账本仍 1 笔。
5. **边界测试（vitest）**：outbox ack 丢失（首次写入发货后返回 `AckLost`，1 分钟后重投 `duplicate_ignored`，发货 1 条、attempts=2）；同一 idempotencyKey 不同 eventId 返回 `IdempotencyConflict` 且无 outbox/发货副作用。

## 实测结果摘要（详见 evidence.json）

| 场景 | 关键数字 |
|---|---|
| 重复回调 100 次（并发） | applied 1 / duplicate 99；发货 1；账本交易 1；分录 3；借 10000 = 贷 10000；outbox 1 条已投递 |
| 乱序回调 | 4 次 buffered、2 次 duplicate、1 次 cascade applied、1 次 stale_ignored；终态 refunded；迁移 4 条；发货 1；账本交易 2（借 20000 = 贷 20000，平衡） |
| 坏签名 | 6 次尝试全部拒绝；状态/更新时间未变；副作用计数前后均为 0 |
| provider 挂 30 分钟 | 虚拟时间推进 1800000 ms；失败 5 次后第 6 次投递成功（恰好 t+30min）；发货 1；账本交易 1；重复投递 deduped，无新增副作用 |

## 说明与边界

- 本实验默认按「平台收钱再分账」占位（`MERCHANT_OF_RECORD=platform`，见 `docs/choices-for-owner.md`）：账户为 `user_payment` / `merchant_receivable` / `platform_commission`；佣金 500 bps 仅是配置占位，不是最终商务决定。
- 仅覆盖全额 capture + 全额 refund；部分退款、拒付/chargeback、多租户隔离、真实渠道验签未在本实验范围。
- PGlite 仅为本机实验与确定性测试替身；生产应切换 PostgreSQL，并为 outbox relay 增加多 worker 认领（`FOR UPDATE SKIP LOCKED` 或租约）与归档策略。
