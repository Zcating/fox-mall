# 实验 parallel 实测记录

数据来源：真实 GitHub Actions run 原始日志/API；原始日志、jobs、timing 同目录存档。

| run | commit | attempt | 结论 | wall(s) | 最长 job(s) | timing(s) | ci 段(s) |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: |
| 51703419683 | 4cc3b90 | 2 | success | 273 | 54 | 46 |  |
| 51704491384 | 143d13c | 1 | success | 62 | 54 | 62 |  |
| 51704874482 | de0dfa8 | 1 | success | 63 | 54 | 63 |  |

成功 run 数：3/3。
