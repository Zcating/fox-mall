# effect-ts（fox-mall 后端骨架）

后端唯一项目，依赖精确 pin（Effect `4.2.2` + `@effect/sql-pg` / `@effect/sql-pglite` / `@effect/platform-bun` / `@effect/platform-node` / `@effect/vitest` 均 `4.2.2`）。只含可运行基础设施，不含 Phase 1 业务。

## 脚本

```bash
bun run typecheck          # tsc --noEmit（strict 全开）
bun run test               # vitest：health HTTP、PGlite 迁移、真 Postgres 迁移（testcontainers）
bun run test:pg            # 只跑真 Postgres 容器测试
bun run dev                # bun run src/main.ts（需要 DATABASE_URL）
bun run start              # 同 dev
bun run migrate            # bun run src/infra/db/migrate.ts（需要 DATABASE_URL）
```

根目录 `bun run ci` 会按 workspace filter 调用本包的 `typecheck` 与 `test`，并由根 oxlint 做分层边界检查。

## 分层

- `src/domain`：纯领域 schema/类型（`Health` 探针结果）；不依赖任何基础设施。
- `src/application`：`Readiness` 服务接口；不知道 infra/transport。
- `src/infra`：Postgres（`PgClient`）、迁移运行器（`PgMigrator` / `PgliteMigrator` + `migrations/`）、`ReadinessLive` 实现；可依赖 application/domain/config。
- `src/transport`：`HttpApi` 定义（`/health/live`、`/health/ready`、`/openapi.json`）、handlers、Bun HTTP server 装配。
- `src/config`：`AppConfig`（HOST/PORT/DATABASE_URL/PAYMENT_PROVIDER/MERCHANT_OF_RECORD）。
- `src/main.ts`：组装 `AppConfig` + `ReadinessLive` + `BunHttpServer` + `BunServices`，用 `Layer.launch` + `BunRuntime.runMain` 启动/优雅停机。

## 迁移

`migrations/0001_baseline.ts` 默认导出 `Effect<void, never, SqlClient>`，通过 `PgMigrator.fromFileSystem` 加载（文件名 `<id>_<name>.ts`，按 id 升序）。`run` 重复执行返回 `[]`，记录表默认 `effect_sql_migrations`。空库启动服务时 `DatabaseLive` 会先应用迁移再提供 `SqlClient`。新增迁移直接加 `migrations/000N_<name>.ts` 即可。

## 测试基础

- `test/health.test.ts`：`@effect/vitest` + `HttpApiTest.groups`（内存 typed client）+ `HttpRouter.toWebHandler`（真实路由 + `/openapi.json`）。
- `test/migrations.pglite.test.ts`：`PgliteClient.layer()` 进程内 PGlite，空库迁移 → 二次重跑 `[]` → 查询 `app_meta` 与 `effect_sql_migrations`。
- `test/migrations.postgres.test.ts`：testcontainers 起 `postgres:16.13-alpine`（随机宿主端口），同样的迁移/幂等/查询断言；需要 Docker。
- 真实网络/数据库测试用 `it.live`（`it.effect` 自带 TestClock，不推进假时钟）。
