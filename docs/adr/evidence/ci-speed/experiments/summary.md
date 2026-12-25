# CI 提速实验汇总（自动生成）

生成时间：2026-12-25T02:18:39.550Z

数据来源：`baseline/gh/runs.json`、`experiments/<variant>/runs.json`（原始 `gh run view --log`、jobs/timing API JSON 与各 run 同目录）。
有效 run = 结论 success 且 attempt=1 且无失败 job（失败/重跑样本保留在明细表，不计入中位/最大）。
wall = run createdAt → updatedAt；queue = createdAt → 最早 job startedAt；job = job startedAt → completedAt。

## 1. 基线（GitHub Actions 成功 run）

### 全部成功 run（n=8）

| 指标 | n | 中位(s) | 最大(s) | 最小(s) |
| --- | ---: | ---: | ---: | ---: |
| wall | 8 | 152 | 341 | 125 |
| queue | 8 | 8 | 200 | 6 |
| job | 8 | 142.5 | 155 | 117 |
| ciStep | 8 | 131.5 | 142 | 100 |
| typecheck | 8 | 4.45 | 6.15 | 3.4 |
| lint | 8 | 0.08 | 0.1 | 0.06 |
| buildWeb | 8 | 1.58 | 2.22 | 1.26 |
| test | 8 | 39.33 | 44.97 | 26.66 |
| vitest | 8 | 39.02 | 44.55 | 26.28 |
| acceptance | 8 | 80.13 | 90.61 | 0 |

### 仅 main push（n=4）

| 指标 | n | 中位(s) | 最大(s) | 最小(s) |
| --- | ---: | ---: | ---: | ---: |
| wall | 4 | 154.5 | 164 | 141 |
| queue | 4 | 8 | 19 | 7 |
| job | 4 | 146 | 155 | 121 |
| ciStep | 4 | 132 | 142 | 100 |
| typecheck | 4 | 5.04 | 6.15 | 3.56 |
| lint | 4 | 0.08 | 0.1 | 0.06 |
| buildWeb | 4 | 1.75 | 2.22 | 1.39 |
| test | 4 | 42.43 | 44.97 | 31.2 |
| vitest | 4 | 42.09 | 44.55 | 30.78 |
| acceptance | 4 | 81.84 | 90.08 | 63.16 |

### 基线 acceptance 逐脚本（全部成功 run，正值）

| 脚本 | n | 中位(s) | 最大(s) | 最小(s) |
| --- | ---: | ---: | ---: | ---: |
| closed-loop | 7 | 9.2 | 10.44 | 8.13 |
| config-behavior | 8 | 8.59 | 9.78 | 7.76 |
| cross-tenant-isolation | 8 | 3.59 | 4.55 | 2.67 |
| inventory-concurrency | 8 | 4.84 | 7.16 | 4.5 |
| ledger-property | 8 | 39.34 | 44.2 | 27.02 |
| payment-callback | 8 | 3.3 | 4.92 | 2.41 |
| refund-consistency | 8 | 9.93 | 10.86 | 8.92 |
| seed-accounts | 3 | 8.17 | 8.5 | 7.85 |

## 2. 方案对比（有效成功 run）

| 方案 | 有效/全部 run | wall 中位/最大/最小(s) | 最长 job 中位/最大/最小(s) | queue 中位/最大/最小(s) | wall 相对基线 | job 相对基线 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| final | 3/3 | 66 / 79 / 56 | 57 / 73 / 48 | 6 / 7 / 6 | 2.3x | 2.5x |
| parallel | 2/3 | 62.5 / 63 / 62 | 54 / 54 / 54 | 6 / 6 / 6 | 2.43x | 2.64x |
| shared-pg | 3/3 | 119 / 143 / 119 | 113 / 136 / 112 | 6 / 7 / 5 | 1.28x | 1.26x |
| cache | 3/3 | 159 / 164 / 150 | 151 / 155 / 142 | 7 / 8 / 7 | 0.96x | 0.94x |
| split-gates | 3/3 | 27 / 48 / 23 | 20 / 30 / 17 | 1 / 1 / 1 | 5.63x | 7.13x |
| floor | 3/3 | 26 / 28 / 15 | 17 / 19 / 9 | 8 / 8 / 6 | 5.85x | 8.38x |

基线中位 wall=152s，job=142.5s。

## 3. 各方案 job 时长（有效 run）

| 方案 | job | n | 中位/最大/最小(s) |
| --- | --- | ---: | ---: |
| final | acceptance (accounts-config) | 3 | 40 / 52 / 40 |
| final | acceptance (inventory-isolation-payment) | 3 | 33 / 36 / 31 |
| final | acceptance (ledger) | 3 | 54 / 57 / 44 |
| final | acceptance (refund-closed-loop) | 3 | 42 / 58 / 39 |
| final | test | 3 | 49 / 73 / 48 |
| final | verify | 3 | 22 / 41 / 15 |
| parallel | acceptance (inventory-concurrency cross-tenant-isolation payment-callback) | 2 | 32.5 / 36 / 29 |
| parallel | acceptance (ledger-property) | 2 | 50.5 / 54 / 47 |
| parallel | acceptance (refund-consistency closed-loop) | 2 | 39.5 / 44 / 35 |
| parallel | acceptance (seed-accounts config-behavior) | 2 | 39 / 40 / 38 |
| parallel | test | 2 | 51.5 / 54 / 49 |
| parallel | verify | 2 | 17 / 20 / 14 |
| shared-pg | ci | 3 | 113 / 136 / 112 |
| cache | ci | 3 | 151 / 155 / 142 |
| split-gates | quick | 3 | 20 / 30 / 17 |
| floor | floor | 3 | 17 / 19 / 9 |

## 4. 各方案 job 步骤时长（Run 步骤，有效 run）

| 方案 | job | 步骤 | n | 中位/最大/最小(s) |
| --- | --- | --- | ---: | ---: |
| final | acceptance (accounts-config) | Run actions/checkout@v4 | 3 | 2 / 2 / 1 |
| final | acceptance (accounts-config) | Run bun install --frozen-lockfile | 3 | 6 / 21 / 3 |
| final | acceptance (accounts-config) | Run bun run acceptance --group accounts-config | 3 | 22 / 31 / 21 |
| final | acceptance (accounts-config) | Run oven-sh/setup-bun@v2 | 3 | 3 / 3 / 1 |
| final | acceptance (inventory-isolation-payment) | Run actions/checkout@v4 | 3 | 1 / 2 / 1 |
| final | acceptance (inventory-isolation-payment) | Run bun install --frozen-lockfile | 3 | 3 / 11 / 3 |
| final | acceptance (inventory-isolation-payment) | Run bun run acceptance --group inventory-isolation-payment | 3 | 19 / 22 / 16 |
| final | acceptance (inventory-isolation-payment) | Run oven-sh/setup-bun@v2 | 3 | 2 / 3 / 1 |
| final | acceptance (ledger) | Run actions/checkout@v4 | 3 | 2 / 3 / 2 |
| final | acceptance (ledger) | Run bun install --frozen-lockfile | 3 | 3 / 10 / 3 |
| final | acceptance (ledger) | Run bun run acceptance --group ledger | 3 | 35 / 46 / 33 |
| final | acceptance (ledger) | Run oven-sh/setup-bun@v2 | 3 | 2 / 2 / 1 |
| final | acceptance (refund-closed-loop) | Run actions/checkout@v4 | 3 | 1 / 2 / 1 |
| final | acceptance (refund-closed-loop) | Run bun install --frozen-lockfile | 3 | 3 / 24 / 3 |
| final | acceptance (refund-closed-loop) | Run bun run acceptance --group refund-closed-loop | 3 | 28 / 32 / 26 |
| final | acceptance (refund-closed-loop) | Run oven-sh/setup-bun@v2 | 3 | 2 / 2 / 2 |
| final | test | Run actions/checkout@v4 | 3 | 1 / 2 / 1 |
| final | test | Run bun install --frozen-lockfile | 3 | 3 / 25 / 2 |
| final | test | Run bun run test | 3 | 39 / 41 / 38 |
| final | test | Run oven-sh/setup-bun@v2 | 3 | 2 / 2 / 1 |
| final | verify | Run actions/checkout@v4 | 3 | 1 / 2 / 1 |
| final | verify | Run bun install --frozen-lockfile | 3 | 3 / 23 / 3 |
| final | verify | Run bun run build:web | 3 | 2 / 2 / 2 |
| final | verify | Run bun run lint | 3 | 0 / 0 / 0 |
| final | verify | Run bun run typecheck | 3 | 4 / 6 / 4 |
| final | verify | Run bun run verify:openapi | 3 | 2 / 4 / 2 |
| final | verify | Run oven-sh/setup-bun@v2 | 3 | 2 / 2 / 1 |
| parallel | acceptance (inventory-concurrency cross-tenant-isolation payment-callback) | Run actions/checkout@v4 | 2 | 1 / 1 / 1 |
| parallel | acceptance (inventory-concurrency cross-tenant-isolation payment-callback) | Run bun install --frozen-lockfile | 2 | 3.5 / 4 / 3 |
| parallel | acceptance (inventory-concurrency cross-tenant-isolation payment-callback) | Run bun run acceptance inventory-concurrency cross-tenant-isolation payment-callback | 2 | 24.5 / 28 / 21 |
| parallel | acceptance (inventory-concurrency cross-tenant-isolation payment-callback) | Run oven-sh/setup-bun@v2 | 2 | 1 / 1 / 1 |
| parallel | acceptance (ledger-property) | Run actions/checkout@v4 | 2 | 1 / 1 / 1 |
| parallel | acceptance (ledger-property) | Run bun install --frozen-lockfile | 2 | 3.5 / 4 / 3 |
| parallel | acceptance (ledger-property) | Run bun run acceptance ledger-property | 2 | 42 / 45 / 39 |
| parallel | acceptance (ledger-property) | Run oven-sh/setup-bun@v2 | 2 | 1 / 1 / 1 |
| parallel | acceptance (refund-consistency closed-loop) | Run actions/checkout@v4 | 2 | 1.5 / 2 / 1 |
| parallel | acceptance (refund-consistency closed-loop) | Run bun install --frozen-lockfile | 2 | 4 / 4 / 4 |
| parallel | acceptance (refund-consistency closed-loop) | Run bun run acceptance refund-consistency closed-loop | 2 | 29.5 / 34 / 25 |
| parallel | acceptance (refund-consistency closed-loop) | Run oven-sh/setup-bun@v2 | 2 | 1 / 1 / 1 |
| parallel | acceptance (seed-accounts config-behavior) | Run actions/checkout@v4 | 2 | 1.5 / 2 / 1 |
| parallel | acceptance (seed-accounts config-behavior) | Run bun install --frozen-lockfile | 2 | 4 / 4 / 4 |
| parallel | acceptance (seed-accounts config-behavior) | Run bun run acceptance seed-accounts config-behavior | 2 | 26.5 / 29 / 24 |
| parallel | acceptance (seed-accounts config-behavior) | Run oven-sh/setup-bun@v2 | 2 | 1.5 / 2 / 1 |
| parallel | test | Run actions/checkout@v4 | 2 | 1.5 / 2 / 1 |
| parallel | test | Run bun install --frozen-lockfile | 2 | 3 / 4 / 2 |
| parallel | test | Run bun run test | 2 | 41 / 43 / 39 |
| parallel | test | Run oven-sh/setup-bun@v2 | 2 | 1.5 / 2 / 1 |
| parallel | verify | Run actions/checkout@v4 | 2 | 1 / 1 / 1 |
| parallel | verify | Run bun install --frozen-lockfile | 2 | 2 / 3 / 1 |
| parallel | verify | Run bun run build:web | 2 | 2 / 2 / 2 |
| parallel | verify | Run bun run lint | 2 | 0 / 0 / 0 |
| parallel | verify | Run bun run typecheck | 2 | 4.5 / 6 / 3 |
| parallel | verify | Run bun run verify:openapi | 2 | 2 / 2 / 2 |
| parallel | verify | Run oven-sh/setup-bun@v2 | 2 | 2 / 3 / 1 |
| shared-pg | ci | Run actions/checkout@v4 | 3 | 2 / 2 / 1 |
| shared-pg | ci | Run bun install --frozen-lockfile | 3 | 4 / 5 / 3 |
| shared-pg | ci | Run bun run ci | 3 | 89 / 111 / 85 |
| shared-pg | ci | Run bun run verify:openapi | 3 | 2 / 2 / 1 |
| shared-pg | ci | Run oven-sh/setup-bun@v2 | 3 | 1 / 2 / 1 |
| cache | ci | Run actions/cache@v4 | 3 | 3 / 4 / 0 |
| cache | ci | Run actions/checkout@v4 | 3 | 2 / 2 / 1 |
| cache | ci | Run bun install --frozen-lockfile | 3 | 0 / 4 / 0 |
| cache | ci | Run bun run ci | 3 | 133 / 141 / 131 |
| cache | ci | Run bun run verify:openapi | 3 | 2 / 2 / 1 |
| cache | ci | Run oven-sh/setup-bun@v2 | 3 | 1 / 2 / 1 |
| split-gates | quick | Run actions/checkout@v4 | 3 | 1 / 2 / 1 |
| split-gates | quick | Run bun install --frozen-lockfile | 3 | 5 / 8 / 3 |
| split-gates | quick | Run bun run --filter './packages/web-*' test | 3 | 0 / 1 / 0 |
| split-gates | quick | Run bun run build:web | 3 | 1 / 3 / 1 |
| split-gates | quick | Run bun run lint | 3 | 1 / 1 / 0 |
| split-gates | quick | Run bun run typecheck | 3 | 4 / 4 / 3 |
| split-gates | quick | Run bun run verify:openapi | 3 | 4 / 5 / 1 |
| split-gates | quick | Run oven-sh/setup-bun@v2 | 3 | 1 / 3 / 1 |
| floor | floor | Run actions/checkout@v4 | 3 | 2 / 3 / 1 |
| floor | floor | Run bun install --frozen-lockfile | 3 | 5 / 5 / 3 |
| floor | floor | Run bun run verify:openapi | 3 | 2 / 2 / 1 |
| floor | floor | Run oven-sh/setup-bun@v2 | 3 | 2 / 4 / 1 |

## 5. 单 job 方案阶段明细（有效 run 正值）

| 方案 | 阶段 | n | 中位/最大/最小(s) |
| --- | --- | ---: | ---: |
| shared-pg | acceptance | 3 | 56.47 / 65.45 / 54.09 |
| shared-pg | buildWeb | 3 | 1.52 / 1.85 / 1.19 |
| shared-pg | ciTotal | 3 | 89.74 / 110.42 / 84.32 |
| shared-pg | lint | 3 | 0.07 / 0.08 / 0.06 |
| shared-pg | script:closed-loop | 3 | 6.96 / 7.34 / 6.73 |
| shared-pg | script:config-behavior | 3 | 6.39 / 6.75 / 6.27 |
| shared-pg | script:cross-tenant-isolation | 3 | 1.28 / 1.6 / 1.1 |
| shared-pg | script:inventory-concurrency | 3 | 1.78 / 2.52 / 1.58 |
| shared-pg | script:ledger-property | 3 | 25.17 / 31.29 / 23.96 |
| shared-pg | script:payment-callback | 3 | 1 / 1.32 / 0.84 |
| shared-pg | script:refund-consistency | 3 | 7.6 / 7.91 / 7.46 |
| shared-pg | script:seed-accounts | 3 | 6.28 / 6.72 / 6.16 |
| shared-pg | test | 3 | 27.76 / 38.23 / 25.74 |
| shared-pg | typecheck | 3 | 3.92 / 4.79 / 3.24 |
| shared-pg | vitestReported | 3 | 27.42 / 37.79 / 25.45 |
| cache | acceptance | 3 | 89.88 / 91.88 / 89.75 |
| cache | buildWeb | 3 | 1.83 / 2.12 / 1.55 |
| cache | ciTotal | 3 | 133.35 / 140.57 / 130.68 |
| cache | lint | 3 | 0.1 / 0.13 / 0.07 |
| cache | script:closed-loop | 3 | 9.64 / 10.07 / 9.16 |
| cache | script:config-behavior | 3 | 9.59 / 9.63 / 8.55 |
| cache | script:cross-tenant-isolation | 3 | 4.58 / 5.04 / 3.47 |
| cache | script:inventory-concurrency | 3 | 5.27 / 6.13 / 4.52 |
| cache | script:ledger-property | 3 | 37.42 / 42.15 / 37.27 |
| cache | script:payment-callback | 3 | 4.29 / 4.53 / 3.17 |
| cache | script:refund-consistency | 3 | 10.31 / 10.76 / 9.68 |
| cache | script:seed-accounts | 3 | 9.17 / 9.18 / 7.93 |
| cache | test | 3 | 37.38 / 41.97 / 32.71 |
| cache | typecheck | 3 | 4.61 / 6.46 / 4.16 |
| cache | vitestReported | 3 | 37.08 / 41.55 / 32.4 |
| split-gates | lint | 3 | 0.07 / 0.42 / 0.07 |
| split-gates | typecheck | 3 | 3.71 / 4.21 / 3.33 |

## 6. 全部 run 明细

| 方案 | run | branch | commit | attempt | 结论 | 有效 | wall(s) | queue(s) | 最长 job(s) | job 明细 |
| --- | ---: | --- | --- | ---: | --- | --- | ---: | ---: | ---: | --- |
| final | 51705738119 | feat/ci-speed | 560d99a | 1 | success | yes | 66 | 7 | 57 | acceptance (inventory-isolation-payment)=33s(success); test=49s(success); verify=22s(success); acceptance (refund-closed-loop)=39s(success); acceptance (ledger)=57s(success); acceptance (accounts-config)=40s(success) |
| final | 51705919645 | feat/ci-speed | a0b9ef1 | 1 | success | yes | 79 | 6 | 73 | test=73s(success); acceptance (accounts-config)=52s(success); acceptance (refund-closed-loop)=58s(success); acceptance (inventory-isolation-payment)=36s(success); verify=41s(success); acceptance (ledger)=54s(success) |
| final | 51706238433 | feat/ci-speed | 6156c5d | 1 | success | yes | 56 | 6 | 48 | test=48s(success); verify=15s(success); acceptance (ledger)=44s(success); acceptance (inventory-isolation-payment)=31s(success); acceptance (accounts-config)=40s(success); acceptance (refund-closed-loop)=42s(success) |
| parallel | 51703419683 | exp/ci-parallel | 4cc3b90 | 2 | success | no | 273 | 8 | 54 | acceptance (seed-accounts config-behavior)=38s(success); acceptance (inventory-concurrency cross-tenant-isolation payment-callback)=30s(success); test=52s(success); acceptance (ledger-property)=54s(success); verify=18s(success); acceptance (refund-consistency closed-loop)=51s(success) |
| parallel | 51704491384 | exp/ci-parallel | 143d13c | 1 | success | yes | 62 | 6 | 54 | test=49s(success); acceptance (inventory-concurrency cross-tenant-isolation payment-callback)=36s(success); acceptance (refund-consistency closed-loop)=44s(success); acceptance (ledger-property)=54s(success); verify=20s(success); acceptance (seed-accounts config-behavior)=40s(success) |
| parallel | 51704874482 | exp/ci-parallel | de0dfa8 | 1 | success | yes | 63 | 6 | 54 | test=54s(success); verify=14s(success); acceptance (refund-consistency closed-loop)=35s(success); acceptance (seed-accounts config-behavior)=38s(success); acceptance (ledger-property)=47s(success); acceptance (inventory-concurrency cross-tenant-isolation payment-callback)=29s(success) |
| shared-pg | 51703436661 | exp/ci-shared-pg | ed89cd5 | 1 | success | yes | 119 | 5 | 113 | ci=113s(success) |
| shared-pg | 51704501040 | exp/ci-shared-pg | f9e8c9a | 1 | success | yes | 143 | 7 | 136 | ci=136s(success) |
| shared-pg | 51704883745 | exp/ci-shared-pg | 3c2e12d | 1 | success | yes | 119 | 6 | 112 | ci=112s(success) |
| cache | 51703404607 | exp/ci-cache | 674a0da | 1 | success | yes | 159 | 7 | 151 | ci=151s(success) |
| cache | 51704480689 | exp/ci-cache | af135f1 | 1 | success | yes | 164 | 8 | 155 | ci=155s(success) |
| cache | 51704865774 | exp/ci-cache | 4c9dc2b | 1 | success | yes | 150 | 7 | 142 | ci=142s(success) |
| split-gates | 51703451269 | exp/ci-split-gates | 7b6762c | 1 | success | yes | 48 | 1 | 30 | quick=30s(success); full=0s(skipped) |
| split-gates | 51704512089 | exp/ci-split-gates | c9a53c5 | 1 | success | yes | 27 | 1 | 20 | quick=20s(success); full=-1s(skipped) |
| split-gates | 51704893197 | exp/ci-split-gates | fa009d1 | 1 | success | yes | 23 | 1 | 17 | quick=17s(success); full=0s(skipped) |
| floor | 51703467885 | exp/ci-floor | e3718b1 | 1 | success | yes | 15 | 6 | 9 | floor=9s(success) |
| floor | 51704521946 | exp/ci-floor | dcb4a9b | 1 | success | yes | 26 | 8 | 17 | floor=17s(success) |
| floor | 51704902918 | exp/ci-floor | 9422777 | 1 | success | yes | 28 | 8 | 19 | floor=19s(success) |

