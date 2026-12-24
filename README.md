# fox-mall

以 Effect v4 重建的 B2B2C 多租户商城后端（Phase 0：仓库骨架 + 六组实验/ADR）。

- 架构决定见 `docs/adr/0001-rebuild-scope-and-layout.md`（清空旧 Mercur 实现，按 `domain / application / infra / transport` 分层重建后端）。
- 术语见 `GLOSSARY.md`，待 owner 决定的产品/部署选项见 `docs/choices-for-owner.md`。
- Effect v4（4.2.2）真实 API 笔记见 `docs/effect-v4-notes.md`。
- 当前范围：只有 `packages/effect-ts` 后端骨架；`packages/web-tenant`、`packages/web-operator` 由后续 worker 创建。Phase 1 的业务切片（M1–M5）尚未实现。

## 目录

```
packages/effect-ts/           后端唯一项目（Bun + Effect v4）
  src/domain/                 纯领域模型/规则（禁止 import application/infra/transport）
  src/application/            用例/服务接口（禁止 import infra 具体实现与 transport）
  src/infra/                  数据库、迁移、外部适配器（可依赖 application/domain）
  src/transport/              HTTP/API 路由与装配（可依赖 application/domain/infra）
  src/config/                 环境配置（Config）
  src/main.ts                 入口（启动 HTTP + 迁移 + 优雅停机）
  migrations/                 SQL 迁移文件（<id>_<name>.ts，默认导出 Effect）
  test/                       @effect/vitest 测试（PGlite 进程内 + 真 Postgres）
experiments/<id>/             六组 Phase 0 实验（各自独立 bun 包，不在根 workspace）
docs/adr/                     ADR 0001–0007
docs/adr/evidence/<id>/       实验与骨架的原始输出证据
docs/effect-v4-notes.md       Effect v4.2.2 API 实测笔记
.github/workflows/ci.yml      GitHub Actions（bun 1.4.5，跑 bun run ci）
```

## 前置

- Bun `1.4.5`（根 `package.json` 用 `packageManager: bun@1.4.5` 固定；CI 同样固定）
- Node `26.15.1`（vitest 测试运行在 Node 上）
- Docker（真 Postgres 测试用 testcontainers 启动 `postgres:16.13-alpine`；本机已有该镜像）

## 跑门禁

```bash
bun install
bun run ci         # typecheck + lint + test（test 含 PGlite 与真 Postgres 容器测试）
bun run typecheck  # 只 typecheck（strict + noUncheckedIndexedAccess + exactOptionalPropertyTypes 等）
bun run lint       # oxlint：no-restricted-imports 强制分层边界 + 禁止 any
bun run test       # 只测试
```

`bun run ci` 在 GitHub Actions（`.github/workflows/ci.yml`）同样执行；ubuntu runner 自带 Docker，真 Postgres smoke 测试会拉起随机端口的容器。

### 分层边界的机械强制

`.oxlintrc.json` 用 `no-restricted-imports` 按目录拦截越层 import：

- `src/domain/**` 禁止 import application / infra / transport / config、HTTP/SQL/平台包；
- `src/application/**` 禁止 import infra / transport / config、HTTP/SQL 驱动/平台包；
- `src/infra/**` 禁止 import transport、http-api、fastify；
- `src/config/**` 禁止 import application/infra/transport 与 HTTP/SQL 驱动。

越层样例与实测拦截输出见 `docs/adr/evidence/skeleton/lint-boundary-violation.txt`。

## 启动后端骨架

1. 起一个本地 Postgres（随机宿主端口，避免与其它项目的容器冲突）：

```bash
docker run --rm -d --name fox-mall-pg \
  -p 127.0.0.1::5432 \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=fox_mall \
  postgres:16.13-alpine
docker port fox-mall-pg 5432/tcp     # 取映射出的 127.0.0.1:<port>
```

2. 设置环境变量（参考 `.env.example`）并启动：

```bash
export DATABASE_URL=postgres://postgres:postgres@127.0.0.1:<port>/fox_mall
export PORT=8080                      # 可选；fox-mall 用 80xx，避开 7000/7030/9000/9230
bun run --cwd packages/effect-ts dev
```

3. 验证：

```bash
curl http://127.0.0.1:8080/health/live     # {"status":"ok"}
curl http://127.0.0.1:8080/health/ready    # {"status":"ready","database":true}；数据库不可用返回 503
curl http://127.0.0.1:8080/openapi.json    # HttpApi 生成的 OpenAPI 文档
```

启动时 `DatabaseLive` 会先跑 `migrations/` 下的迁移（空库幂等，重放无副作用）；`Ctrl+C` / SIGTERM 由 `BunRuntime.runMain` + `Layer.launch` 触发优雅停机（等待 `gracefulShutdownTimeout` = 10s 让在途请求结束）。也可以单独跑迁移：`bun run --cwd packages/effect-ts migrate`。

## 实验（不属于 `bun run ci`）

每个实验是 `experiments/<id>/` 下的独立 bun 包（不在根 `workspaces` 中，依赖精确 pin，各自 `bun.lock`），避免 v3/v4 等依赖冲突。进入实验目录安装并按其 `README.md` 运行：

```bash
cd experiments/e1-version-compat && bun install && bun run <script>
```

| 实验 | 主题 | ADR | 证据 |
|---|---|---|---|
| `experiments/e1-version-compat` | Effect v4/v3、SQL 层、HTTP 层与工具链兼容 | `docs/adr/0002-version-and-ecosystem.md` | `docs/adr/evidence/e1-version-compat/` |
| `experiments/e2-tenant-isolation` | 租户隔离：RLS vs 应用层强制 | `docs/adr/0003-tenant-isolation.md` | `docs/adr/evidence/e2-tenant-isolation/` |
| `experiments/e3-inventory-concurrency` | 最后一件库存 100 并发 | `docs/adr/0004-inventory-concurrency.md` | `docs/adr/evidence/e3-inventory-concurrency/` |
| `experiments/e4-payment-callback` | 支付回调幂等/乱序/坏签名/30 分钟故障 | `docs/adr/0005-payment-callback.md` | `docs/adr/evidence/e4-payment-callback/` |
| `experiments/e5-ledger` | 复式账本属性测试（≥10 万随机操作） | `docs/adr/0006-ledger.md` | `docs/adr/evidence/e5-ledger/` |
| `experiments/e6-event-delivery` | outbox vs 直接调用、故障补偿与重放 | `docs/adr/0007-event-delivery.md` | `docs/adr/evidence/e6-event-delivery/` |

## 待补（Phase 1）

- 本 README 的「5 分钟 demo」：M1–M5 业务切片完成后由 Phase 1 worker 补全登录、商品/订单、商户审核、对账等演示步骤。
- 业务表迁移（当前 `migrations/0001_baseline.ts` 只建系统元数据表 `app_meta`，不建业务表）。
- 优雅停机的在途请求排空细节、可观测性与部署 compose（见 `docs/choices-for-owner.md`）。
