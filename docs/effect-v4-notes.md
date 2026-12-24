# Effect v4 实测 API 笔记（4.2.2）

> 核对日期：2026-12-24。来源：当日 npm registry（`bun pm view`）+ 已安装包内的 `dist/*.d.ts`、`src/*.ts`、`ai-docs/`。
> 本文只记录 4.2.2 真实存在的名字与用法；v3 记忆里不同之处以这里为准。Phase 1 的 M1–M5 按此编写。

## 1. 包与子路径

- `effect@4.2.2` 是单包多子路径：`effect`、`effect/schema`、`effect/sql`、`effect/http`、`effect/http-api`、`effect/testing`、`effect/process`、`effect/workflow`、`effect/observability` 等（见 `node_modules/effect/package.json` 的 `exports`）。
- v4 适配器是独立包，版本同为 `4.2.2`：`@effect/sql-pg`、`@effect/sql-pglite`、`@effect/platform-bun`、`@effect/platform-node`、`@effect/vitest`。
- `@effect/sql`（registry 最新 `0.52.1`）与 `@effect/platform`（最新 `0.97.2`）**没有 4.x**，是 v3 时代包，v4 项目不要装。
- 运行时：`bun run` / `bun test` 用 Bun 1.4.5，单测用 `vitest@5.1.2`（Node 26.15.1）跑在 Node 上。`@effect/platform-bun` 只在 Bun 运行时（`src/main.ts`）使用；vitest 里用 `@effect/platform-node` 的 `NodeServices.layer`。

## 2. 核心 Effect

```ts
import { Context, Effect, Layer, Schema } from "effect"

// 可复用函数：Effect.fn("名字")(function*(...) { ... }, 组合子) 生成命名 span。
// 注意：不要对 Effect.fn(...) 的结果再 .pipe，附加行为作为后续参数传入。
export const loadOrder = Effect.fn("Orders.load")(function*(id: OrderId) {
  yield* Effect.annotateCurrentSpan({ orderId: id })
  const order = yield* repo.findById(id)
  return order
}, Effect.catchTag("NotFound", () => Effect.fail(new OrderMissing({ id }))))

// 返回类型：Effect.fn.Return<A, E, R>
export const helper = Effect.fn("helper")(function*(n: number): Effect.fn.Return<number, MyError> {
  return n + 1
})

// 不希望产生 span 时用 Effect.fnUntraced(function*(...) { ... })
```

- 错误：`Schema.TaggedError<MyError>()("MyError", { field: Schema.String })`，可带第三参数 metadata（`{ httpApiStatus: 404 }`）。抛错：`return yield* new MyError({ ... })`。
- 错误处理：`Effect.catch((e) => Effect.succeed(...))`、`Effect.catchTag("Tag", handler)`、`Effect.catchTags({ Tag: handler })`、`Effect.catchReason("Parent", "Reason", onReason, onOther)`、`Effect.catchReasons(...)`、`Effect.match({ onFailure, onSuccess })`、`Effect.orDie`、`Effect.die`、`Effect.flip`。
- `Effect.try({ try: () => ..., catch: (cause) => new MyError({ cause }) })`、`Effect.tryPromise({ try: () => promise, catch: (cause) => new MyError({ cause }) })`。
- 并发/资源：`Effect.all(effects, { concurrency: "unbounded" | n })`、`Effect.forkChild`、`Effect.acquireRelease`、`Effect.addFinalizer`、`Effect.scoped`、`Deferred`、`Ref`、`Queue`、`Semaphore` 均存在。
- 时间：用 `DateTime` 与 `Clock`（`effect/testing` 的 `TestClock` 可推进）；不要直接 `Date.now()` 写在业务里。

## 3. Context.Service / Layer

```ts
import { Context, Effect, Layer } from "effect"

export class Readiness extends Context.Service<Readiness, {
  check(): Effect.Effect<ReadinessReport>
}>()("effect-ts/application/Readiness") {}

// 实现：Layer.effect(Service, Effect.gen(...))
export const ReadinessLive = Layer.effect(
  Readiness,
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    const check = Effect.fn("Readiness.check")(function*() { /* ... */ })
    return Readiness.of({ check })
  })
)

// 测试替身：Layer.mock(Service, 部分实现)；未实现的 Effect 成员一旦被调用会 defect。
const ReadinessOk = Layer.mock(Readiness, {
  check: () => Effect.succeed({ status: "ready", database: true })
})
```

- 组合：`Layer.provide` 隐藏提供者输出，`Layer.provideMerge` 保留；`Layer.unwrap(Effect<Layer>)` 用 Effect 动态构造 Layer；`Layer.launch(layer)` 启动长期运行层并处理中断（配 `BunRuntime.runMain` / `NodeRuntime.runMain` 做优雅停机）。
- `Context.Service` 用类 + 字符串 id；`Service.of({...})` 构造实例。没有 `Context.Tag`/`Effect.Service` 那套 v3 写法。
- `Config` 在 v4 是构造器大写：`Config.String("HOST")`、`Config.Port("PORT")`、`Config.Number`、`Config.Boolean`、`Config.Redacted("DATABASE_URL")`、`Config.Literals([...], "KEY")`、`Config.withDefault(...)`。在 `Effect.gen` 里直接 `yield*`。

## 4. SQL（`effect/sql` + 驱动包）

```ts
import { SqlClient, SqlError } from "effect/sql"
import { PgClient, PgMigrator } from "@effect/sql-pg"
import { PgliteClient, PgliteMigrator } from "@effect/sql-pglite"

// 驱动 layer
const PgLive = PgClient.layerConfig({ url: Config.Redacted("DATABASE_URL") })
const PgLiveFromValue = PgClient.layer({ url: Redacted.make(url), applicationName: "fox-mall" })
const PgliteLive = PgliteClient.layer() // 默认内存 PGlite

// 查询：tagged template，带泛型结果类型
const rows = yield* sql<{ readonly ok: number }>`SELECT 1 AS ok`
const insert = yield* sql`INSERT INTO ... VALUES (${a}, ${b})`
```

- 服务标签是 `SqlClient.SqlClient`（`yield* SqlClient.SqlClient`）。
- 错误在 `SqlError.SqlError` 通道；可用 `Effect.match` 转成状态而不炸。
- 类型化查询辅助（可选）：`SqlSchema.findAll({ Request, Result, execute })`、`SqlModel.makeRepository(Model, { tableName, spanPrefix, idColumn })`（见 `effect/ai-docs/src/40_sql/10_basics.ts`）。
- 迁移：
  - `PgMigrator.run({ loader: PgMigrator.fromFileSystem(dir), table? })` 返回 `Effect<ReadonlyArray<readonly [id, name]>, MigrationError | SqlError, SqlClient | PgClient | ChildProcessSpawner | FileSystem | Path>`；第二次运行返回 `[]`。
  - `PgMigrator.layer({ loader })` 在 layer 构造时跑迁移，错误含 `MigrationError | SqlError`。
  - `PgliteMigrator.run/layer` 同理，依赖 `SqlClient | FileSystem | Path`（不需要 PgClient）。
  - `fromFileSystem(dir)` 来自 `effect/sql/MigratorFileSystem`（两个 Migrator 都 re-export），读取 `<id>_<name>.ts|js|mjs|mts`，要求 `FileSystem` + `Path` 服务（vitest 用 `NodeServices.layer`，Bun 运行时用 `BunServices.layer`）。Windows 路径交给对应平台的 Path 服务，别用 `Path.layer` 的 POSIX 版本。
  - 迁移文件默认导出 `Effect<void, E, SqlClient>`（如 `export default Effect.gen(function*() { const sql = yield* SqlClient.SqlClient; yield* sql\`...\` })`）；迁移记录表默认名 `effect_sql_migrations`（列 `migration_id`、`name`、`created_at`）。
- `PgClient.layer` 的 `url` 是 `Redacted.Redacted`（用 `Redacted.make(...)` 或 `Config.Redacted`），不是裸字符串。

## 5. HTTP（`effect/http` + `effect/http-api`）

```ts
import {
  HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi
} from "effect/http-api"
import { HttpRouter, HttpServer } from "effect/http"

class HealthGroup extends HttpApiGroup.make("health")
  .add(HttpApiEndpoint.get("live", "/live", { success: LivenessReport }))
  .prefix("/health")
  .annotateMerge(OpenApi.annotations({ title: "Health" })) {}

class Api extends HttpApi.make("fox-mall-api")
  .add(HealthGroup)
  .annotateMerge(OpenApi.annotations({ title: "fox-mall API", version: "0.0.0" })) {}

const HealthHandlers = HttpApiBuilder.group(
  Api,
  "health",
  Effect.fn(function*(handlers) {
    const readiness = yield* Readiness
    return handlers.handleAll({ live: () => Effect.succeed({ status: "ok" as const }) })
  })
)

const HttpApiLive = HttpApiBuilder.layer(Api, { openapiPath: "/openapi.json" }).pipe(
  Layer.provide(HealthHandlers)
)
```

- 端点参数：`payload`（POST body / GET query）、`params`、`query`、`success`、`error`；错误类用 `Schema.TaggedError(..., { httpApiStatus: 503 })` 带状态码，内置错误在 `HttpApiError`。
- 启动：`HttpRouter.serve(appLayer)` 需要 `HttpServer`；`BunHttpServer.layer({ hostname, port, gracefulShutdownTimeout })` 提供 `HttpServer | HttpPlatform | Etag.Generator | BunServices`。`Layer.launch` + `BunRuntime.runMain` 处理 SIGINT/SIGTERM 并触发 scope 关闭（优雅停机）。
- 测试：
  - `HttpApiTest.groups(Api, ["health"])` 返回内存 typed client（与真实路由/编解码一致），搭配 `HttpServer.layerServices` + handlers layer。
  - `HttpRouter.toWebHandler(appLayer, { disableLogger: true })` 返回 `{ handler(request), dispose(), ready() }`，可直接用标准 `Request`/`Response` 测 HTTP 路由与 `/openapi.json`。
- 运行时日志：`HttpServer.HttpServer` 服务有 `address` 与 `HttpServer.formatAddress(address)`。

## 6. 平台包

- `@effect/platform-bun`：`BunHttpServer`、`BunRuntime.runMain`、`BunServices.layer`、`BunFileSystem`、`BunPath`、`BunHttpClient` 等。
- `@effect/platform-node`：`NodeServices.layer`（FileSystem/Path/ChildProcessSpawner/Stdio/Terminal）、`NodeHttpServer.layer`、`NodeRuntime.runMain`、`NodeHttpClient` 等。vitest（Node）里需要文件系统/路径/子进程服务时提供 `NodeServices.layer`。
- `BunHttpServer.layerTest` 只能在 Bun 运行时使用，不要在 Node 的 vitest 里用。

## 7. 测试（`@effect/vitest`）

```ts
import { assert, describe, it, layer } from "@effect/vitest"

it.effect("uses TestClock + TestConsole + Scope", () => Effect.gen(function*() { ... }))
it.live("uses live Clock/services", () => Effect.gen(function*() { ... }))
it.effect.prop("property", [Schema.Int], ([n]) => Effect.gen(function*() { ... }))
layer(SharedLayer)("suite", (it) => { it.effect("...", () => ...) })
```

- `it.effect` 自动提供 `Scope`、`TestClock`、`TestConsole`；测试睡眠/超时用 `TestClock.adjust(Duration)` / `TestClock.setTime(ms)`（`import { TestClock } from "effect/testing"`）。
- 涉及真实数据库/网络/定时器（如 testcontainers、PgClient 连接重试）的测试用 `it.live`，避免假时钟不前进导致挂起/告警。
- 属性测试：`it.effect.prop` 接受 `Schema` 或 `Arbitrary` 元组；也可直接用 `fast-check@5.0.1` 的 `fc.assert(fc.property(...))` 驱动纯函数。
- `Layer.mock(Service, partial)` 做服务替身；`assert` 是 Vitest chai 风格断言。

## 8. 本机实测坑

- **Windows + Docker 端口**：testcontainers `container.getHost()` 返回 `localhost`，`@effect/sql-pg` 在 Windows 上连 `localhost:<mapped>` 可能被解析到 `::1` 出现 `ECONNRESET`；连接串写 `127.0.0.1`（`container.getMappedPort(5432)`）稳定。
- **真实 Postgres 测试**：用 `it.live`，否则 `it.effect` 的 `TestClock` 会被连接/重试逻辑告警甚至挂起。
- **testcontainers@12.2.3**：核心包提供 `GenericContainer`、`Wait`；`postgres:16.13-alpine` 用 `Wait.forLogMessage("database system is ready to accept connections", 2)`。
- **Bun install 的 postinstall 阻断**：`testcontainers` 依赖链的 `protobufjs` postinstall 被 Bun 默认拦截，不影响运行；CI 里 `bun install --frozen-lockfile` 正常返回 0。
- **Bun 版本管理**：根 `package.json` 设 `"packageManager": "bun@1.4.5"`，本机 bun 1.5 会自动切到 1.4.5（实测 `bun install` 显示 `v1.4.5`）；CI 用 `oven-sh/setup-bun@v2` 固定 `bun-version: 1.4.5`。
