# W7/W8 本地 compose 部署证据（`bun run deploy:local`）

本目录记录 `bun run deploy:local`（compose + Postgres/RLS）的验证输出：W7 原始验证（2026-12-24）与 W8 预置账号/seed upsert 重跑（2026-12-25）。结论与关键数值见 [`summary.md`](./summary.md)。

## 当前证据（W8，2026-12-25）

W8 变更预置账号（`admin@fox.dev` / `Abcd1234` 等）并把 seed 预置记录改为幂等 upsert；`compose.yaml` 结构未变。重跑使用 `docs/adr/evidence/deploy-local/verify-compose-accounts.mjs`（经 nginx `/api` 代理验证运营端/商户端/商城登录、角色、租户、旧账号/旧密码拒绝、测试账号需登录接口）。

- `empty-volume/`：隔离项目 `fox-mall-deploytest`（独立容器/网络/卷，高位端口 `18000/18010–18013`）从空卷重新运行；完成后已 `deploy:local:stop` 并仅清理隔离项目（`docker compose -p fox-mall-deploytest down -v`），无残留容器/卷；默认卷 `fox-mall_foxmall_pgdata` 未触碰。
- `default-stack/`：默认项目 `fox-mall` 在既有卷 `fox-mall_foxmall_pgdata`（W7 旧数据）上重跑；api 入口自动 `migrate → seed`，旧卷数据保留并升级为新账号定义，test-merchant 租户/资质/店铺资料/两头像账号写入完成；验证后已 `deploy:local:stop`（保留卷），无运行中容器。
- W7 原始输出移至 `empty-volume-w7/` 与 `default-stack-w7/`（含旧凭据，已标注历史归档，非当前账号）。

### `empty-volume/`（W8 隔离空卷）

| 文件 | 内容 |
|---|---|
| `deploy.log` | `FOX_COMPOSE_PROJECT=fox-mall-deploytest` 高位端口 `bun run deploy:local` 完整输出（构建、启动、健康检查、W8 新账号横幅） |
| `docker-ps.txt` | 5 个容器 healthy |
| `api-logs.txt` | api 容器日志：`applied migrations: 3`、`seed: platform tenant + test merchant tenant + 4 accounts + qualification + shop profile + 4 settings ready (migrations applied: 0)`、`outbox relay started` |
| `migrate-seed-idempotent.txt` | 容器内重复 `migrate.ts` / `scripts/seed.ts`：`applied migrations: 0`、`migrations applied: 0` |
| `http-checks.txt` | `verify-compose-accounts.mjs` 全 PASS（health、三端首页、三端 `/api` 登录、旧凭据 401、test-merchant 资质/店铺/商户接口） |
| `curl.txt` | 原始 curl：`/health/ready` 200、`admin@fox.dev` 200、旧 admin 401、support 旧密码 401、新密码 200、`13800000000` 200、`13900000000` 200 |
| `db-identities.txt` / `db-tenants.txt` / `db-qualifications.txt` | Postgres 查询：4 条新 IdP 记录（`admin@fox.dev` / `platform-support@foxmall.test` / `13800000000` / `13900000000`）、`tenant-test-merchant` + `platform`、`TEST-LIC-2026-0001` verified |
| `stop.log` | `deploy:local:stop` 输出（停止并移除容器/网络，保留卷） |
| `cleanup.txt` | `docker compose -p fox-mall-deploytest down -v`（仅清理隔离项目卷） |

### `default-stack/`（W8 默认项目 + 既有旧卷）

| 文件 | 内容 |
|---|---|
| `deploy.log` | 默认项目 `fox-mall`、默认端口 8000/8010–8013 `bun run deploy:local` 输出（W8 新账号横幅） |
| `ps.txt` | 5 个容器 healthy |
| `api-logs.txt` | api 容器日志：seed 新日志（`migrations applied: 0`，复用旧卷已应用迁移） |
| `postgres-logs.txt` | postgres 容器日志 |
| `verify.txt` | `verify-compose-accounts.mjs` 全 PASS（运营端 `admin@fox.dev`、商户端 `13900000000`、商城 `13800000000`、旧账号/旧密码 401） |
| `db-identities.txt` | IdP 表：旧 admin 行按固定 id 更新为 `admin@fox.dev` + 新密码哈希；support 更新密码哈希；新增 `13800000000` / `13900000000`；W7 旧 e2e 用户行仍保留 |
| `db-users.txt` / `db-tenants.txt` / `db-qualifications.txt` / `db-shop-profiles.txt` | 旧卷数据保留（e2e 租户/用户等）且新增 `tenant-test-merchant` active、资质 verified、店铺资料「测试商户」 |
| `stop.txt` | `deploy:local:stop` 输出（容器/网络移除、卷 `fox-mall_foxmall_pgdata` 保留） |

## W7 历史归档

- `empty-volume-w7/`、`default-stack-w7/` 为 W7 当时原始输出（含旧凭据 `platform-admin@foxmall.test` / `platform-admin-pass` / `platform-support-pass`）；顶部各有 README 说明历史性质。W7 记录中的停止/重启持久化、隔离项目清理细节见 `summary.md` 第 2/3 节（W8 未改变部署结构）。

## 环境

- Windows + PowerShell / Git Bash，Bun `1.4.5`、Node `26.15.1`
- Docker `29.1.2`（build `890dcca`）、Docker Compose `v2.40.3-desktop.1`
- 验证日期：W7 2026-12-24，W8 重跑 2026-12-25（容器日志 UTC 为 2026-12-24 16:xx）

## 复现（W8 账号冒烟）

```bash
# 隔离空卷
FOX_COMPOSE_PROJECT=fox-mall-deploytest FOX_POSTGRES_PORT=18000 FOX_API_PORT=18010 \
FOX_OPERATOR_PORT=18011 FOX_TENANT_PORT=18012 FOX_STOREFRONT_PORT=18013 bun run deploy:local
FOX_COMPOSE_PROJECT=fox-mall-deploytest FOX_POSTGRES_PORT=18000 FOX_API_PORT=18010 \
FOX_OPERATOR_PORT=18011 FOX_TENANT_PORT=18012 FOX_STOREFRONT_PORT=18013 bun run deploy:local:stop
docker compose -p fox-mall-deploytest down -v

# 默认项目（保留既有卷）
bun run deploy:local
bun docs/adr/evidence/deploy-local/verify-compose-accounts.mjs
bun run deploy:local:stop
```
