# 故障注入实测（最终 workflow）

每个注入在独立 `exp/fault-*` 临时分支上基于最终实现 commit 触发真实 GitHub Actions，原始日志/jobs/timing 与各注入同目录存档。

| 注入 | run | commit | 结论 | 目标 job | 目标步骤命中 | 全部失败 job | wall(s) |
| --- | ---: | --- | --- | --- | --- | --- | ---: |
| openapi-drift | 51706971039 | 764ad47 | failure | verify | yes | verify | 66 |
| typecheck | 51706980672 | 2e269e4 | failure | verify | yes | verify | 70 |
| lint-any | 51706991209 | 39c46b1 | failure | verify | yes | verify | 63 |
| build-web-css | 51707001500 | 9ebd182 | failure | verify | yes | verify | 79 |
| vitest-effect-ts | 51707013678 | 5088cbc | failure | test | yes | test, acceptance (ledger), acceptance (accounts-config), acceptance (inventory-isolation-payment), acceptance (refund-closed-loop) | 175 |
| bun-test-web | 51707022941 | 6517b18 | failure | test | yes | test | 107 |
| acceptance-seed | 51707032724 | 8ac7f6c | failure | acceptance (accounts-config) | yes | acceptance (accounts-config) | 111 |
| acceptance-inventory | 51707043134 | dd4c328 | failure | acceptance (inventory-isolation-payment) | yes | test, acceptance (refund-closed-loop), acceptance (ledger), acceptance (inventory-isolation-payment), acceptance (accounts-config) | 109 |
