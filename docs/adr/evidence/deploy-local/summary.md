# W7 验证摘要：`bun run deploy:local`（compose + Postgres/RLS）

结论：`compose.yaml` 与 `deploy/Dockerfile.*` 已更新到 W4–W6 代码（含 `packages/web-storefront` 与 `web-storefront` 服务），新增根命令 `bun run deploy:local` / `bun run deploy:local:stop`。在隔离空卷项目与默认项目既有卷上均验证通过：镜像构建、Postgres 空卷迁移（含 `0003_closed_loop`）与幂等 seed、`/health/ready`、三端首页与 nginx `/api`、三端登录/注册/入驻/商户审核流程、停止保留卷、重启保留数据；默认卷 `fox-mall_foxmall_pgdata` 未删除；隔离测试项目已清理。`bun run ci`、`verify:openapi` 通过，`docs/openapi.json` 未变化；`bun run dev` 与 `bun run e2e:blackbox` 相关文件未改动（本轮未重跑，原因见下）。

## 1. 环境与变更范围

- 环境：Windows + Git Bash，Bun `1.4.5`，Node `26.15.1`，Docker `29.1.2`，Docker Compose `v2.40.3-desktop.1`。
- 代码：`compose.yaml`（新增 `web-storefront`，`api` 显式 `DB_DRIVER: postgres`，保留 `postgres:16.13-alpine`、卷 `foxmall_pgdata`、项目名 `fox-mall`、127.0.0.1 端口）、`deploy/Dockerfile.api`（补 `packages/web-storefront/package.json`）、`deploy/Dockerfile.web`（补 `packages/web-storefront` 源码与 `package.json`，并复制 `tsconfig.base.json` 供 Vite 构建读取，消除容器内 tsconfig 缺失警告）、`.env.example`（新增 `FOX_STOREFRONT_PORT=8013`）、`package.json`（`deploy:local` / `deploy:local:stop`）、`scripts/deploy-local.ts` / `scripts/deploy-local-stop.ts` / `scripts/deploy-compose.ts`。
- `docker compose config -q` 退出码 0；`--services` 输出：`postgres`、`api`、`web-tenant`、`web-operator`、`web-storefront`；配置摘要见 `compose-config.txt`。
- nginx 配置 `deploy/nginx/default.conf` 未改动（`/api/` 反代、SPA fallback、`/healthz` 三端复用）。

## 2. 空卷隔离验证（项目 `fox-mall-deploytest`）

隔离项目与独立卷 `fox-mall-deploytest_foxmall_pgdata`，高位端口 `18000/18010/18011/18012/18013`；日志位于 `empty-volume/`。

| 步骤 | 结果 | 证据 |
|---|---|---|
| 空卷 `bun run deploy:local` | 退出码 0；构建 `api` + `web-tenant` + `web-operator` + `web-storefront` 镜像；5 个容器全部 healthy；打印横幅 | `empty-volume/deploy.log`、`docker-ps.txt` |
| 空卷迁移与 seed | api 日志：`applied migrations: 3`（`baseline`、`phase1_schema`、`closed_loop`）、`seed: platform tenant + admin + support + 4 settings ready`、`outbox relay started` | `empty-volume/api-logs.txt`、`migrate-seed-idempotent.txt` |
| 幂等 seed / migrate | 重复执行 `seed.ts` 退出码 0（`migrations applied: 0`）；重复 `migrate.ts` 退出码 0（`applied migrations: 0`）；迁移表 1/2/3，RLS 表 37 张 | `empty-volume/migrate-seed-idempotent.txt` |
| `/health/ready` 与三端 | 直连 API `200 {"status":"ready","database":true}`；运营端/商户端/商城首页均 HTTP 200；三端 `/healthz` 200；三端 `/api/health/ready` 200（nginx 反代） | `empty-volume/http-checks.txt`、`curl.txt` |
| 三端可登录/访问（经 nginx `/api`） | HTTP 断言 24/24 PASS：运营端 `platform-admin@foxmall.test` 登录 200 + `/auth/me`（`platform_admin`）；商城 `/register` 注册消费者 200 + 登录 + `/auth/me`（`customer`）+ 地址簿 200；商城 `/api/storefront/home` 与 `/api/storefront/products` 200；商户端 `/apply` 公开 `POST /api/onboarding/applications` 200；运营端审核通过 200（application `approved`、tenant `active`）；商户管理员登录 200 + `/auth/me`（`merchant_admin`）+ `/api/merchant/products` 200；`/apply`、`/register`、`/products`、`/login` SPA 路由 200 | `empty-volume/http-checks.txt`、`http-checks.json`、`curl.txt` |
| `deploy:local:stop` | 退出码 0；容器与网络停止并移除；卷 `fox-mall-deploytest_foxmall_pgdata` 保留；停止后无容器、卷仍在 | `empty-volume/stop.log`、`after-stop.txt` |
| 停止后重新 `deploy:local` | 退出码 0；复用既有卷；api 日志 `applied migrations: 0` 与 seed 幂等；数据仍在：消费者/商户仍可登录、已通过入驻申请仍存在（3/3 PASS）；DB 迁移 1/2/3、users=4、RLS 表 37 | `empty-volume/redeploy.log`、`api-logs-after-restart.txt`、`post-restart-checks.txt`、`post-restart-db.txt` |
| 清理隔离项目 | `docker compose -p fox-mall-deploytest down -v` 退出码 0；无 `fox-mall-deploytest` 容器/卷/网络残留；`fox-mall_foxmall_pgdata` 仍在 | `empty-volume/cleanup.txt` |

## 3. 默认项目验证（项目 `fox-mall`，既有卷 `fox-mall_foxmall_pgdata`）

验证时宿主默认端口 `8010–8013` 被主仓已有的 `bun run dev` 演示栈占用（非本次任务启动，未停止、未干扰）；按协调器指示以高位端口 env 覆盖运行默认项目，项目名与卷保持默认，既有卷未被删除；日志位于 `default-stack/`。

| 步骤 | 结果 | 证据 |
|---|---|---|
| 验证前状态 | 无 `fox-mall` 容器；既有卷 `fox-mall_foxmall_pgdata` 存在（创建于 `2026-12-24T09:35:25Z`，W3 旧数据） | `default-stack/precheck.txt` |
| 默认项目 `bun run deploy:local`（`FOX_*_PORT=18000/18010–18013`，未设 `FOX_COMPOSE_PROJECT`） | 退出码 0；打印横幅（项目 `fox-mall`、数据卷 `fox-mall_foxmall_pgdata`、`bun run deploy:local:stop` 提示）；5 个容器全部 healthy | `default-stack/deploy.log`、`docker-ps.txt` |
| 旧卷迁移与 seed | api 日志：`applied migrations: 1`（在既有 W3 卷上应用 `0003_closed_loop`）、`seed: platform tenant + admin + support + 4 settings ready`、`outbox relay started`；迁移表 1/2/3；RLS 表 37 张；旧数据保留（tenants=3、users=6、identities=6、settings=4） | `default-stack/api-logs.txt`、`db-state.txt` |
| 三端与 API 冒烟（curl） | API `/health/ready` 200 `{"status":"ready","database":true}`；运营端/商户端/商城首页均 200；商城 `/api/health/ready` 200；商城 `/api/storefront/home` 200；`/api/storefront/products?limit=5` 200 且返回旧卷既有商品数据；运营端 `/api/auth/login`（平台管理员）200；`/apply`、`/register`、`/products`、`/login` 200 | `default-stack/curl.txt` |
| `deploy:local:stop` | 退出码 0；`fox-mall` 容器与网络移除；卷 `fox-mall_foxmall_pgdata` 保留；高位端口释放；主仓 dev 栈仍监听 `8010–8013`（未受影响） | `default-stack/stop.log`、`after-stop.txt` |

默认栈验证后已停止（`deploy:local:stop`），未保留运行中容器；`fox-mall_foxmall_pgdata` 卷保留。

## 4. 门禁与回归

| 检查 | 结果 | 证据 |
|---|---|---|
| `bun run typecheck` | 退出码 0（后端 + 三个前端 + e2e） | `gates.txt` |
| `bun run lint` | 退出码 0（仅既有 `require-yield` 警告，无错误） | `gates.txt` |
| `bun run verify:openapi` | 退出码 0（`docs/openapi.json` 与 `schema.d.ts` 无 diff） | `gates.txt` |
| scripts 临时严格 `tsc --noEmit` | 退出码 0（`scripts/deploy-compose.ts` / `deploy-local.ts` / `deploy-local-stop.ts`） | `gates.txt` |
| `bun run ci` | 退出码 0：typecheck + lint + build:web + test（effect-ts 12 files / 72 tests + 前端 22 tests）+ acceptance（7 个脚本全 PASS，`allPassed=true`） | `ci-output.txt` |
| `bun run dev` / `e2e:blackbox` | 相关文件未改动（`scripts/dev.ts`、`scripts/e2e-run.ts`、`e2e/`、`playwright.config.ts`）；本轮未重跑：`8010–8013` 被主仓已有 dev 演示栈占用且不能停止，未干扰该栈（验证结束时其仍在监听） | `git diff --name-only`、`default-stack/after-stop.txt` |

## 5. 遗留风险与注意

- compose 仍为本地形态：不含云 / K8s / 域名 TLS / 托管 Postgres 清单（仍待 owner 决定）。
- 旧卷兼容：W3 旧卷 `fox-mall_foxmall_pgdata` 上 `0003_closed_loop` 可正常应用、seed 幂等且旧数据保留；但迁移前建议备份卷，重置数据只能 `deploy:local:stop` 后显式 `docker volume rm fox-mall_foxmall_pgdata`，**不要对默认项目使用 `docker compose down -v`**，也不要删除其它项目/仓库的卷。
- `deploy:local` 与 `bun run dev` 共用宿主端口 `8000/8010–8013`（默认），不能同时运行；若端口被占用可用 `FOX_*_PORT` 覆盖，或先停止另一栈。
- 镜像构建需要联网拉取基础镜像/依赖（`oven/bun:1.4.5`、`nginx:1.27-alpine`、bun 依赖）；离线环境需预热镜像或构建缓存。
- Windows/Docker Desktop 与 Linux CI 的路径/权限/端口映射存在环境差异；本轮验证环境为 Windows + Docker Desktop 29.1.2。
- 前端构建仍有 chunk 体积提示（>500 kB）但非错误；`Dockerfile.web` 已复制 `tsconfig.base.json`，容器内 Vite 构建不再报 tsconfig 缺失警告。
- 本轮未重跑 `bun run e2e:blackbox`（三端 Playwright 60 步），原因为主仓 dev 栈占用端口且不可停止；相关文件未改动，`bun run ci` 中单元/验收测试通过。
