# mercur → fox-mall 改名报告（lane R）

分支：`chore/rename-fox-mall`，基于 `origin/main`（`3a5027e`）。
工作区：`C:\Users\zcati\orca\workspaces\mercur\rename-fox-mall`（未触碰主检出 `fox-project\mercur`）。

> 后续更新：`apps/admin-test` 已更名为 `apps/admin`；本文保留旧路径作为历史记录，现行目录名以仓库为准。
> 后续更新：现行 agent 入口文档是 `AGENTS.md`。
> 后续更新：本地端口已硬切到 8000 号段（PG 8000 / Redis 8001 / Meilisearch 8002 / api 8010 / admin 8011 / vendor 8012 / storefront 8013）；本文中的旧端口均为当时记录，现行口径见 `docs/adr/0002-local-ports-8000-range.md` 与 `docs/agents/workflow.md` §4。

## 0. 结论

- 旧 scope `@mercurjs`（后接 `/包名`）→ `@fox-mall/包名`：**全仓 0 残留**（含 `bun.lock`、`tools/factory/bun.lock`、11 个受版本控制的生成文件）。
- 旧虚拟模块 `virtual:mercur`（后接 `/config` 等）→ `virtual:fox-mall/config` 等：**全仓 0 残留**，生产方（`packages/dashboard-sdk` 常量 + vite 插件）、消费方（admin/vendor/dashboard-shared）、类型声明（`module.d.ts`）三者一致，运行期实测可 resolve。
- 门禁：`bun run build` 13/13 全绿；`bun run lint` exit 0；`bun install --frozen-lockfile` 通过；`bun run test:unit` 有 2 个 suite（9 个用例）失败，但**与未改名的 `origin/main` 同一基线完全一致**（见 §5，属既有环境/依赖漂移，不是本次改名引入）。
- 冒烟：API 9000 `/health` 200、`/store/products` 200（50 个商品）；admin 7001、vendor 7002 各 200，标题已是 `fox-mall Admin` / `fox-mall Vendor Hub`；`virtual:fox-mall/*` 在两个面板都 200。
- 剩余 `mercur` 命中 1928 行 / 653 文件（大小写不敏感统计），全部是**有意保留**的契约类标识（见 §3），没有漏网的功能性引用。

> 重要：本工作区最初建在 `fd2167a`（`origin/main` 之前的提交），缺少业主的 Windows bootstrap 修复（`.gitattributes` 的 `*.patch text eol=lf`、`apps/api` 直接依赖 `@medusajs/core-flows`、迁移脚本表名）。已在开头 rebase 到 `origin/main`，否则本机连 API 都起不来（补丁按 CRLF 解析必然失败）。

## 1. 改名前后数量对照

用同一支脚本（`git ls-files` + 读文件）分别统计 `origin/main` 与本分支：

| 类别 | 改名前（origin/main） | 改名后 |
| --- | --- | --- |
| 旧 scope `@mercurjs[/]`（行 / 文件） | 5107 / 1989 | **0 / 0** |
| `@mercurjs`（不含斜杠，注册表命名空间） | 5128 / 1996 | **0 / 0** |
| `virtual:mercur[/]` | 75 / 35 | **0 / 0** |
| `\bMercur\b` + `MercurJS`（品牌大写形态） | 1453 / 385 | 10 / 7（仅上游归属，见 §3） |
| `mercur`（大小写不敏感，总残留） | 8199 / 2390 | 1928 / 653 |

旧 scope 按目录的改名前分布（改名前均为该目录的行数）：

| 目录 | 行数 |
| --- | --- |
| `packages/vendor` | 819 |
| `packages/admin` | 639 |
| `packages/core` | 518 |
| `bun.lock` | 474 |
| `apps/docs` | 459 |
| `packages/registry` | 406 |
| `packages/cli` | 345 |
| `apps/api` | 291 |
| `integration-tests/.mercur` | 245 |
| `.mercur/routes.d.ts` | 202 |
| `packages/plugins` | 150 |
| `integration-tests/http` | 112 |
| `packages/dashboard-shared` | 64 |
| 根目录文件 | 52 |
| `templates/basic` | 47 |
| `scripts/deploy.sh` | 17 |
| `tools/factory` | 9 |
| `packages/create-mercur-app` | 8 |
| 其余（storefront、e2e-tests、templates/plugin、templates/registry、.claude、.github、docs/* 等） | 合计 100 左右 |

改名后这些目录全部为 0；新增的 `@fox-mall/` 引用覆盖同样的文件集合。

## 2. 验证清单（命令 + 真实输出）

### 2.1 包 scope 无残留

```
$ git grep -n "@mercurjs[/]" -- .
（无输出，0 行）
```

### 2.2 虚拟模块无残留

```
$ git grep -n "virtual:mercur[/]" -- .
（无输出，0 行）
```

### 2.3 残留普查（大小写敏感，按任务书的原命令）

```
$ git grep -In "mercur" -- .
（879 行）

$ git grep -Iln "mercur" -- .
（285 个文件）
```

大小写不敏感口径（含 `Mercur` / `MERCUR_`）：

```
$ git grep -Ini "mercur" -- .   → 1928 行
$ git grep -Ili "mercur" -- .   → 653 个文件
```

（上述统计在本报告文件落库前采集。）

本报告文件本身需要引用旧名称，因此复核时排除它即可得到上面的数字：

```
$ git grep -In "mercur" -- . ':!docs/fox-mall-rename-report.md' | Measure-Object -Line   → 879
$ git grep -Ini "mercur" -- . ':!docs/fox-mall-rename-report.md' | Measure-Object -Line  → 1928
```

两条硬门禁（旧 scope 前缀、旧虚拟模块前缀，上面用 `[/]` 的等价写法给出命令）在包含本报告的全仓下同样 0 命中。

逐条分类见 §3。

### 2.4 构建

```
$ bun run build
 Tasks:    13 successful, 13 total
Cached:    0 cached, 13 total
  Time:    3m28.036s

 WARNING  no output files found for task @fox-mall/storefront#build. Please check your `outputs` key in `turbo.json`
```

（`WARNING` 是 storefront 在 `turbo.json` 里没有 `outputs` 的既有提示，`origin/main` 同样出现。build 命令退出码 0。）

### 2.5 Lint

```
$ bun run lint
$ oxlint --quiet
LINT_EXIT:0
```

### 2.6 单元测试

```
$ bun run test:unit
Test Suites: 2 failed, 27 passed, 29 total
Tests:       9 failed, 192 passed, 201 total
```

失败：`codegen-module-service.unit.spec.ts`、`route-permissions.unit.spec.ts`。
**同一命令在未改名的 `origin/main`（新 worktree、同样全新 `bun install`）上结果完全一致**：

```
origin/main: Test Suites: 2 failed, 27 passed, 29 total
             Tests:       9 failed, 192 passed, 201 total
             FAIL codegen-module-service.unit.spec.ts / route-permissions.unit.spec.ts
```

即：改名没有引入新的测试失败。细节见 §5。

### 2.7 锁文件一致性

```
$ bun install --frozen-lockfile
Checked 2413 installs across 2713 packages (no changes) [183.45s]
（exit 0）
```

### 2.8 冒烟（真实输出）

```
$ Invoke-WebRequest http://localhost:9000/health
health=200

$ Invoke-WebRequest http://localhost:9000/store/products -Headers @{ 'x-publishable-api-key' = 'pk_0879...' }
status=200
count=50
Cloudpeak Starlet Sandal | Vantage 204 Runner | Meridian Twin-Strap Buckle Sandal

$ Invoke-WebRequest http://localhost:7001/
admin=200 len=631      <title>fox-mall Admin</title>

$ Invoke-WebRequest http://localhost:7002/
vendor=200 len=636     <title>fox-mall Vendor Hub</title>

$ GET /@id/__x00__virtual:fox-mall/config|routes|widgets|navigation （7001 与 7002 各 4 个）
全部 200（3555 / 1847 / 2468 / 4092 与 3512 / 1848 / 4727 / 4324 字节）
```

数据来自 `bun run seed`：`Finished seeding 50 products` / `Finished creating 1003 offers across 5 sellers`，种子邮箱已随改名变成 `seller@fox-mall.dev` 等。

### 2.9 脚手架断言

```
$ git grep -c "@fox-mall/" -- packages/cli templates   → 30 个文件
$ git grep -l "@mercurjs" -- packages/cli templates    → 0 个文件
```

样例：

```
templates/basic/packages/api/package.json:  "@fox-mall/core": "2.5.0", "@fox-mall/types": "2.5.0", "@fox-mall/cli": "2.5.0"
templates/basic/packages/api/medusa-config.ts: import { withMercur } from '@fox-mall/core'
templates/plugin/package.json:  "build": "npx @fox-mall/cli@latest plugin:build"
packages/cli/src/utils/build-dashboard-extensions.ts: "@fox-mall/client", "@fox-mall/dashboard-shared"
```

## 3. 残留命中分类表（1928 行；按优先级去重，一条行只归一类）

| 类别 | 行数 | 文件数 | 处理 | 说明 |
| --- | --- | --- | --- | --- |
| A `.mercur` 生成目录/路径 | 24 | 19 | 保留 | Medusa 运行时约定目录（`apps/api/.mercur`、`packages/*/.mercur`、`.oxlintrc.json` 忽略规则） |
| B 补丁文件与补丁说明 | 8 | 7 | 保留 | `packages/core/src/patches/patches/*.patch` 的 `// MERCUR:` 标记与 patches README；补丁内容一个字节未改 |
| C 上游服务/仓库 URL | 265 | 103 | 保留 | `mercurjs.com`、`docs.mercurjs.com`、`registry.mercurjs.com`、`github.com/mercurjs/*`、jsdelivr 商品图、contrib.rocks / star-history |
| D 环境变量名 | 150 | 73 | 保留 | `MERCUR_*`、`VITE_MERCUR_*`、`MERCUR_DISABLED_PATCHES`、`MERCUR_DISABLE_TELEMETRY` —— 运行时契约 |
| E 标识符/配置键/路由 id | 1145 | 432 | 保留 | `MercurModules`、`withMercur`、`mercurDashboardPlugin`、`MercurConfig`、`mercur.config.ts`、`projectConfig.mercur`、`with-mercur` 子路径导出、`localStorage` key `mercur_admin_auth_token`、`mercur:sync` 等 Magento 命令、`mercur_*` DB 列/Magento ACL、`mercur-confirm-products` 等工作流 id、`mercur.payment.webhook_received` 事件名、`/learn/why-mercur` 路由 slug |
| F 已发布名称（`mercurjs` bin 与 `create-mercur-app`） | 37 | 26 | 保留 | CLI 可执行名 `mercurjs`、独立脚手架包 `create-mercur-app`（未带 scope，不在旧 scope 的映射规则内；改名需同步 npm 发布与文档，留给业主决定） |
| G 上游品牌表述 | 4 | 3 | 保留 | `Mercur Enterprise`（README、upgrading-medusa.mdx）、`MercurJS (https://github.com/mercurjs)` 作者字段、`Mercur is built and maintained by Rigby` 段落 |
| 未归类 | 295 | 131 | 保留 | 逐条人工确认为 E/F 的细粒度形态（`mercurVersion` 变量、`mercurEvents` 数组、`scripts/deploy.sh` 的 systemd 服务名与上游域名、`mercur/test harness` 的 DB 名等） |

没有“必须改”的漏网项。判定标准：所有**能被编译器/打包器解析的包引用、能被 Vite 解析的虚拟模块、能被同学解析的配置字符串**都已在 A–G 之外清零。

### 3.1 未改但需要业主知晓的三处判断

1. **`packages/create-mercur-app`（`create-mercur-app` 包名/bin/目录）**：不带 scope，任务书的映射规则（旧 scope → `@fox-mall`）不覆盖它；改名等于改一个已发布的 npm 包名与 `npm create mercur-app` 的调用方式，超出“改名”本身。已保留，F 类。
2. **CLI 可执行名 `mercurjs`**（`packages/cli/package.json` 的 `bin`、`.name("mercurjs")`、帮助文本）：同属发布面契约，保留；若要改，涉及 `docs/ARCHITECTURE.md`、`apps/docs`、`.github` 里的 `mercurjs <command>` 示例。
3. **`apps/docs` 正文品牌词**已按 `\bMercur\b → fox-mall` 统一替换（含 docs.json、figures 的 svg/mjs、i18n JSON），只剩 `Mercur Enterprise` 等上游专有表述未动。

## 4. 生成产物变化

本分支相对 `origin/main` 实际变更的受版本控制生成文件共 **16 个**：

```
.mercur/routes.d.ts
apps/api/.mercur/routes.d.ts
apps/admin-test/src/extension-targets.d.ts
apps/vendor/src/extension-targets.d.ts
packages/admin/src/extension-targets.d.ts
packages/vendor/src/extension-targets.d.ts
packages/vendor/.mercur/routes.d.ts
packages/vendor/.mercur/_generated/index.ts
packages/core/.mercur/routes.d.ts
packages/core/.mercur/index.d.ts
packages/registry/.mercur/index.d.ts
integration-tests/.mercur/index.d.ts
integration-tests/.mercur/_generated/index.ts
packages/cli/routes-manifest.json
templates/basic/apps/admin/src/extension-targets.d.ts
templates/basic/apps/vendor/src/extension-targets.d.ts
```

结论：**没有手工编辑**任何一个生成文件。每个阶段结束后都由 `bun run build` 重新生成，差异只有两类：
1. 生成头注释与模块/路由 id 的 scope 从旧 `@mercurjs` 前缀变成 `@fox-mall` 前缀；
2. `apps/api/.mercur/routes.d.ts` 另多出 `+107 / -34` 行：重新 codegen 时把当前安装的 `@medusajs/medusa@2.23.2` 新增的 `auditLogs` 路由族（`api/admin/audit-logs/**`）扫了进来，说明仓库里原文件相对当前依赖是旧产物。这与 §5 里 `route-permissions` 用例失败同源，均属依赖漂移，但生成文件必须与构建结果一致，因此随本次提交。

另外，`packages/core/.medusa/**` 是构建产物且被 gitignore，未纳入提交。

## 5. 环境与既有故障（非本 lane 引入，仅记录）

1. **单元测试 2 个 suite 失败**（`codegen-module-service`、`route-permissions`）在 `origin/main` 的全新 worktree 上以同样数量失败。原因分别是 jest `spyOn` 在该 Node 版本（v26.15.0）/bun 隔离安装下不可写，以及 `@medusajs/medusa@2.23.2` 的 admin 路由族（`audit-logs`、`modules`、`utils`）超出用例白名单——都是依赖漂移，不是改名。
2. **bun 隔离安装的 node_modules 布局**：本机 `bun install` 把各 workspace 的依赖放在各自 `node_modules` 下，根 `node_modules` 只有根依赖。`integration-tests` 的 jest 以 `--rootDir ..` 运行，解析 `@swc/jest` 时会从仓库根找，因此本机需要一次本地软链（未提交、在 gitignore 内）：

   ```
   New-Item -ItemType Junction -Path node_modules\@swc -Target integration-tests\node_modules\@swc
   ```

   不加这一步，`bun run test:unit` 会直接报 `Module @swc/jest ... not found`（`origin/main` 上同样如此，只是它先在旧 scope 的 `core/patches/jest-transformer` 上失败，因为 core 未构建）。
3. **补丁文件行尾**：本工作区的 4 个 `*.patch` 初始是 CRLF（工作区早于 `.gitattributes` 建立）。rebase 后 `.gitattributes` 生效，但仍需让 git 重写一次工作区文件，否则补丁 hunk 匹配失败、API 起不来。执行的是：

   ```
   Remove-Item packages/core/src/patches/patches/@medusajs+core-flows@2.2*.patch
   git checkout -- packages/core/src/patches/patches/
   ```

   之后三个补丁文件 CRLF 计数为 0；`git checkout` 不改变仓库内容（blob 一直是 LF）。**这不是代码改动**，只是检出产物。
4. 冒烟用的容器：本机没有 `medusa-postgres` / `medusa-redis`，且 5432 被其他项目占用，因此新建了同名容器并映射 `5433` / `6380`（`postgres:16.13-alpine`、`redis:7-alpine`），`apps/api/.env` 是临时文件（gitignored），冒烟后已删除。这两个映射是当时的临时值，现行约定已改为 PG `9100` / Redis `9110`，见 §9。

## 6. 提交

```
491c1a4 chore(rename): sync lockfile root workspace name to fox-mall
22ae83c chore(rename): refresh lockfile and generated route types; reorder first-party telemetry assertion
a3a755c chore(rename): keep upstream patch bytes untouched
5bc53fc chore(rename): rebrand project identifiers, registry strings, docs and seed data
4ce88ea chore(rename): retarget dashboard virtual modules
254318f chore(rename): move workspace packages to the new scope
3a5027e (origin/main) Merge pull request #1 from Zcating/fix/windows-bootstrap
```

未推送、未合并、未开 PR。上面提交主题为便于阅读做了等价改写（把旧 scope 换成描述性说法），原文以 `git log` 为准。

## 7. 仍需业主处理的三步（本次未执行）

1. **GitHub 仓库改名**（`Zcating/mercur` → `Zcating/fox-mall`）：

   ```
   gh repo rename fox-mall --repo Zcating/mercur --yes
   gh repo view Zcating/fox-mall --json name,url
   ```

   然后在每个本地检出里同步远端 URL：

   ```
   git remote set-url origin git@github.com:Zcating/fox-mall.git
   git remote -v
   ```

2. **本地目录改名**（`fox-project\mercur` → `fox-project\fox-mall`）。必须先关闭所有占用该目录的进程/终端，再在上一级目录执行：

   ```
   cd C:\Users\zcati\Documents\project\fox-project
   Rename-Item mercur fox-mall
   ```

   （若该目录下的 worktree 注册路径需要保留，改名前先 `git worktree list` 记录，改名后对每个 worktree 执行 `git worktree repair`。）

3. **Orca 侧仓库注册路径更新**：在 Orca 里把仓库/工作区根从 `fox-project\mercur` 重新指向 `fox-project\fox-mall`，并检查现有 worktree（含本 lane 的 `orca\workspaces\mercur\rename-fox-mall`）是否需要重建或 `git worktree repair`。

> 另外两个需要业主拍板的点：`create-mercur-app` 是否需要改名（涉及 npm 发布），以及 `mercurjs` CLI 可执行名是否改成 `fox-mall`。

## 8. 复现冒烟的步骤（在本机上重跑）

```
docker start medusa-postgres medusa-redis
# 下面是冒烟当时的临时端口（5433 / 6380），现已改为 PG 9100 / Redis 9110，见 §9
# 本机端口为 5433 / 6380，写入 apps/api/.env：
#   DATABASE_URL=postgresql://postgres:postgres@localhost:5433/medusa-v2
#   REDIS_URL=redis://localhost:6380
cd apps/api && bunx medusa db:migrate && bun run seed
bun run dev            # api 9000；admin-test 7001；vendor 7002
```

## 9. 端口约定现状

§5 第 4 条与 §8 里的 `5433` / `6380` 都是冒烟当时的临时映射，保留原文是为了不改变当时的事实记录。仓库现行的本机开发端口约定是：

| 服务 | 本机端口 | 容器内端口 | 说明 |
| ---- | -------- | ---------- | ---- |
| Postgres | `9100` | `5432` | `fox-mall-postgres`（`postgres:16.13-alpine`）。本机 `5432` 已被别的项目占用，不要改回 `5432`。 |
| Redis | `9110` | `6379` | `fox-mall-redis`。旧的 `medusa-redis`（映射 `6380`）只停不删。 |
| perf 的 index 服务 | `9400` | — | `perf/README.md` 里为 Index 同步临时起的 API 服务，用 `PORT=9400`。它和 PG `9100` 是两回事，不要混用；`9200` 已被本机别的项目占用，`9000` 也被别的项目的容器占着，这两个都不要用。 |
| factory e2e 的 API | `9300` | — | `tools/factory` 的 e2e 栈（`bin/run-e2e.ts` 的 `API_PORT` 与 `e2e/stack.ts` 的 `FACTORY_API_PORT` 默认值）。环境变量覆盖能力保留，panel 仍是 `7100`。 |

仓库内引用这些端口的地方已按上表更新：`integration-tests/.env.test`（`DATABASE_URL` 与 `DB_PORT`）、`e2e-tests/.env.test`（`DB_PORT`）、`perf/README.md`（`DATABASE_URL`、`psql -p`、`PGPORT`、索引服务那条命令的 `PORT` 与 `REDIS_URL`）、`tools/factory`（e2e 栈的 `API_PORT` / `FACTORY_API_PORT` 默认值）。`packages/create-mercur-app` 之类生成新项目的默认值仍是 `5432`，那是通用默认，不是本机约定。
