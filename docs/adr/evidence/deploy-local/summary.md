# W7/W8 验证摘要：`bun run deploy:local`（compose + Postgres/RLS）

结论：

- W7（2026-12-24）：`compose.yaml` 与 `deploy/Dockerfile.*` 纳入 `web-storefront`，新增 `bun run deploy:local` / `bun run deploy:local:stop`；隔离空卷项目与默认项目既有卷均验证通过（构建、迁移、幂等 seed、`/health/ready`、三端首页与 nginx `/api`、登录/注册/入驻/审核、停止保留卷；隔离项目已清理；默认卷 `fox-mall_foxmall_pgdata` 未删除）。
- W8（2026-12-25）：预置账号改为 `admin@fox.dev` / `Abcd1234`（平台管理员）、`platform-support@foxmall.test` / `Abcd1234`（平台客服）、`13800000000` / `Abcd1234`（商城测试消费者）、`13900000000` / `Abcd1234`（商户端测试商户管理员，商户 `test-merchant`）；旧 `platform-admin@foxmall.test` / `platform-admin-pass` / `platform-support-pass` 失效。seed 预置记录改为按固定 id 幂等 upsert；`compose.yaml` 结构未变。在隔离空卷与默认项目既有旧卷上重新运行 `bun run deploy:local` 均通过：api 入口 `migrate → seed` 自动升级账号、写入测试商户/资质/店铺资料，旧卷其它数据保留；三端经 nginx `/api` 登录、角色/租户与需登录接口全部通过（23/23 PASS），旧凭据 401；隔离项目已清理、默认栈已停止且保留既有卷。W7 原始输出移入 `empty-volume-w7/` / `default-stack-w7/` 并标注历史归档（含旧凭据，非当前账号）。

## 1. 环境与变更范围

- 环境：Windows，Bun `1.4.5`，Node `26.15.1`，Docker `29.1.2`，Docker Compose `v2.40.3-desktop.1`。
- W7 代码：`compose.yaml`（新增 `web-storefront`，`api` 显式 `DB_DRIVER: postgres`，保留 `postgres:16.13-alpine`、卷 `foxmall_pgdata`、项目名 `fox-mall`、127.0.0.1 端口）、`deploy/Dockerfile.api`、`deploy/Dockerfile.web`、`.env.example`、`package.json`、`scripts/deploy-local.ts` / `deploy-local-stop.ts` / `deploy-compose.ts`。
- W8 变更：`packages/effect-ts/scripts/seed.ts`（固定 id upsert、4 账号 + `tenant-test-merchant`/`test-merchant` 资质 verified/`shop_profiles`）、登录 UI 提示/placeholder、scripts/e2e/accepted 凭据、文档与证据；未修改 `compose.yaml` 结构、后端业务 API/OpenAPI。
- `docker compose config -q` 退出码 0；`--services`：`postgres`、`api`、`web-tenant`、`web-operator`、`web-storefront`；nginx 配置 `deploy/nginx/default.conf` 未变。

## 2. W8 重跑：隔离空卷（项目 `fox-mall-deploytest`）

独立项目与卷 `fox-mall-deploytest_foxmall_pgdata`，高位端口 `18000/18010–18013`；日志位于 `empty-volume/`。

| 步骤 | 结果 | 证据 |
|---|---|---|
| 空卷 `bun run deploy:local` | 退出码 0；构建镜像、5 个容器 healthy、横幅显示 W8 新账号 | `empty-volume/deploy.log`、`docker-ps.txt` |
| 空卷迁移与 seed | api 日志：`applied migrations: 3`、`seed: platform tenant + test merchant tenant + 4 accounts + qualification + shop profile + 4 settings ready (migrations applied: 0)`、`outbox relay started` | `empty-volume/api-logs.txt` |
| 幂等 migrate / seed | 容器内重复 `migrate.ts` / `scripts/seed.ts` 均退出码 0（`applied migrations: 0`、`migrations applied: 0`） | `empty-volume/migrate-seed-idempotent.txt` |
| 账号与接口断言（经 nginx `/api`） | `verify-compose-accounts.mjs` 23/23 PASS：`/health/ready`、三端首页、运营端 `admin@fox.dev`/`Abcd1234` 200（`platform-admin-user`、`platform_admin`、`/auth/me` 200）；旧 `platform-admin@foxmall.test` 401；平台客服旧密码 401、`platform-support@foxmall.test`/`Abcd1234` 200；商城 `13800000000`/`Abcd1234` 200（`test-customer-user`、`customer`、tenant `platform`）+ `/api/storefront/addresses|cart|orders` 200；商户端 `13900000000`/`Abcd1234` 200（`test-merchant-admin-user`、`merchant_admin`、tenant `tenant-test-merchant`/`test-merchant`）+ `/api/merchant/products|orders|shop-profile|finance/balance` 200 | `empty-volume/http-checks.txt`、`curl.txt` |
| DB 状态 | IdP 4 行（`admin@fox.dev`、`platform-support@foxmall.test`、`13800000000`、`13900000000`）；租户 `platform` + `tenant-test-merchant`（`test-merchant`「测试商户」active）；资质 `TEST-LIC-2026-0001` verified | `empty-volume/db-identities.txt`、`db-tenants.txt`、`db-qualifications.txt` |
| `deploy:local:stop` + 清理隔离项目 | 停止退出码 0；`docker compose -p fox-mall-deploytest down -v` 退出码 0；无 `fox-mall-deploytest` 容器/卷/网络残留 | `empty-volume/stop.log`、`cleanup.txt` |

## 3. W8 重跑：默认项目既有卷（项目 `fox-mall`，卷 `fox-mall_foxmall_pgdata`）

校验时宿主端口空闲，使用默认项目名/默认端口 `8000/8010–8013`；日志位于 `default-stack/`。

| 步骤 | 结果 | 证据 |
|---|---|---|
| 旧卷 `bun run deploy:local` | 退出码 0；复用既有卷 `fox-mall_foxmall_pgdata`，5 个容器 healthy | `default-stack/deploy.log`、`ps.txt` |
| 旧卷 seed upsert | api 日志：`applied migrations: 0`、`seed: platform tenant + test merchant tenant + 4 accounts + qualification + shop profile + 4 settings ready (migrations applied: 0)`、`outbox relay started` | `default-stack/api-logs.txt`、`postgres-logs.txt` |
| 旧账号升级与旧数据保留 | IdP 表：`idp-platform-admin` 已更新为 `admin@fox.dev` + 新哈希、`idp-platform-support` 更新哈希、`idp-test-customer` / `idp-test-merchant-admin` 新增；W7 旧 e2e 用户/租户/资质仍保留；`tenant-test-merchant` active、资质 `TEST-LIC-2026-0001` verified、`shop_profiles`「测试商户」写入 | `default-stack/db-identities.txt`、`db-users.txt`、`db-tenants.txt`、`db-qualifications.txt`、`db-shop-profiles.txt` |
| 账号与接口断言（经 nginx `/api`） | `verify-compose-accounts.mjs` 23/23 PASS；`admin@fox.dev`、`13900000000`、`13800000000` 均可登录并访问需登录接口；旧 `platform-admin@foxmall.test` 401；平台客服旧密码 401 / 新密码 200 | `default-stack/verify.txt` |
| `deploy:local:stop` | 退出码 0；容器与网络移除；卷 `fox-mall_foxmall_pgdata` 保留 | `default-stack/stop.txt` |

验证后无 `fox-mall` / `fox-mall-deploytest` 运行中容器；默认卷 `fox-mall_foxmall_pgdata` 保留，`fox-mall-deploytest_foxmall_pgdata` 已删除；除本验证外未触碰其它项目容器/卷。

## 4. W7 历史记录（2026-12-24，原始输出归档于 `empty-volume-w7/`、`default-stack-w7/`）

- 隔离空卷 `fox-mall-deploytest`：W7 曾验证 5 容器 healthy、空卷迁移 3 个、幂等 seed、`/health/ready` + 三端首页/`/healthz`/`/api/health/ready`、24/24 HTTP 断言（旧账号登录、注册、入驻申请/审核、商户登录与商品接口）、停止保留卷、重启数据保留、`down -v` 清理。
- 默认项目 `fox-mall`：W7 曾在既有卷上应用 `0003_closed_loop`、验证旧数据保留与 curl 冒烟、停止保留卷。W7 原始文件（含旧凭据）位于 `-w7` 归档目录，其 README 已注明历史性质与当前账号位置。

## 5. 门禁与回归（W8）

| 检查 | 结果 | 证据 |
|---|---|---|
| `bun run ci` | 退出码 0：typecheck（后端 + 三前端 + e2e）→ lint → build:web → test → acceptance（8 个脚本含新增 `seed-accounts`，`allPassed=true`） | `docs/adr/evidence/credentials/ci-output.txt`、`docs/adr/evidence/phase1/summary.md` |
| `bun run verify:openapi` | 退出码 0（`docs/openapi.json` 103 paths、`schema.d.ts` 无 diff） | `docs/adr/evidence/credentials/verify-openapi.txt` |
| `bun run e2e:blackbox` ×2 | 连续两次从空 `.data/pglite` 退出码 0（Run 1 71.3s，Run 2 90.4s；Playwright 1 passed / 60 steps） | `docs/adr/evidence/closed-loop/summary.md`、`run-meta.json`、`run-1-meta.json`、`run-2-meta.json` |
| `bun run demo` | 退出码 0（`admin@fox.dev` 登录；`demo.txt` 已更新） | `docs/adr/evidence/phase1/demo.txt` |
| `bun run dev` 冒烟 + 手机号/邮箱登录 UI | 空 `.data/pglite` seed 两次幂等；三端登录与 API 检查全 PASS；真实 Chromium 三端 `/login` 输入 `admin@fox.dev` / `13900000000` / `13800000000` + `Abcd1234` 提交成功 | `docs/adr/evidence/credentials/`（`fresh-seed` 等）、`docs/adr/evidence/closed-loop/dev-stack.txt` |

## 6. 遗留风险与注意

- compose 仍为本地形态（不含云 / K8s / 域名 TLS / 托管 Postgres 清单）。
- 旧卷升级：seed upsert 只更新预置固定 id / `tenant-test-merchant` 相关行，不改动其它商户数据与 `platform_settings`；迁移前仍建议备份卷；重置数据只能 `deploy:local:stop` 后显式 `docker volume rm fox-mall_foxmall_pgdata`，**不要对默认项目使用 `docker compose down -v`**，也不要删除其它项目/仓库的卷。
- `deploy:local` 与 `bun run dev` 共用宿主端口 `8000/8010–8013`（默认），不能同时运行；端口占用可用 `FOX_*_PORT` 覆盖或先停另一栈。
- 镜像构建需要基础镜像/依赖缓存；离线环境需预热镜像或构建缓存。
- W8 重跑期间停止了主仓遗留的空闲 `bun run dev` 进程（占用 8010–8013），以便进行 `dev`/`e2e:blackbox` 验证；未触碰其它容器/卷。
