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
| Meilisearch（`fox-mall-meilisearch`） | 8002 |
| api | 8010 |
| admin（dev 与 preview 同号） | 8011 |
| vendor（dev 与 preview 同号） | 8012 |
| storefront | 8013 |
| factory e2e API / panel | 8020 / 8021 |
| perf index | 8030 |
| templates/basic（生成项目的 api / admin / vendor） | 8010 / 8011 / 8012 |

`compose.yaml` 的三个基础设施容器固定为 `fox-mall-postgres`（卷 `fox-mall-pgdata`）、`fox-mall-redis`（卷 `fox-mall-redisdata`）、`fox-mall-meilisearch`（`getmeili/meilisearch:v1.15.2`，master key `masterKey`，与 `integration-tests/.env.meilisearch.test` 和 `bun run test:integration:meilisearch` 对齐，卷 `fox-mall-meilisearchdata`）。

根目录的 `bun run dev` 是一键本地入口（`bun scripts/dev.ts`，跨平台，Windows PowerShell 与 bash 都可用）：

1. `docker compose -p fox-mall up -d postgres redis meilisearch` 只起基础设施（不带服务名会连带起 4 个应用容器，占住 8010–8013），并等待 Postgres / Redis / Meilisearch 三个容器 healthy（8000/8001/8002）。
2. 幂等初始化：缺 `apps/api/.env` 时从 tracked 的 `apps/api/.env.template` 生成，已有 `.env` 不覆盖；缺 `apps/storefront/.env` 时从 `apps/storefront/.env.template` 生成，并在 `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` 为空时从数据库填入库里最早的 publishable key（非空不覆盖）。空库会自动跑 `medusa db:migrate` 和 `bun run seed`；已有 `seller@fox-mall.dev` 种子数据的库跳过这两步，不动现有数据。`DATABASE_URL` 环境变量优先于 `apps/api/.env` 里的值（用于临时库验证，例如 `DATABASE_URL=postgres://postgres:postgres@localhost:8000/fox_mall_dev_test bun run dev`）。
3. 用 turbo 预算出 4 个 app 的 workspace 依赖包，再依次启动 api 8010、admin 8011、vendor 8012、storefront 8013，启动前打印 4 个 URL。端口被占用时直接报错退出，不会杀不确定的进程。按 Ctrl+C 只停这 4 个 app 子进程并等 8010–8013 释放，容器保留运行。
4. `bun run dev:down` 等价于 `docker compose -p fox-mall down`，停容器但保留命名数据卷；**永远不要加 `-v`**，本机 `fox-mall-pgdata` 等卷里是共享的本地数据。

`scripts/dev.sh` 只是 `bun scripts/dev.ts` 的薄包装（给 bash / git-bash 用户），不再维护第二套启动逻辑；`scripts/dev-worktree.sh` 继续按工作区在 8040–8099 随机分配 api/admin/vendor 端口，不走这套固定端口入口；e2e 栈用 `get-port` 随机临时端口，不占固定号。以脚本实际输出为准，不要凭记忆填。

### 整栈 Docker（生产式构建镜像）

整仓也可以全部跑在 Docker 里（不需要宿主机安装 bun / Postgres / Redis）：

```bash
docker compose -p fox-mall up -d --build   # 等价：bun run docker:up
docker compose -p fox-mall ps              # 7 个容器均应 Up / healthy
docker compose -p fox-mall down            # 等价：bun run docker:down，停容器但保留全部命名卷
```

- 镜像由根目录 `docker/Dockerfile` 的 4 个 target 多阶段构建（`api`、`admin`、`vendor`、`storefront`），构建阶段用 bun 1.4.5，运行阶段用 `node:24-slim`（glibc，sharp 等原生依赖正常）；`.dockerignore` 排除 `node_modules`、`.git`、各类 `.env*`、构建产物和测试报告。admin / vendor 的 `package.json` 刻意不加 `build` 脚本，Dockerfile 里直接 `bunx vite build`，不改动 CI 的 Build 门耗时；首次冷构建需要下载依赖和编译，之后 Docker 层缓存 + Bun 缓存挂载会快很多。
- 服务与 host 端口沿用同一张表：`fox-mall-postgres` 8000、`fox-mall-redis` 8001、`fox-mall-meilisearch` 8002、`fox-mall-api` 8010、`fox-mall-admin` 8011、`fox-mall-vendor` 8012、`fox-mall-storefront` 8013。基础设施服务和三个命名卷（`fox-mall-pgdata` / `fox-mall-redisdata` / `fox-mall-meilisearchdata`）定义不变，与 `bun run dev` 共享同一份数据。
- 容器间地址：api 通过 `postgres:5432` / `redis:6379` / `meilisearch:7700` 访问基础设施，api 的 `STOREFRONT_REVALIDATE_URL` 指向 `http://storefront:8013`，storefront SSR 通过 `MEDUSA_BACKEND_URL=http://api:8010` 访问 api（Compose 内置 PG 不开 TLS，api 的 `DATABASE_URL` 带 `?sslmode=disable`，Medusa 才会按本地连接处理）。对外（浏览器可达）地址仍按 `apps/api/.env.template` 的 `localhost:80xx` 口径注入（CORS、`BACKEND_URL`、`FILE_BACKEND_URL`、`VENDOR_URL` 等）；admin/vendor 的 `VITE_MERCUR_BACKEND_URL=http://localhost:8010`（vendor 另有 `VITE_MERCUR_VENDOR_URL=http://localhost:8012`）和 storefront 的 `MEDUSA_BACKEND_URL` / `NEXT_PUBLIC_MEDUSA_BACKEND_URL=http://localhost:8010`、`NEXT_PUBLIC_BASE_URL=http://localhost:8013`、`NEXT_PUBLIC_VENDOR_URL=http://localhost:8012` 在构建时注入并打进静态产物/SSR bundle（容器内部运行时再由 `MEDUSA_BACKEND_URL=http://api:8010` 覆盖 SSR 取数地址）。
- 开箱即用、幂等：`fox-mall-api` 入口先 `medusa db:migrate`（幂等），再检查库里 `store` / `product` / publishable `api_key` 是否存在；只有空库才跑 `bun run seed`，已有 `medusa-v2` 种子数据时跳过 seed、行数不变。`fox-mall-storefront` 入口在运行时从 `api_key` 读取最早的 publishable key，注入 `MEDUSA_PUBLISHABLE_KEY` / `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` 后启动 `.output/server/index.mjs`，全新数据卷无需手动复制 key。`fox-mall-admin` / `fox-mall-vendor` 由 nginx 伺服静态构建产物（SPA fallback 到 `/index.html`）。api 的本地文件上传目录 `/app/apps/api/static` 挂在命名卷 `fox-mall-uploads` 上，重建 api 容器不丢上传图片。
- 与 `bun run dev` 共用 8010–8013，**二选一、不同时跑**。`bun run dev` 现在只执行 `docker compose -p fox-mall up -d postgres redis meilisearch` 起基础设施，再在本机起 4 个 app；整栈 Docker 运行时 `bun run dev` 会在端口检查处直接报错退出。要切回本地开发，先只停应用容器：`docker compose -p fox-mall stop api admin vendor storefront`（基础设施保留），再 `bun run dev`；要切回整栈 Docker，停掉本地 app 后执行 `docker compose -p fox-mall up -d`。
- 端口/数据卷约定不变：**永远不要执行 `docker compose -p fox-mall down -v`**。空的或临时的验证库名必须含 `test`（例如 `fox_mall_docker_test`），用完立即 drop，不碰 `medusa-v2`。

**别的项目的端口与活库绝对不碰**：

| 端口 | 属于 |
| --- | --- |
| 5432 | 共享的 erp-project 活库 `erp-project-postgres-1` |
| 5434 | fox-enterprise 的 PG |
| 9200 | erp-project 的 scratch 约定 |

测试 / scratch 库的规矩：

- 库名必须含 `test` 或 `e2e`，否则不许建。
- 用完直接 `drop` 临时库；容器用 `bun run dev:down`（不带 `-v`）停即可，命名卷保留。不要执行 `docker compose -p fox-mall down -v`，会删掉共享的本地数据卷。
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
