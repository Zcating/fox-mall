# ADR-0006 记账：整数最小货币单位的复式账本 + 应用层不变式

- 日期：2026-12-24
- 状态：建议采用（Phase 0 E5 实验结论）

## 问题

平台按「平台收钱再分账」（`MERCHANT_OF_RECORD=platform`）占位运行时，一次支付要把用户实付金额拆成平台佣金与商户应收，之后又可能发生全额、部分或超时退款并冲回这两部分。账本必须回答：

1. 每一笔交易是否资金守恒，任何分录写错、舍入丢分或漏冲回能否立刻被发现，而不是等到对账日？
2. 金额跨越支付、部分退款、累计舍入后，如何保证不出现浮点误差、不超退、不出现 1 分钱残差？
3. 在还没有产品定论的阶段（佣金率、退款政策、MoR 模式均见 `docs/choices-for-owner.md`），哪些规则应做成配置/策略，哪些必须由账本核心强制？
4. 约束放在应用层纯函数、数据库约束还是两者都要，才能既可用 10 万次以上随机操作实测，又能在 Phase 1 持久化后不被绕过？

## 候选

1. **单边流水 / 余额表**：每条业务只写一行金额或直接加减余额（支付记收入、退款记负数）。实现最省事，但没有任何局部方程能证明资金守恒；佣金/应收拆分错误、重复退款、漏冲回只能靠事后对账或人工检查，且余额字段可被任意路径改写。
2. **复式账本（每笔交易多分录、`sum(debit) = sum(credit)`）**：每笔支付至少 2 条分录，退款按比例冲回并记入退款账户；另有订单级状态记录已退、已冲回佣金/应收，支持累计取整。分录多、状态多，但每笔交易自带平衡证明，账户余额可从分录重算校验，适合属性测试。
3. **约束位置：仅应用层不变式 / 仅数据库约束或触发器 / 双层**：
   - 应用层纯函数（唯一过账入口 `postTransaction` + 每笔交易校验 + 订单/账本不变量）：与存储无关、可直接被 fast-check 大规模随机操作覆盖。缺点是绕过入口直接写库时不受保护。
   - 数据库约束/触发器（`CHECK`、延迟约束触发器、存储过程）：能挡住绕过应用层的写入，但表达「按累计退款比例取整」「跨多行账户净额守恒」较笨重，测试反馈慢，且换存储/内存模型时不可复用。
   - 双层：Phase 0 先建立应用层不变式并实测；Phase 1 落 PostgreSQL 时再以追加式交易表 + 延迟约束触发器/对账任务作为第二道防线。
4. **金额表示：浮点 / 十进制小数 / 整数最小货币单位**：浮点不能精确表示分，直接排除；十进制小数需额外舍入规则；整数最小货币单位（分）配合整数基点佣金率（bps，`0..10000`）与 `BigInt` 中间乘除，规则确定且可用 `Number.isSafeInteger` 守住边界。

## 实测数据

**环境与日期**（原始记录：`docs/adr/evidence/e5-ledger/environment.txt`、`registry-versions.txt`）

- 日期：2026-12-24；机器：12th Gen Intel(R) Core(TM) i5-12400F（6 核 12 线程），Windows NT 10.0.26300.0，win32 x64
- Bun 1.4.5（`packageManager: bun@1.4.5`），Node 兼容版本 26.3.0
- 依赖当日 `bun pm view <pkg> version` 实测并精确 pin：`fast-check@5.0.1`、`typescript@7.1.2`、`@types/bun@1.5.0`
- 实验目录为独立 bun 包，不在根 `workspaces`；根 `bun.lock` SHA-256 保持 `7DC184A25083E35743430565A79EB18CBB2BA769B2F5D0B407CF1CF4DD765D92` 不变

**命令**（完整列表：`docs/adr/evidence/e5-ledger/commands.txt`）

```powershell
cd experiments/e5-ledger
bun install --frozen-lockfile
bun run typecheck
bun run verify
```

**样本与测量方法**：`src/verify.ts` 使用 fast-check 5.0.1 的 `assert(property(...), { numRuns: 100000, seed: 20261224 })`，每个场景随机生成佣金率 `0..10000` bps、1–2 个订单（金额 `1..1_000_000_000` 分）、每单 0–5 个退款计划（部分比例 `1..10000` bps / 全额 / 超时）以及可选超额退款探针；同步执行一次性过账并检查账本/订单全部不变量。`propertyElapsedMs` 用 `performance.now()` 包住整次 `assert`（含 fast-check 生成与检查）。操作展开计数：100,000 个场景 → 148,428 个订单 → 至少 148,428 笔支付；实测成功过账 314,945 笔 > 100,000；另记录被拒绝尝试 278,752 次，总尝试 593,697 次。

**关键数字（两次独立运行，原始输出：`verify-run1.stdout.txt`、`verify-run2.stdout.txt`、`determinism.txt`）**

| 指标 | 实测值 |
|---|---|
| `numRuns` / `seed` | 100,000 / 20261224 |
| 场景数 / 订单数 | 100,000 / 148,428 |
| 成功过账交易 | 314,945（支付 148,428；退款 166,517 = 部分 55,381 + 全额 55,355 + 超时 55,781） |
| 分录数 | 939,161 |
| 被拒绝尝试 | 278,752（超额退款探针 74,959 + 已退完后继续退款计划 203,793） |
| 总尝试 | 593,697 |
| 不变量检查次数 / 失败 | 2,535,403 / 0 |
| `transaction_debit_equals_credit` 检查次数 | 314,945（每笔交易一次，全部通过） |
| 其余交易/订单/账本不变量 | 共 2,220,458 次检查，0 失败 |
| 属性运行耗时（run1 / run2） | 2421.0 ms / 1943.5 ms |
| 结果状态摘要 digest（两次一致） | `674fcf5482eb9113` |
| 边界检查（非法费率/金额、重复支付、超退、退完后继续退等） | 164 项通过 |
| `bun run typecheck` | 通过（stdout 为空，exit 0） |

通过输出摘要（摘自 `docs/adr/evidence/e5-ledger/verify-run2.stdout.txt`）：

```text
runtime: bun 1.4.5 | node 26.3.0 | win32 x64
property-engine: fast-check 5.0.1 | seed: 20261224 | numRuns: 100000
...
  acceptedTransactions: 314945
  entriesPosted: 939161
  rejectedAttempts: 278752
  totalAttempts: 593697
  invariantChecks: 2535403
  digest: 674fcf5482eb9113
  elapsedMs: 1943.5
  status: PASS
...
SUMMARY_JSON {"experiment":"e5-ledger","date":"2026-12-24","fastCheckVersion":"5.0.1","seed":20261224,"numRuns":100000,"scenarios":100000,"orders":148428,"acceptedTransactions":314945,"payments":148428,"refunds":166517,"partialRefunds":55381,"fullRefunds":55355,"timeoutRefunds":55781,"entriesPosted":939161,"rejectedAttempts":278752,"probeOverRefundRejections":74959,"totalAttempts":593697,"invariantChecks":2535403,"digest":"674fcf5482eb9113","propertyElapsedMs":1943.5,"boundaryChecks":164,"faultCaught":true,"faultUnbalancedReported":true,"faultObservedViolations":["transaction_debit_equals_credit","balances_match_transactions"],"status":"PASS"}
```

**不变量通过情况**：每笔交易 `sum(debit) = sum(credit)`（314,945 笔全过）；全局所有账户净余额之和为 0、平台佣金余额 + 商户应收余额 = 用户支付净额 − 退款余额、余额可由分录重算且全为安全整数、退款不超过已收/可退金额、佣金与应收冲回不超过原额且两者之和等于已退金额、金额全为安全整数，均为 100,000–148,428 次检查全过（逐项计数见 `verify-run2.stdout.txt` 的 `invariantCheckCounts`）。超额退款探针 74,959 次全部被拒绝（返回 `RefundExceedsRefundable` 或 `NothingToRefund`）且账本不变；已退完后继续退款计划 203,793 次全部被拒绝。

**失败反例实测**：`[3/3] fault detection` 用 `seed=20261225`、`numRuns=100` 对最后一笔交易的最后一个贷方分录金额 `+1`，属性校验返回失败并被 fast-check 收缩，观测到违例 `transaction_debit_equals_credit` 与 `balances_match_transactions`，收缩后反例为 `{"commissionBps":0,"orders":[{"amount":1,"refunds":[]}],"probeOverRefund":false}`。这证明借贷不平会被同一套属性断言真实捕获，而非恒真断言。

**证据文件**（`docs/adr/evidence/e5-ledger/`）：`environment.txt`、`registry-versions.txt`、`commands.txt`、`typecheck.stdout.txt`、`typecheck.stderr.txt`、`verify-run1.stdout.txt`、`verify-run1.stderr.txt`、`verify-run2.stdout.txt`、`verify-run2.stderr.txt`、`determinism.txt`；实验说明见 `experiments/e5-ledger/README.md`。

## 推荐

采用**候选 2 复式账本 + 应用层不变式（候选 3 的第一层）+ 整数最小货币单位/BigInt 中间计算（候选 4）**：

1. 账户固定为 `user_payment` / `platform_commission` / `merchant_receivable` / `refund`；每笔交易经唯一入口 `postTransaction` 校验：至少 2 条分录、金额为正安全整数、`sum(debit) = sum(credit)`、余额安全，失败不产生新状态。
2. 支付在过账时按 `commissionBps`（整数 `0..10000`，配置化）拆分佣金与商户应收；退款按累计已退比例向下取整冲回佣金/商户应收，保证累计冲回不超过原额且全额退款恰好清零，不出现 1 分钱尾巴。佣金率与退款政策全部走配置/策略函数，不写死产品决定。
3. 应用层保留订单级状态（已退、已冲回佣金/应收）与只追加交易记录，便于重算余额与对账；不变量检查器既可对单笔交易检查，也可对整本账重算检查。
4. Phase 0 以本实验的纯函数核心与 fast-check 属性测试为基线（`bun run verify` 可复现，固定 seed 与 digest）；Phase 1 落 PostgreSQL 时保留同一套应用层不变量，并叠加追加式交易表、唯一幂等键与延迟约束触发器/日结对账作为第二道防线，不把正确性只押在数据库约束或只押在应用层。

## 代价

- 复式账本比单边流水多出分录、账户余额与订单级累计状态，写入路径和测试代码量更大；不可变实现每次过账复制对象/数组，仅适合实验与核心模型，生产需改持久化事务。
- 当前只验证内存纯函数：没有数据库表结构、事务隔离、并发写入锁、幂等重放、Outbox、渠道对账、拒付/纠纷、多币种/汇率、税费、结算与提现；属性测试通过不代表这些集成正确。
- 退款按累计比例向下取整冲回佣金只是占位策略；若 owner 决定退款不退佣金、退款手续费由商户承担或超时退款特殊处理，需要替换策略并补测试。
- `commissionBps` 仅支持整数基点，金额与余额上限受 JS 安全整数约束（当前测试金额上限 `1_000_000_000` 分）；更大规模或高精度需把金额与余额改为 `bigint` 存储与序列化。
- 应用层不变式可被绕过过账入口的直接写库规避，必须等 Phase 1 的数据库约束/对账补上；fast-check 只覆盖生成器分布内的操作序列，不是形式化证明。

## 何时换

- **改账户模型（保留复式）**：owner 选定「商户直收」（Merchant MoR）或增加结算/提现/拒付/税费科目时，换账户表与分账/冲回策略，不复用当前四账户硬编码；仍保留每笔交易借贷平衡与应用层入口。
- **换金额表示**：需要多币种/汇率、超大金额、超过 `Number.MAX_SAFE_INTEGER` 的累计余额或小数费率时，把金额与余额从 `number` 换成 `bigint`（或带币种的整数类型），拒绝退回浮点或数据库 `float`。
- **改用外部账本/数据库强约束主导**：并发写入、审计或合规要求数据库层不可绕过，或需要专门账本引擎（如 TigerBeetle/事件溯源账本服务）时，把 `postTransaction` 的规则落到数据库延迟约束触发器/存储过程或外部复式引擎，本实验的 `checkLedgerInvariants` 与生成器保留为契约测试与迁移对照。
- **改退款/佣金策略**：owner 在 `docs/choices-for-owner.md` 对退款政策、手续费承担方、佣金率与舍入规则做出决定后，替换 `postRefund` 策略配置；若策略需要按分录/批次（lot）而非订单累计金额追踪，升级为批次级或事件溯源模型并重跑 100,000+ 随机操作验证。
- **退回单边流水**：只有在资金守恒、多方分账、退款冲回不再是核心要求（例如纯展示型原型或仅单方记账）时才考虑单边流水/余额表；只要平台仍代收并分账，不退回。

## 追加修订（2026-12-24，W4 / ADR-0009）

W4 在既有四账户与三类交易（`payment`/`refund`）之上扩展结算与提现闭环，仍保持复式账本与每笔交易借贷平衡：

1. **新账户**：`merchant_balance`（商户可用余额）、`merchant_payout`（已打款给商户的累计，平台视角支出科目）；纳入 `balancesFromEntries` 与全局守恒（`user_payment + platform_commission + merchant_receivable + merchant_balance + merchant_payout + refund = 0` 的带符号借贷净额），`merchant_balance`/`merchant_payout`/`platform_commission` 不得为正向净借方；`merchant_receivable` 允许为负（已结算后退款代表商户对平台欠款）。
2. **新交易种类与模板**：`ledger_transactions.kind` 新增 `settlement`、`withdrawal`，非订单类交易 `order_id`/`payment_id` 写空字符串，对账统计仅取 `kind IN ('payment','refund')`：
   - 结算确认：借 `merchant_receivable` / 贷 `merchant_balance`，幂等键 `settlement:<statementId>`。
   - 提现打款：借 `merchant_balance` / 贷 `merchant_payout`，幂等键 `withdrawal:<withdrawalId>`，mock 打款参考号 `MOCK-PAYOUT-<id>`。
3. **存量规则不变**：佣金率 `commissionBps`、退款按累计比例向下取整冲回佣金/应收、唯一过账入口 `postTransaction`、数据库延迟约束触发器（`sum(debit)=sum(credit)`）全部沿用；`Checkout` 支付与 `RefundService` 退款模板不改账户。已结算后发生退款仍只冲回 `merchant_receivable`，不自动扣减 `merchant_balance`、不自动冻结提现；后续结算按「`merchant_receivable` 账本净额 − pending 结算单合计」计算，≤0 不建单并留待未来应收抵消。
4. **代码位置**：`packages/effect-ts/src/domain/ledger.ts`、`domain/finance.ts`、`infra/finance.ts`；完整口径与边界见 `docs/adr/0009-closed-loop.md`。真实支付渠道/商户直收上线时按上文「何时换」重评账户模型。
