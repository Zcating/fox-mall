# 基线：GitHub Actions 原始日志计时（成功 run，n=8）

数据来源：`gh run view <id> --log` 的文件行首 UTC 时间戳 + `gh api repos/Zcating/fox-mall/actions/runs/<id>/jobs|timing`；原始日志与 API JSON 同目录存档（`run-<id>.txt`、`run-<id>-jobs.json`、`run-<id>-timing.json`）。
wall = run createdAt→updatedAt；queue = createdAt→job started_at；job = job started_at→completed_at；各子阶段由日志时间戳相减。

| run | branch | commit | event | wall(s) | queue(s) | job(s) | ci step(s) | typecheck | lint | build | test | vitest | acceptance |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 51631014558 | main | ae2b9a7 | push | 164 | 8 | 155 | 142 | 5.79 | 0.08 | 1.94 | 44.59 | 44.21 | 90.08 |
| 51624630332 | main | e509191 | push | 141 | 19 | 121 | 100 | 3.56 | 0.06 | 1.39 | 31.2 | 30.78 | 63.16 |
| 51616269338 | main | 9585216 | push | 157 | 8 | 148 | 131 | 4.29 | 0.07 | 1.55 | 40.26 | 39.96 | 84.23 |
| 51609211991 | main | 9f151d4 | push | 152 | 7 | 144 | 133 | 6.15 | 0.1 | 2.22 | 44.97 | 44.55 | 79.44 |
| 51630342965 | feat/credentials | eed4cae | pull_request | 152 | 6 | 146 | 136 | 4.61 | 0.09 | 1.69 | 38.39 | 38.08 | 90.61 |
| 51630286583 | feat/credentials | eed4cae | push | 125 | 6 | 118 | 107 | 3.4 | 0.06 | 1.26 | 31.98 | 31.71 | 70.68 |
| 51585002163 | feat/closed-loop-api | e37a3bc | pull_request | 341 | 200 | 141 | 132 | 4.9 | 0.09 | 1.61 | 44.36 | 43.94 | 80.81 |
| 51560107543 | feat/effect-web | 1750072 | pull_request | 126 | 8 | 117 | 107 | 4.21 | 0.07 | 1.4 | 26.66 | 26.28 | 0 |

## Acceptance 逐脚本耗时（s）

| run | seed-accounts | inventory-concurrency | cross-tenant-isolation | payment-callback | ledger-property | refund-consistency | config-behavior | closed-loop |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 51631014558 | 8.17 | 4.66 | 3.71 | 3.34 | 42.21 | 10.19 | 8.6 | 9.2 |
| 51624630332 |  | 5.49 | 2.67 | 2.41 | 27.76 | 8.92 | 7.76 | 8.16 |
| 51616269338 |  | 7.16 | 4.55 | 4.92 | 37.33 | 10.86 | 9.78 | 9.64 |
| 51609211991 |  | 4.87 | 3.69 | 3.45 | 39.78 | 9.76 | 8.67 | 9.22 |
| 51630342965 | 7.85 | 5.42 | 4.28 | 3.98 | 38.9 | 10.48 | 9.27 | 10.44 |
| 51630286583 | 8.5 | 4.81 | 2.84 | 2.6 | 27.02 | 8.99 | 7.8 | 8.13 |
| 51585002163 |  | 4.69 | 3.49 | 3.25 | 41.94 | 9.72 | 8.57 | 9.15 |
| 51560107543 |  | 4.5 | 3.34 | 3.21 | 44.2 | 10.11 | 8.43 |  |

## 统计（8 次成功 run）

| 指标 | n | 中位(s) | 最大(s) | 最小(s) |
| --- | ---: | ---: | ---: | ---: |
| wall | 8 | 152 | 341 | 125 |
| queue | 8 | 8 | 200 | 6 |
| job | 8 | 142.5 | 155 | 117 |
| ci step | 8 | 131.5 | 142 | 100 |
| typecheck | 8 | 4.45 | 6.15 | 3.4 |
| lint | 8 | 0.08 | 0.1 | 0.06 |
| build:web | 8 | 1.58 | 2.22 | 1.26 |
| test | 8 | 39.33 | 44.97 | 26.66 |
| effect-ts vitest reported | 8 | 39.02 | 44.55 | 26.28 |
| acceptance | 7 | 80.81 | 90.61 | 63.16 |
| seed-accounts | 3 | 8.17 | 8.5 | 7.85 |
| inventory-concurrency | 8 | 4.84 | 7.16 | 4.5 |
| cross-tenant-isolation | 8 | 3.59 | 4.55 | 2.67 |
| payment-callback | 8 | 3.3 | 4.92 | 2.41 |
| ledger-property | 8 | 39.34 | 44.2 | 27.02 |
| refund-consistency | 8 | 9.93 | 10.86 | 8.92 |
| config-behavior | 8 | 8.59 | 9.78 | 7.76 |
| closed-loop | 7 | 9.2 | 10.44 | 8.13 |

说明：51630342965 与 51630286583 为同一 commit 的 push 与 pull_request 两次 run；同一行表内均保留。各脚本耗时为 `=== running X` 到 `=== finished X` 的墙钟，包含每个脚本独立的 Docker 起库、seed、API 启动。
