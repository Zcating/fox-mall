# 工作流：issue 契约 → 派 worker → CI 绿即合

本仓的每一项改动都走同一条流水线：先用 GitHub issue 把活说清楚，再交给一个 worker 在独立工作区里做完，最后以 CI 全绿作为唯一的合并闸门。下面五节是本仓（`Zcating/fox-mall`，`mercurjs/mercur` 的 fork）的落地口径，命令一律是 bun 形态。

## 1. issue 是合同

开工前先有 issue，issue 正文就是合同。正文必须写满四段，缺一段就不许派工：

- **背景**：为什么做。给证据，不给结论——引用 `文件:行号`，贴原始输出（命令、报错、`gh run list` 的行），让没读过本仓的人也能自己复现判断。
- **范围**：要改哪些文件，以及**明确不改哪些文件**。并行线正在动的文件必须列进「不改」。
- **验收**：可机械判定的门槛。写清楚跑哪条命令、期望输出是什么、哪一项不跑（例如「不在本地跑全量 integration，交给 CI」）。
- **不做项**：本票特意不碰的东西，以及为什么。

正文要能让一个没读过本仓的人独立执行。范围外发现的真缺陷**停下来报告**，由人裁定是否开新 issue，不顺手改。

本仓是 fork，issue 模板在 `.github/ISSUE_TEMPLATE/`（`bug_report.md`、`feature_request.md`、`config.yml`）。标签按家族分，本仓现有：

| 标签 | 用途 |
| --- | --- |
| `feature:storefront-tanstack` | storefront 迁 TanStack Start（蓝图 / 契约 / 落地） |
| `chore:local-dev` | 本地开发环境：端口、compose、种子数据 |
| `chore:package-manager` | 包管理器与锁文件（pnpm / bun） |
| `workflow` | 工作流机制：issue 契约、闸门、派工纪律 |

新标签先按这四个家族归类，不要为单张票发明新家族。

## 2. 派 worker

每个 issue 交给一个 worker 独立完成：

- Orca worker 在**独立工作区**里干活。工作区落在项目下（`C:\Users\zcati\orca\workspaces\fox-mall\<slug>`），不是落在 bot 目录下。
- 任务书写死四件事：基点分支（`main`）、要改的文件、**明确不碰的文件**、验收命令。缺「不碰」清单的任务书等于没写。
- 同一工作区同时只能有一个写者。要并行就开两个工作区，并把各自的写范围切干净；两个工作区碰同一批文件就是返工。

## 3. 合并闸门 = CI

- **CI 全绿即合**，不需要人工逐行复核 diff。
- CI 红：把**失败步骤与失败原因原样**带回给 worker 打回修正，工头不自己动手改。
- 合并后确认 `main` 的 CI 也是绿的。

本仓的闸门是两个 workflow：

| 闸门 | 内容 |
| --- | --- |
| `Lint` | `bun install --frozen-lockfile` → `bun run lint` → routes manifest 校验（`bun run --filter @fox-mall/cli routes-manifest` 后 `git diff --quiet packages/cli/routes-manifest.json`） |
| `Build & Integration Test` | Build 门（`bun run build`，同时承担 typecheck）→ 4 个 HTTP integration shard（`matrix.shard: [1, 2, 3, 4]`） |

**⚠️ 这个闸门一次约 50 分钟**：4 个 shard 实测各 10–15 分钟，冷缓存时 `bun install` 还要另算。所以本地**不要盲跑全量 integration**，交给 CI；本地只跑：

```bash
bun run lint
```

只跑单个 spec 时用 `bun run test:integration:http -- <pattern>`，不要不加 pattern 地全量跑。`bun run build` 也不必每次本地跑——它由 CI 的 Build 门承担；本地要跑就只在你改了编译单元时跑。

## 4. 本地环境与库

本仓的端口集合（本机专用，不照抄别的仓）：整个本地栈常驻 80xx 段——基础设施占 800x，应用/面板占 801x，e2e 占 802x，perf 占 803x。决策来由见 `docs/adr/0002-local-ports-8000-range.md`。

| 服务 | 端口 |
| --- | --- |
| Postgres（`fox-mall-postgres`） | 8000 |
| Redis（`fox-mall-redis`） | 8001 |
| Meilisearch | 8002 |
| api | 8010 |
| admin（dev 与 preview 同号） | 8011 |
| vendor（dev 与 preview 同号） | 8012 |
| storefront | 8013 |
| factory e2e API / panel | 8020 / 8021 |
| perf index | 8030 |
| templates/basic（生成项目的 api / admin / vendor） | 8010 / 8011 / 8012 |

`scripts/dev.sh` 固定 api/admin/vendor 为 8010/8011/8012；`scripts/dev-worktree.sh` 按工作区在 8040–8099 随机分配；e2e 栈用 `get-port` 随机临时端口，不占固定号。以脚本实际输出为准，不要凭记忆填。

**别的项目的端口与活库绝对不碰**：

| 端口 | 属于 |
| --- | --- |
| 5432 | 共享的 erp-project 活库 `erp-project-postgres-1` |
| 5434 | fox-enterprise 的 PG |
| 9200 | erp-project 的 scratch 约定 |

测试 / scratch 库的规矩：

- 库名必须含 `test` 或 `e2e`，否则不许建。
- 用完 `drop` 库，再 `docker compose -p fox-mall down -v` 清干净。
- **同一时刻本机只允许一个本仓的 PG 实例**，compose 项目名固定为 `fox-mall`——多开一个就是端口撞车。
- `e2e-tests/.env.test` 与 `integration-tests/.env.test` 的 `DB_PORT` / `DATABASE_URL` 必须与实际端口一致（本机当前按 8000 口径，改动这种文件前先看工作树里有没有未提交的同名修改）。
- 端口表与迁移口径以 `docs/adr/0002-local-ports-8000-range.md` 为准；硬切不做旧号兼容，旧号只允许出现在历史记录文档与第三方工具的通用示例里。

## 5. 自报一律自己核

worker 自报的「已推送 / 已清理 / 已验证 / 已合并」都要自己查，不采信自报：

| 自报项 | 核验命令 |
| --- | --- |
| 分支已推送 | `git branch -a -vv`、`git log --oneline -3 origin/<branch>` |
| CI 已绿 | `gh run list --branch <branch> --limit 5`、`gh pr checks <n>` |
| PR 已开 / 已关联 issue | `gh pr view <n> --json baseRefName,body,files` |
| 容器已清理 | `docker ps`、`docker compose -p fox-mall ps` |
| 未越界 | `git diff --stat main...<branch>`，逐个核对任务书的「不碰」清单 |

报告里给**原始输出**，不要只给结论。
