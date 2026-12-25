# CI 提速调查报告（ci-speed）

日期：2026-12-25
仓库：`Zcating/fox-mall`
基线：`main` `ae2b9a7e`（本任务开始时 `origin/main`）
最终实现：并行拆分门禁 + 验收分组分片 + 验收 Postgres 就绪探测修复 + 分组覆盖守护；全部原始数据见本目录。

## 0. 结论摘要

- 基线（GitHub Actions 成功 run，n=8）：wall 中位 **152s**（最大 341s），job 中位 **142.5s**（最大 155s），`bun run ci` 中位 131.5s；其中 `test` 中位 39.33s、`acceptance` 中位 80.81s。仅 main 推送 run（n=4）wall 中位 154.5s、job 中位 146s。
- 最终方案（修复后 3 次独立成功 run，n=3）：wall 中位 **66s**（最大 79s，最小 56s），最长 job 中位 **57s**（最大 73s，最小 48s）。
  - 相对基线中位：wall **2.30x**，最长 job **2.50x**；最好样本 2.71x / 2.97x，最差样本（66s vs 79s）仍 1.92x / 1.95x。
- **「提速 100 倍」的诚实判断**：按基线 wall 152s 折算，100 倍要求整个 run ≤ **1.52s**（job ≤ 1.43s）。在 GitHub-hosted Actions 上**不可能**：仅排队+启动+checkout+setup-bun+install+verify:openapi 的空载下限方案（`exp/ci-floor`）实测 wall 15–28s / job 9–19s，其中 queue 中位 6–8s 单项就超过 1.52s。即使把所有测试和验收全部砍掉，壁钟上限也只有约 **10x**（152/15）；保留全部门禁时的现实天花板在 2.3x–3x 量级（本方案 2.30x 中位；可选进一步改造估计 ~3x，未落地验证）。
- 门禁未变弱：原 `verify:openapi`、`typecheck`（5 个包 + e2e）、`lint`、`build:web`、`test`（effect-ts 12 文件 vitest + 4 个 web 包 bun test）、`acceptance`（8 个脚本）全部执行，任一失败 CI 仍为红；新增分组覆盖校验防止新验收脚本被漏跑。未改业务逻辑/OpenAPI/`dev`/`e2e` 脚本。
- 发现并修复一个被并行放大的真实竞态：`postgres:16.13-alpine` 初始化期间 `pg_isready -U postgres`（默认 unix socket）会提前 healthy，并发负载下 seed 抢在最终 TCP 实例就绪前连接，出现 `PgConnection: Connection closed during startup` / `ECONNRESET`。修复为 `pg_isready -U postgres -h 127.0.0.1 -p 5432` 后 3/3 全绿（见 §4）。
- 本地验证：`bun run verify:openapi` exit 0（1.74s），`bun run ci` exit 0（160.76s，本地负载 47%→65%），8 个验收脚本全部通过，见 `local-verify/`（本地数据仅证明本地全绿，不与 GH 数据混算）。

## 1. 基线数据

### 1.1 GitHub Actions（决策主依据）

- 统计位置：`baseline/gh/summary.md`、`baseline/gh/runs.json`；8 次成功 run 的原始日志、jobs/timing JSON：`baseline/gh/run-<id>*.txt|json`；生成脚本 `baseline/gh/parse-gh-runs.ts`。
- run id 列表：`51631014558`（main `ae2b9a7e`，wall 164s）、`51624630332`、`51616269338`、`51609211991`、`51630342965`、`51630286583`、`51585002163`（该次 PR 排队 200s，wall 341s 离群）、`51560107543`。
- 指标中位/最大/最小（n=8）：
  - wall 152 / 341 / 125；queue 8 / 200 / 6；job 142.5 / 155 / 117；`bun run ci` step 131.5 / 142 / 100。
  - `typecheck` 4.45 / 6.15 / 3.4；`lint` 0.08 / 0.1 / 0.06；`build:web` 1.58 / 2.22 / 1.26。
  - `test` 39.33 / 44.97 / 26.66；effect-ts vitest 自报 39.02 / 44.55 / 26.28。
  - `acceptance` 80.81 / 90.61 / 63.16（n=7；早期 run 只有 7 脚本）。
  - 验收逐脚本中位：seed-accounts 8.17（n=3）、inventory-concurrency 4.84、cross-tenant-isolation 3.59、payment-callback 3.30、ledger-property 39.34、refund-consistency 9.93、config-behavior 8.59、closed-loop 9.20。
- 关键事实：单 job 串行（checkout→setup-bun→install→verify:openapi→`bun run ci`）；`bun run ci` 内 `typecheck && lint && build:web && test && acceptance` 全部用 `&&` 串行；runner 性能波动明显（`test` 26.66–44.97s、ledger 27.02–44.20s，约 ±30%）。
- 门禁/并行约束/故障注入分析：`baseline/gates-inventory.md`。

### 1.2 本地基线（仅参考，高负载噪声大）

- 位置：`baseline/local/timed-runs.json` 与各 `.stdout/.stderr.txt`。
- 测量时本机 CPU 接近打满（Docker backend、微信、其它仓 e2e 抢占，i5-12400F 6C/12T、32GB、Win11）。数据：install 0.51s、verify:openapi 20.79s、typecheck 27.84s、lint 1.4s、build:web 21.10s、test 87.11s、acceptance 329.09s（seed 80s、inventory 88s、ledger 58s 等）。
- 该组数据受负载污染严重（例如同一机器低负载时 verify:openapi 仅 1.74s、`bun run ci` 160.76s），因此**不作为方案决策依据**；仅保留说明本地环境波动和 harness 分阶段观测。基线 harness/run-all 的临时插桩已回滚。

## 2. 实验方案与实测（真实 GitHub Actions）

实验分支均以 `feat/ci-speed`/`ae2b9a7e` 为基，在各自分支的 `ci.yml` 临时加入 `exp/**` push 触发，每方案 3 个 commit（首轮 + 2 个空提交）或 rerun，全部跑真实 Actions；**未在实验分支建 PR**。汇总脚本：`experiments/summarize.ts` → `experiments/aggregate.json`、`experiments/summary.md`；采集脚本 `experiments/collect-run.ts`；各方案原始 run 在 `experiments/<variant>/`（`run-<id>.txt`、`jobs.json`、`timing.json`、`run.json`、`runs.json`、`summary.md`）。

说明：`collect-run.ts` 的 `phases` 字段只对单 job 方案有意义；并行/最终方案一律以 jobs API 的逐步耗时为准（`summarize.ts` 已排除多 job 的整段日志切分）。

| 方案 | 有效 run/总 run | wall 中位/最大/最小(s) | 最长 job 中位/最大/最小(s) | 相对基线 wall / job | 覆盖与代价 |
| --- | ---: | ---: | ---: | ---: | --- |
| 基线（main 全部门禁，1 job） | 8/8 | 152 / 341 / 125 | 142.5 / 155 / 117 | 1.00x / 1.00x | 全部门禁；单 job 串行 |
| `exp/ci-cache`（bun 缓存+全量单 job） | 3/3 | 159 / 164 / 150 | 151 / 155 / 142 | 0.96x / 0.94x | 全部门禁；首次 save 5s、warm restore 0–1s，install 仍 3–4s；基本无收益 |
| `exp/ci-shared-pg`（外部 Postgres 单 job） | 3/3 | 119 / 143 / 119 | 113 / 136 / 112 | 1.28x / 1.26x | 门禁数量不变；8 脚本串行共享一个外部库；acceptance 阶段中位 56.47s（基线 80.81s）、`ledger-property` 25.17s（基线 39.34s）；仍单 job 串行；DB 状态跨脚本复用（依赖 seed 幂等与脚本顺序，`config-behavior` 会改平台配置后恢复），长期风险需 owner 评估 |
| `exp/ci-parallel`（并行 job + 验收 4 分片） | 2/3（首轮 attempt1 失败，attempt2 重跑成功；汇总 wall 仅计 clean attempt1） | 62.5 / 63 / 62 | 54 / 54 / 54 | 2.43x / 2.64x | 全部门禁、脚本独立容器；暴露并促成 §4 的 Postgres 就绪竞态修复；使用旧分组名 |
| `exp/ci-split-gates`（quick/full 拆分） | 3/3 | 27 / 48 / 23 | 20 / 30 / 17（quick） | 5.63x / 7.13x | **PR 门禁变弱**：quick 仅 verify:openapi/typecheck/lint/build:web/web bun test，`effect-ts` 12 文件 vitest 与 8 个验收脚本仅在 main/schedule 的 full job 跑；分支实验数据，未采纳 |
| `exp/ci-floor`（基础设施下限） | 3/3 | 26 / 28 / 15 | 17 / 19 / 9 | 5.85x / 8.38x | 仅 checkout/setup-bun/install/verify:openapi，无测试/验收；用于衡量 GH-hosted 启动与安装下限（最好 15s wall / 9s job） |
| **最终方案**（并行 job+分片+守护+harness 修复） | 3/3 | **66 / 79 / 56** | **57 / 73 / 48** | **2.30x / 2.50x** | 全部门禁与脚本；6 个 job；计算分钟约 1.7x（中位 job 合计 240s vs 基线 142.5s，用并发换墙钟）；见 §3 |

实验分支清理状态：`exp/ci-cache`、`exp/ci-parallel`、`exp/ci-shared-pg`、`exp/ci-split-gates`、`exp/ci-floor` 及 8 个 `exp/fault-*` 分支均已删除本地与远端；测试证据已按 run id 归档，run 历史仍可在 GitHub Actions 查询。

## 3. 最终方案

### 3.1 改动文件

- `.github/workflows/ci.yml`
  - 触发器保持：`push` 到 `main`、`feat/**`；`pull_request`。移除了实验用的 `exp/**`。
  - `verify` job：checkout → setup-bun 1.4.5 → `bun install --frozen-lockfile` → `bun run verify:openapi` → `bun run typecheck` → `bun run lint` → `bun run build:web`。
  - `test` job：checkout → setup-bun → install → `bun run test`。
  - `acceptance` job：`strategy.fail-fast: false`，matrix `group` 4 个：`accounts-config`（seed-accounts、config-behavior）、`refund-closed-loop`（refund-consistency、closed-loop）、`inventory-isolation-payment`（inventory-concurrency、cross-tenant-isolation、payment-callback）、`ledger`（ledger-property）；每 job checkout → setup-bun → install → `bun run acceptance --group ${{ matrix.group }}`。
  - 每个 job `timeout-minutes: 25`；6 个 job 均独立 runner、独立 checkout，互不共享工作区文件（`verify:openapi` 不再与其它 gate 并发写同一工作区）。
- `scripts/acceptance/run-all.ts`
  - 新增 `scriptGroups` 定义与 `--group <name>` 选择；`assertGroupsPartitionScripts()` 强制 8 个脚本必须**恰好一次**被分到某个组：未分组、未知脚本、重复分配都会抛错使 CI 失败，防止新增验收脚本被静默漏跑；保留原有无参数全跑/按脚本名选择与证据归档逻辑。
- `scripts/acceptance/support/harness.ts`
  - Docker Postgres 健康检查由 `pg_isready -U postgres` 改为 `pg_isready -U postgres -h 127.0.0.1 -p 5432`，强制等待最终 TCP 实例就绪（详见 §4）。该文件仅被 8 个 acceptance 脚本引用（`git grep` 验证），不影响 `dev`/`e2e`。

未改动：任何业务代码、OpenAPI 生成物、`package.json`、`bun.lock`、`dev`/`e2e` 脚本、`compose.yaml`。

### 3.2 最终方案 3 次成功 run（修复后，顺序执行无并发污染）

| run | commit | wall(s) | queue(s) | 最长 job(s) | 结论 |
| --- | --- | ---: | ---: | ---: | --- |
| 51705738119 | `560d99ac` | 66 | 6 | 57 | success |
| 51705919645 | `a0b9ef14` | 79 | 6 | 73 | success |
| 51706238433 | `6156c5d6` | 56 | 7 | 48 | success |
| 中位 / 最大 / 最小 | — | 66 / 79 / 56 | 6 / 7 / 6 | 57 / 73 / 48 | 3/3 success |

补充：修复前同拓扑还有一次成功 run `51705073504`（commit `ce806a8f`，60s wall / 52s job）和一次失败 run `51705231141`（commit `7f5d9d68`，58s wall，因 harness 竞态失败）；`experiments/final-failed/` 保留原始日志。最终统计只使用修复后的 3 次，避免混入已知缺陷版本。

各 job 时长（3 次成功 run 的中位/最大/最小）与关键步骤：

| job | job 时长(s) | 关键步骤中位/最大/最小(s) |
| --- | ---: | --- |
| verify | 22 / 41 / 15 | verify:openapi 2/4/2；typecheck 4/6/4；lint 0/0/0；build:web 2/2/2；install 3/23/3 |
| test | 49 / 73 / 48 | `bun run test` 39/41/38 |
| acceptance (accounts-config) | 40 / 52 / 40 | `bun run acceptance --group accounts-config` 22/31/21 |
| acceptance (refund-closed-loop) | 42 / 58 / 39 | 28/32/26 |
| acceptance (inventory-isolation-payment) | 33 / 36 / 31 | 19/22/16 |
| acceptance (ledger) | 54 / 57 / 44 | 35/46/33 |

观察：多数 run 的最长 job 是 `acceptance (ledger)`（中位 54s，`ledger-property` 单脚本 35s 中位 + 独立 Postgres 容器冷启/迁移/seed/应用启动）与 `test`（中位 49s，effect-ts vitest 为绝对主体）；`verify` 带 install/typecheck/lint/build 仍只有 22s 中位。queue 稳定 6–7s。

### 3.3 原始证据路径

- 基线 GH：`baseline/gh/`；基线本地：`baseline/local/`；约束与故障注入建议：`baseline/gates-inventory.md`。
- 实验：`experiments/{cache,parallel,shared-pg,split-gates,floor}/`（每个含 3 个 run 的 raw log/jobs/timing/run.json + runs.json + summary.md）；修复前成功/失败 run：`experiments/final-failed/`；最终 3 次：`experiments/final/`；聚合表：`experiments/summary.md`、`experiments/aggregate.json`。
- 故障注入：`fault-injection/`（`faults.json`、`summary.md`、8 个目录各含 full log、failed log、jobs/timing/run.json、signature）。
- 本地验证：`local-verify/`（`timing.json`、`verify-openapi.*`、`ci.stdout/stderr`）。
- 脚本：`baseline/gh/parse-gh-runs.ts`、`experiments/collect-run.ts`、`experiments/summarize.ts`、`fault-injection/collect-faults.ts`。

## 4. 并行可靠性问题与修复（重要）

- 现象：`exp/ci-parallel` 首轮 run `51703419683` 的 `acceptance (seed-accounts config-behavior)`（旧分组名）失败：`Error: seed failed (1): PgConnection: Connection closed during startup`；重跑 attempt 2 通过。采用最终拓扑后，修复前 run `51705231141` 的 `acceptance (accounts-config)` 同样在 `startStack()` 的 `seed` 步骤失败，`seed-accounts` 与 `config-behavior` 均报 `ECONNRESET` / `Connection closed during startup`，其余 5 个 job 全绿。
- 根因：官方 `postgres:16.13-alpine` 入口脚本在 initdb 阶段启动临时实例，仅监听 Unix socket（`listen_addresses=''`），初始化完成后停掉临时实例再启动最终 TCP 实例。原健康检查 `pg_isready -U postgres` 默认走本地 socket，在临时实例阶段就会返回接受连接，Docker 提前标记 `healthy`；harness 随即用 `127.0.0.1:<映射端口>` 跑 seed，此时 TCP 端口尚未由最终实例提供，命中初始化重启窗口 → `ECONNRESET`/连接被关闭。并行 job 同时冷启动/拉镜像拉长了初始化窗口，把原本偶发的竞态显著放大。
- 修复：`--health-cmd "pg_isready -U postgres -h 127.0.0.1 -p 5432"`，让健康检查在容器内走 TCP，只在最终实例监听后变 healthy。本地验证：容器日志显示临时实例 ready（仅 unix socket）→ `PostgreSQL init process complete` → 最终实例 `listening on IPv4 address "0.0.0.0"`，同时 `Test-NetConnection` 端口可达；随后本地 `bun run acceptance --group accounts-config` 通过（exit 0），修复后最终方案在 GH 连续 3/3 成功。
- 影响范围：只改验收 harness 的就绪等待语义，不改任何断言、业务行为或本地 `dev`/`e2e`。`exp/*` 实验分支当时基于修复前 harness，只有最终交付包含该修复。

## 5. 故障注入实测（最终 workflow）

方法：从最终实现 commit（`6156c5d6`）建 8 个临时 `exp/fault-*` 分支，每个分支仅加 `exp/**` 触发（在工作流文件中）并注入单一故障，推送到真实 GitHub Actions；收集每个 run 的原始日志/jobs/timing 后删除分支（本地+远端）。每个注入的目标 job/步骤全部按预期失败（`targetHit=true`，8/8），共 8 个 run 全部 `failure`。

| 注入 | 临时分支 commit | run | 目标 job / 步骤 | 其他失败 job | 关键失败签名 | wall(s) |
| --- | --- | ---: | --- | --- | --- | ---: |
| OpenAPI 漂移（改 `docs/openapi.json` 版本） | `764ad47f` | 51706971039 | verify / Run bun run verify:openapi | 无 | `git diff` 显示 `-"openapi": "3.1.1" / +"openapi": "3.1.0"`；`verify:openapi` exit 1 | 66 |
| 类型错误（`ledger.ts` 加 `: string`） | `2e269e4a` | 51706980672 | verify / Run bun run typecheck | 无 | `src/domain/ledger.ts(90,9): error TS2322: Type 'number' is not assignable to type 'string'` | 70 |
| lint 显式 any（`format.ts` 加 `export const lintProbe: any = 1`） | `39c46b1b` | 51706991209 | verify / Run bun run lint | 无 | `packages/web-core/src/lib/format.ts:1:25: Unexpected \`any\`. Specify a different type.`；`Found 18 warnings and 1 error` | 63 |
| build:web CSS 错误（`styles.css` 加未闭合 `body {`） | `9ebd1827` | 51707001500 | verify / Run bun run build:web | 无 | `CssSyntaxError: Missing closing } at body`；`Build failed` | 79 |
| effect-ts 单测失败（`ledger.ts` 佣金分母 `10000`→`1000`） | `5088cbc0` | 51707013678 | test / Run bun run test | ledger、accounts-config、inventory-isolation-payment、refund-closed-loop（同一佣金缺陷连带验收） | vitest `AssertionError: expected 5000 to equal 500`、`expected 10000 to equal 1000`，多文件失败 | 175 |
| web 单测失败（`format.ts` CNY 符号 `¥`→`$`） | `6517b189` | 51707022941 | test / Run bun run test | 无 | `@fox-mall/web-core test: Expected: "¥0.00" / Received: "$0.00"`；effect-ts vitest 仍 72 passed | 107 |
| acceptance seed 断言（`seed.ts` 测试商户名→`测试商户X`） | `8ac7f6cc` | 51707032724 | acceptance (accounts-config) / Run bun run acceptance --group accounts-config | 无 | `Error: assertion failed: test merchant name`；seed-accounts exit=1；同组 config-behavior exit=0 | 111 |
| acceptance inventory 断言（`catalog.ts` 预留不回写 available） | `dd4c328a` | 51707043134 | acceptance (inventory-isolation-payment) / Run bun run acceptance --group inventory-isolation-payment | test、accounts-config、refund-closed-loop、ledger（库存缺陷连带单测与其余验收） | vitest 7 failed（`PersistenceError`）；验收 `checkout: expected HTTP 200 got 500 ... persistence failure` | 109 |

说明：
- 6 个故障只命中目标 job（证明 `verify` 各步骤、`test` 的 web 单测、`acceptance (accounts-config)` 独立生效）；2 个业务逻辑故障按门禁清单预期联动多个 job（effect-ts 佣金与库存语义被单元测试和多组验收共同覆盖），目标 job/步骤均确认失败。
- 8 个故障 run 并发推送导致排队与耗时偏高（wall 63–175s），**不能作为性能样本**；性能统计只使用 §3.2 的顺序 run。
- 故障分支与注入均已清除：最终 `main` 不包含任何注入改动；原始日志见 `fault-injection/<name>/run-<id>-*.txt|json`，签名提炼见同目录 `*-signature.txt`。

## 6. 本地验证记录

- `bun run verify:openapi`：exit 0，1.74s（stdout 输出 `wrote docs/openapi.json (103 paths, openapi 3.1.0)` + `openapi-typescript` 生成）。
- `bun run ci`：exit 0，160.76s（loadBefore 47%、verify 后 57%、ci 后 65%；i5-12400F/32GB/Windows Docker）。stdout 显示 typecheck/lint/build:web、effect-ts vitest 12 文件全过（Duration 31.69s）、8 个验收脚本依次全过 `allPassed=true`。
- 运行产生的 `docs/adr/evidence/phase1/*` 与 `docs/adr/evidence/closed-loop-backend/closed-loop.json` 改动已回滚；本地 Docker `fox-mall-acc-*` 容器已清理（0 残留）。
- 本地 `bun run dev` / `bun run e2e:blackbox` 未改动、未作为门禁；harness 仅被 8 个 acceptance 脚本引用，`verify:openapi`/`typecheck`/`lint`/`build`/`test` 也用同一本地 run 覆盖。本地基线（高负载）数据与本次低负载数据差异仅作为环境噪声说明，不参与加速比计算。

## 7. 「100 倍」换算、理论下限与每档代价

基线中位 wall 152s / job 142.5s：

| 口径 | 100 倍目标 | 可行性 |
| --- | ---: | --- |
| wall（run 全流程） | 152 / 100 = **1.52s** | 不可能：`exp/ci-floor` 仅做启动+安装+verify:openapi 的实测最小 wall=15s（中位 26s），queue 中位 6–8s 已单独超过 1.52s |
| job（单 job 最长墙钟） | 142.5 / 100 = **1.43s** | 不可能：floor job 最小 9s（中位 17s）；任何需要 GitHub-hosted runner 分配、checkout、`bun install` 的流程都远超 1.43s |
| 仅基础设施下限（无测试/验收） | — | wall 15–28s，job 9–19s（`exp/ci-floor`，3/3 成功）；相对基线上限约 10x wall / 15.8x job，仍远低于 100x |
| 保留全部门禁的现实可达区间 | — | 本方案 2.30x 中位 wall（66s）/ 2.50x 中位 job（57s）；最好样本 2.71x / 2.97x；进一步改造估计 2.8–3.4x（见 §8），无法达到 10x 量级：仅 `test`（effect-ts vitest 39s）与 `acceptance ledger`（35s）的 CPU/容器工作量就是秒级下限 |

各档覆盖与代价（按实测或实测外推）：

| 档位 | 覆盖 | 实测效果 | 代价/风险 | 结论 |
| --- | --- | --- | --- | --- |
| 0 基线 | 全部门禁 | wall 152s / job 142.5s | 1 job | 对照 |
| 1 缓存（ci-cache） | 全部门禁 | wall 159s（0.96x） | 缓存 48MB、首次 save 5s；对 install 3–4s 几乎无效 | 不采用 |
| 2 共享外部 PG（ci-shared-pg） | 全部门禁语义、8 脚本串行共享 DB | wall 119s（1.28x）；acceptance 56.5s vs 80.8s | 仍单 job 串行；脚本间 DB 状态复用（依赖 seed 幂等、顺序、全局配置恢复）长期维护风险 | 数据保留；不单独采用 |
| 3 最终并行+分片+守护+harness 修复 | 全部门禁、脚本独立 PG 容器 | wall 66s（2.30x）/ job 57s（2.50x），3/3 | 6 个 job、计算分钟约 1.7x；GH-hosted 免费额度内；多 job 排队在高并发下可能高 1–2s | **已落地推荐** |
| 4 可选进一步（未落地） | 全部门禁 | 估计 ~45–55s（~2.8–3.4x）：基于 shared-pg 的 acceptance 实测 54–65s + 拆分 effect-ts vitest（最长文件 closedLoopFinance 基线 31s） | 需引入每分片外部 PG（同分片多脚本共享状态）与 vitest 分片/文件拆分 job；复杂度和风险上升，需 owner 决定 | 待 owner 决定 |
| 5 PR quick/full 拆分（ci-split-gates） | **PR 丢失** effect-ts 12 文件 vitest 与 8 个验收脚本；仅 main/schedule 全量 | PR quick wall 中位 27s（5.6x）/ job 20s（7.1x） | 门禁变弱，违背「门禁不得变弱」；仅数据参考 | 不采用（除非 owner 明确接受 PR 弱化） |
| 6 基础设施下限（ci-floor） | 仅安装+OpenAPI 校验 | wall 15–28s / job 9–19s | 无测试/验收，不可作为 CI 门禁 | 仅用于理论下限论证 |

## 8. 残余卡点与建议

1. **关键路径已从「串行总时长 142.5s」转为「最长分片 ~57s」**：`test`（effect-ts vitest 约 39s）与 `acceptance (ledger)`（`ledger-property` 脚本 + Postgres 冷启约 54s）是双瓶颈；verify/其余验收分片均有余量（22/40/42/33s）。若要继续提速，优先并行动这两处（§7 档 4），而不是继续拆 verify/小验收分片。
2. **Runner 性能方差大**：同一方案 3 次 run 的 `test` 48–73s、最长 job 48–73s；基线 `test` 26.7–45.0s、ledger 27.0–44.2s。单次样本不可作为 SLA，建议看中位数与多次分布；实测 queue 6–7s 稳定。
3. **Docker/镜像依赖**：每个验收脚本仍各自 `docker run postgres:16.13-alpine`（首次拉镜像+initdb），是 ledger 分片和所有分片的固定开销与网络脆弱点；本次已修 ready 竞态，但仍受 runner 网络/磁盘影响。若采用档 4 共享每分片 PG，可减少重复拉镜像/启动，但改变脚本间 DB 隔离语义，需 owner 权衡。
4. **门禁分组维护**：已用 `scriptGroups` 分区校验防漏脚本（新增脚本不分组/重复分组会让 CI 直接报错）；但新增「组」仍需人工同步 `.github/workflows/ci.yml` matrix（当前无 YAML 解析依赖，未做自动化交叉校验）；README/工作流注释可提醒。
5. **失败成本**：`fail-fast: false` 让验收 4 分片在联动故障时全部跑完（如佣金/库存故障会同时红 test+4 验收分片，消耗更多分钟），换取了完整诊断与一致的成功判定；若 owner 更在意失败时算力，可改为 `fail-fast: true`（不影响通过时的 wall）。
6. **未做事项**：未引入 GitHub 大规模 runner、未改业务/测试语义、未启用 test/vitest 分片或 per-shard 外部 PG、未加自动重跑 flaky 机制；`dev`/`e2e` 未改动也未纳入 CI 提速。

## 9. 待 owner 决定项

1. **「100 倍」的定义**：按全流程 wall 的 100 倍在当前 GitHub-hosted Actions + 全部门禁下不可达（下限 1.52s vs 实测基础设施下限 15s）。请确认是否把目标改成可达口径（如「中位 wall ≤ 70s / 最长 job ≤ 60s」——本方案已达到 66s/57s），或明确接受重新设计门禁/测试结构/自托管预热 runner 才能逼近更高倍数（仍无法诚实承诺 100x）。
2. **是否继续推进档 4（共享每分片 PG + effect-ts vitest 分片/拆文件并行）**：预计可把中位 wall 从 66s 压到约 45–55s（~2.8–3.4x），代价是 DB 复用风险、更多 job 与维护复杂度；需要 owner 决定是否值得。
3. **PR 门禁是否允许 quick/full 拆分**：`exp/ci-split-gates` 可把 PR quick wall 中位降到 27s，但 PR 不再跑 effect-ts vitest 与 8 个验收脚本（只在 main/schedule 跑），属于门禁弱化；当前方案保持全部门禁。
4. **共享外部 Postgres（档 2）是否保留为可选/回退**：单 job 方案 1.28x，不改变门禁但改变脚本间 DB 隔离；本交付未采用。
5. **失败成本与超时**：验收 matrix `fail-fast: false`（当前）vs `true`；各 job `timeout-minutes: 25` 是否要收紧。
6. **flaky/网络失败处理**：是否需要自动重试或 rerun 规范；本次修复了已知 Postgres 就绪竞态，但没有对网络拉镜像等环境瞬时故障做自动重试。
7. **是否投入付费更大 runner/自托管**：本次未测试；可缩短 test/ledger 的 CPU/容器耗时，但需成本与运维评估，且不改变 100x 不可达结论。

## 10. 复现与校验步骤

1. 本地验证：`bun run verify:openapi`；`bun run ci`（会写 `docs/adr/evidence/phase1/` 与 `closed-loop-backend/closed-loop.json`，验证后 `git checkout -- docs/adr/evidence/phase1 docs/adr/evidence/closed-loop-backend/closed-loop.json`）。
2. 触发最终 CI：向 `main` 或 `feat/**` push（或 `pull_request`）；查看 `gh run list --branch <branch>` / `gh run view <id> --json status,conclusion,jobs`。本目录 `experiments/final/` 三次 run 对应 commit `560d99ac`、`a0b9ef14`、`6156c5d6`。
3. 重新生成实验汇总：`bun run docs/adr/evidence/ci-speed/experiments/summarize.ts`（读取 `experiments/*/runs.json` → `experiments/aggregate.json`、`experiments/summary.md`）。
4. 重新采集故障注入日志：`bun run docs/adr/evidence/ci-speed/fault-injection/collect-faults.ts`（依赖 GH 上的历史 run id；注入分支已删除但 run 记录保留）。
5. 清理清单：临时 worktree `fault-wt` 已移除；`exp/*`（5 个方案 + 8 个故障）本地与远端分支已删除；本地 `fox-mall-acc-*` 容器 0 残留；实验/故障改动均未进入最终实现。

## 11. 合并与 main 验证

最终实现（上述 3 个源码文件 + 本证据目录）以 squash 单提交方式合入 `origin/main`，保持 main 线性且不动其他提交/文件；合并提交 SHA 与随后 `main` push 触发的 CI run id/结论记录在本次交付报告中（合并后不再向 main 追加提交，以保持单提交线性）。main 上运行的 workflow 与本目录所测最终工作流内容一致（`experiments/final/` 三个 commit 与 squash 后的工作树在这些文件上无差异）。
