# W7 本地 compose 部署证据（`bun run deploy:local`）

本目录记录 W7「本地部署命令 `bun run deploy:local`（compose + Postgres/RLS）」的完整验证输出。结论与关键数值见 [`summary.md`](./summary.md)，原始日志按验证类型分目录存放。

## 环境

- Windows + Git Bash（`C:\Program Files\Git\bin\bash.exe`），工作目录 `C:\Users\zcati\orca\workspaces\fox-mall\deploy-local`（分支 `feat/deploy-local`）
- Bun `1.4.5`、Node `26.15.1`
- Docker `29.1.2`（build `890dcca`）、Docker Compose `v2.40.3-desktop.1`
- 验证日期：2026-12-25（容器日志时间戳为 UTC，2026-12-24 16:xx UTC）

## 目录

```
compose-config.txt               docker compose config --services / -q / 关键字段摘要
gates.txt                        typecheck / lint / verify:openapi / scripts 临时严格 tsc
ci-output.txt                    bun run ci 完整输出（typecheck → lint → build:web → test → acceptance）
empty-volume/                    隔离空卷验证（项目 fox-mall-deploytest，高位端口，验证后已清理）
  deploy.log                     首次 deploy:local 完整输出（构建、启动、健康检查、横幅）
  docker-ps.txt                  docker compose ps -a / docker ps / docker volume ls
  api-logs.txt                   api 容器日志（migrations applied: 3、seed、outbox relay）
  postgres-logs.txt              postgres 容器日志
  migrate-seed-idempotent.txt    重复 seed / migrate 幂等输出 + 迁移表 + RLS 表数量
  http-checks.txt / .json        HTTP 断言（24/24 PASS，含三端、nginx /api、登录/注册/入驻流程）
  curl.txt                       关键 curl 原始响应（health ready、三端首页、/api 反代、登录）
  data-marker.json               本次注册的消费者/商户/申请 ID（用于重启后校验）
  stop.log                       deploy:local:stop 输出（保留卷）
  after-stop.txt                 停止后容器为空、卷仍在
  redeploy.log                   停止后再次 deploy:local（复用卷、幂等迁移/seed）
  docker-ps-after-restart.txt    重启后容器 healthy 与卷仍在
  api-logs-after-restart.txt     重启后 api 日志（migrations applied: 0、seed）
  post-restart-checks.txt        重启后消费者/商户仍可登录、入驻申请仍存在（3/3 PASS）
  post-restart-db.txt            重启后迁移表、用户数、RLS 表数
  cleanup.txt                    仅清理隔离项目（docker compose -p fox-mall-deploytest down -v）
default-stack/                   默认项目验证（项目 fox-mall，既有卷 fox-mall_foxmall_pgdata，高位端口）
  precheck.txt                   验证前无 fox-mall 容器、既有卷存在
  deploy.log                     默认项目 deploy:local 输出（在旧卷上应用迁移 0003 并 seed）
  docker-ps.txt                  5 个容器全部 healthy（三端 + api + postgres）与卷仍在
  api-logs.txt                   api 容器日志（applied migrations: 1、seed、outbox relay）
  postgres-logs.txt              postgres 容器日志
  db-state.txt                   迁移表 1/2/3、RLS 表 37、旧数据保留（tenants/users/identities/settings）
  curl.txt                       关键 curl（health、三端 200、nginx /api、storefront 公开数据、平台管理员登录）
  stop.log                       deploy:local:stop 输出（保留卷）
  after-stop.txt                 停止后容器/网络为空、卷仍在、高位端口释放、8010–8013 的 dev 栈仍监听
```

## 隔离与端口说明

- 默认项目的宿主端口 `8000/8010/8011/8012/8013` 在验证时被主仓一个已在运行的 `bun run dev` 演示栈（非本次任务启动）占用；按协调器要求未停止、未干扰该进程。
- 空卷验证使用独立项目 `FOX_COMPOSE_PROJECT=fox-mall-deploytest`（独立容器/网络/卷 `fox-mall-deploytest_foxmall_pgdata`）与高位端口 `18000/18010/18011/18012/18013`，验证结束后只清理该项目自身的容器、卷、网络（`cleanup.txt`）。
- 默认项目 `fox-mall` 的验证使用同一组高位端口环境变量（`FOX_POSTGRES_PORT=18000 FOX_API_PORT=18010 FOX_OPERATOR_PORT=18011 FOX_TENANT_PORT=18012 FOX_STOREFRONT_PORT=18013`），项目名与数据卷仍为默认的 `fox-mall` / `fox-mall_foxmall_pgdata`；验证后已用 `deploy:local:stop` 停止栈并保留卷，`fox-mall_foxmall_pgdata` 未被删除。
- 验证完成后无任何 `fox-mall-deploytest` 或 `fox-mall` 容器/网络/卷残留（默认卷 `fox-mall_foxmall_pgdata` 按既有数据保留）。

## 复现

```bash
# 隔离空卷
FOX_COMPOSE_PROJECT=fox-mall-deploytest \
FOX_POSTGRES_PORT=18000 FOX_API_PORT=18010 FOX_OPERATOR_PORT=18011 FOX_TENANT_PORT=18012 FOX_STOREFRONT_PORT=18013 \
bun run deploy:local
FOX_COMPOSE_PROJECT=fox-mall-deploytest \
FOX_POSTGRES_PORT=18000 FOX_API_PORT=18010 FOX_OPERATOR_PORT=18011 FOX_TENANT_PORT=18012 FOX_STOREFRONT_PORT=18013 \
bun run deploy:local:stop
docker compose -p fox-mall-deploytest down -v   # 仅清理隔离项目，绝不对 fox-mall 使用 down -v

# 默认项目（端口被占用时用高位端口覆盖；保留既有卷）
FOX_POSTGRES_PORT=18000 FOX_API_PORT=18010 FOX_OPERATOR_PORT=18011 FOX_TENANT_PORT=18012 FOX_STOREFRONT_PORT=18013 \
bun run deploy:local
FOX_POSTGRES_PORT=18000 FOX_API_PORT=18010 FOX_OPERATOR_PORT=18011 FOX_TENANT_PORT=18012 FOX_STOREFRONT_PORT=18013 \
bun run deploy:local:stop
```
