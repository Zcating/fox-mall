# E5 账本实验（复式记账 + 属性测试）

Phase 0 实验：用 TypeScript 实现复式账本核心，金额只用整数最小货币单位，佣金率用整数基点（bps，0–10000），用 fast-check 5.0.1 随机生成支付/退款操作序列，验证每笔交易借贷相等以及账户/订单级不变量。

结论见 `docs/adr/0006-ledger.md`；原始运行输出见 `docs/adr/evidence/e5-ledger/`。

## 模型

- 账户（`ACCOUNTS`）：`user_payment`（用户支付）、`platform_commission`（平台佣金）、`merchant_receivable`（商户应收）、`refund`（退款，贷方余额的抵减收入账户）。
- 金额：正整数，单位为最小货币单位（分）；所有金额与余额必须通过 `Number.isSafeInteger` 校验，金额存在 `number` 中但乘法/比例除法全部走 `BigInt`，不出现浮点金额运算。
- 配置：`createLedger({ commissionBps })`，`commissionBps` 为 `0..10000` 的整数；非法值返回 `InvalidCommissionBps`。
- 支付 `postPayment(ledger, orderId, amount)`：
  - `commissionOriginal = floor(amount * commissionBps / 10000)`（BigInt 计算）
  - `debit user_payment amount`
  - `credit platform_commission commissionOriginal`（为 0 时省略该分录）
  - `credit merchant_receivable amount - commissionOriginal`（为 0 时省略该分录）
- 退款 `postRefund(ledger, orderId, request)`，`request.mode` 为 `partial`（显式金额）/ `full` / `timeout`（超时退剩余可退金额）：
  - 先检查订单存在、剩余可退金额 `remaining = amountPaid - refunded > 0`，`partial` 金额必须为正安全整数且不超过 `remaining`，否则返回 `InvalidAmount` / `RefundExceedsRefundable` / `NothingToRefund`，账本不变。
  - 按累计退款比例向下取整冲回佣金：`cumulativeCommissionReversal = floor((refunded + refundAmount) * commissionOriginal / amountPaid)`，本次冲回 `commissionReversal = cumulativeCommissionReversal - commissionReversed`，商户侧冲回 `merchantReversal = refundAmount - commissionReversal`。
  - `debit platform_commission commissionReversal`（>0 时）
  - `debit merchant_receivable merchantReversal`（>0 时）
  - `credit refund refundAmount`
  - 因为按累计值取整，全额退款时佣金与商户应收一定被完全冲回，不会残留 1 分钱舍入尾巴。
- 过账唯一入口 `postTransaction` 强制：至少 2 条分录、账户/方向/金额合法、`sum(debit) === sum(credit)`（BigInt 求和）、余额不溢出；返回不可变的新账本，失败返回错误且不修改原账本。

## 属性测试

生成器（`src/scenario.ts`）：

- `commissionBps`: 整数 `0..10000`
- `orders`: 1–2 个订单；每单 `amount`: 整数 `1..1_000_000_000`（最小货币单位）
- 每单 0–5 个退款计划，随机为：
  - `partial_ratio`: 剩余可退金额的 `1..10000` bps（至少 1，至多全部）
  - `full`: 退剩余全部
  - `timeout`: 超时退剩余全部
- `probeOverRefund`: 布尔；为真时在每个订单退款计划后再尝试一笔超出可退金额 1 的退款（已退完则尝试退 1），要求被拒绝且账本不变。

运行参数：`numRuns = 100_000`，`seed = 20261224`，同步 `fc.assert(fc.property(...))`（fast-check 5.0.1 的 `assert` 返回 Promise，已 `await`）。

操作展开计数（`seed=20261224` 实测）：

- 100,000 个场景 → 148,428 个订单 → 至少 148,428 笔支付（每个订单一笔）。
- 实际成功过账交易 314,945 笔 = 支付 148,428 + 退款 166,517（部分 55,381 + 全额 55,355 + 超时 55,781）。
- 分录 939,161 条；成功交易 314,945 > 100,000。
- 被拒绝尝试 278,752 次 = 故意超额退款探针 74,959 + 已退完后继续退款计划 203,793。
- 总尝试 593,697 次 = 314,945 + 278,752。
- 每次运行对最终账本做全部不变量检查，共 2,535,403 次检查、0 失败。

检查的不变量（`src/invariants.ts`）：

- 交易级：`transaction_entries_valid`（>=2 条合法分录）、`transaction_debit_equals_credit`（每笔 `sum(debit)=sum(credit)`）、`transaction_id_sequential`
- 账本级：`balances_match_transactions`、`balances_are_safe_integers`、`global_net_balance_sum_zero`（全部账户净余额之和为 0）、`commission_plus_receivable_equals_unrefunded_payment`（贷方余额口径：平台佣金余额 + 商户应收余额 = 用户支付净额 − 退款余额）、`account_sign_norms`、`ledger_refunds_within_collected`、`accounts_match_order_aggregates`
- 订单级：`order_amounts_are_safe_integers`、`order_original_split_equals_paid`、`order_refund_within_collected`、`order_reversals_within_original`、`order_reversals_equal_refunded`、`order_commission_matches_rate`

## 失败反例测试

`src/verify.ts` 的 `[3/3] fault detection`：用同一生成器（`numRuns=100`、`seed=20261225`）取一笔账本，把最后一笔交易的最后一个贷方分录金额 `+1`，再用同一套不变量校验。fast-check 以返回 `false` 判失败并收缩，实测捕获：

- 抛出属性失败，收缩后的反例为 `{"commissionBps":0,"orders":[{"amount":1,"refunds":[]}],"probeOverRefund":false}`
- 观测到的违例：`transaction_debit_equals_credit`、`balances_match_transactions`

说明借贷不平会被属性测试真实抓到，不是装饰性断言。

## 环境（2026-12-24 实测）

- 机器：12th Gen Intel(R) Core(TM) i5-12400F（6 核 12 线程），Windows NT 10.0.26300.0，win32 x64
- Bun 1.4.5（`"packageManager": "bun@1.4.5"`），Node 兼容版本 26.3.0
- 依赖（`bun pm view <pkg> version` 当日 registry 实测，精确 pin、无 `^`/`~`）：
  - `fast-check@5.0.1`
  - `typescript@7.1.2`
  - `@types/bun@1.5.0`

## 安装与运行

```powershell
cd experiments/e5-ledger
bun install --frozen-lockfile
bun run typecheck
bun run verify
```

- 本目录是独立 bun 包，不在根 `package.json` 的 `workspaces` 中；根 `bun install` 不受影响，根 `bun.lock` 哈希保持不变（见 `docs/adr/evidence/e5-ledger/environment.txt`）。
- `experiments/**/node_modules` 已被根 `.gitignore` 忽略；`experiments/e5-ledger/bun.lock` 随实验提交以复现相同依赖版本。

## 实测结果（2026-12-24）

| 项目 | 实测值 |
|---|---|
| fast-check `numRuns` / `seed` | 100,000 / 20261224 |
| 成功过账交易 | 314,945 |
| 支付 / 退款 | 148,428 / 166,517 |
| 分录 | 939,161 |
| 被拒绝尝试 / 总尝试 | 278,752 / 593,697 |
| 不变量检查次数 / 失败 | 2,535,403 / 0 |
| 状态摘要 digest（两次一致） | `674fcf5482eb9113` |
| 属性运行耗时（两次） | 2421.0 ms / 1943.5 ms |
| 边界检查 | 164 项通过 |
| 结果 | PASS |

原始输出：`docs/adr/evidence/e5-ledger/`（`verify-run1.stdout.txt`、`verify-run2.stdout.txt`、stderr、`typecheck.*`、`environment.txt`、`registry-versions.txt`、`determinism.txt`、`commands.txt`）。两次运行的摘要除耗时外完全一致。

## 局限与未决

- 仅内存纯函数模型：没有 PostgreSQL 表结构/事务隔离/唯一约束/幂等键，没有真实渠道对账、拒付、多币种、税费、结算与提现。
- 退款按累计比例向下取整冲回佣金只是可配置占位策略；退款手续费由谁承担、佣金是否可退、超时退款政策等仍需 owner 在 `docs/choices-for-owner.md` 决定后替换策略函数。
- `commissionBps` 只支持整数基点；金额与余额受安全整数上限约束；跨币种/超大规模需改 `bigint` 金额。
- 属性测试只覆盖生成器分布内的操作组合，不替代数据库约束与真实集成测试。
