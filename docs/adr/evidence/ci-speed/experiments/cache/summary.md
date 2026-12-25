# 实验 cache 实测记录

数据来源：真实 GitHub Actions run 原始日志/API；原始日志、jobs、timing 同目录存档。

| run | commit | attempt | 结论 | wall(s) | 最长 job(s) | timing(s) | ci 段(s) |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: |
| 51703404607 | 674a0da | 1 | success | 159 | 151 | 159 | 133.35 |
| 51704480689 | af135f1 | 1 | success | 164 | 155 | 164 | 140.57 |
| 51704865774 | 4c9dc2b | 1 | success | 150 | 142 | 150 | 130.68 |

成功 run 数：3/3。
