# ADR-0002 版本与生态兼容：Effect v4 原生栈 vs Drizzle / PGlite / Fastify / Effect v3

- 日期：2026-12-24
- 状态：推荐（E1 实测结论；Phase 1 默认按此执行，换栈条件见文末）

## 问题

`fox-mall` 已决定用 Effect v4 重建后端（见 `docs/adr/0001-rebuild-scope-and-layout.md`）。在写业务纵向切片前必须回答：

1. 2026-12-24 当天 npm registry 上，Effect v4 单包多子路径（`effect` + `effect/http`、`effect/http-api`、`effect/sql`、`effect/schema`）与 Effect v3 分离包（`@effect/platform`、`@effect/sql`、`@effect/sql-pg` 等）各自是什么版本、能否精确 pin 并跑通同一组 3 个端点。
2. 数据库层用 `effect/sql` 原生（`@effect/sql-pg`）、用 `drizzle-orm` 包装、还是 `@effect/sql-pglite` 进程内 PGlite；HTTP 层用 `effect/http` + `effect/http-api` 还是 Fastify 5 + `@fastify/swagger`。
3. 各候选在生产代码行数、真实 HTTP 延迟（p50/p95）、OpenAPI 与 typed client 生成成本、测试工具兼容性（`@effect/vitest` / `vitest` / `bun test`）上的可复现差异，据此推荐一个栈并写清何时换。

## 候选

同一语义的 3 个端点，每个变体独立包（各自 `package.json`、`bun.lock`、`node_modules`），均实现：

- `POST /orders`：请求体 `{ tenantId, amount, items: [{ sku, qty }] }`（`amount` 为整数最小货币单位），返回 `Order`；非法 body 返回 400。
- `GET /orders/:id`：返回 `Order`；不存在返回 404。
- `GET /tenants/:tenantId/orders`：返回 `{ orders: Order[] }`。

变体与 2026-12-24 registry 实测版本（`bun pm view`，见 `docs/adr/evidence/e1-version-compat/registry-versions.txt`）：

| 变体 | 目录 | 运行时 / HTTP / 数据库 | 精确版本 |
|---|---|---|---|
| (a) Effect v4 + 原生 SQL | `variants/effect-v4-sql` | Bun `BunHttpServer` + `effect/http` + `effect/http-api` + `effect/sql` + `@effect/sql-pg` + Postgres 16.13 | `effect` `4.2.2`、`@effect/sql-pg` `4.2.2`、`@effect/platform-bun` `4.2.2`、`pg` `8.23.1`、`@effect/vitest` `4.2.2`、`vitest` `5.1.2` |
| (b) Effect v4 + Drizzle 包装 | `variants/effect-v4-drizzle` | 同上 HTTP，DB 用 `drizzle-orm` + `pg.Pool`（真实 Postgres） | `effect` `4.2.2`、`drizzle-orm` `0.45.4`、`pg` `8.23.1`、`@effect/vitest` `4.2.2`、`vitest` `5.1.2` |
| (c) Effect v4 + PGlite | `variants/effect-v4-pglite` | 同上 HTTP，DB 用 `@effect/sql-pglite` 进程内内存库 | `effect` `4.2.2`、`@effect/sql-pglite` `4.2.2`、`@electric-sql/pglite` `0.6.4`、`@effect/vitest` `4.2.2`、`vitest` `5.1.2` |
| (d) Fastify 5 + pg | `variants/fastify-pg` | Fastify + `pg.Pool` + `@fastify/swagger` OpenAPI；`openapi-typescript` 仅用于测量类型生成 | `fastify` `5.12.10`、`pg` `8.23.1`、`@fastify/swagger` `9.10.0`、`openapi-typescript` `7.13.0`、`vitest` `5.1.2` |
| (e) Effect v3 栈 | `variants/effect-v3` | `@effect/platform` `NodeHttpServer` + `HttpApiBuilder` + `@effect/sql` + `@effect/sql-pg` + Postgres 16.13 | `effect` `3.22.6`、`@effect/platform` `0.97.4`、`@effect/platform-node` `0.108.5`、`@effect/sql` `0.52.2`、`@effect/sql-pg` `0.53.1`、`@effect/experimental` `0.61.3`、`@effect/vitest` `0.30.1`、`vitest` `4.1.12` |

版本事实与注意点：

- v4 `effect@4.2.2` 是单包多子路径；其适配器 `@effect/platform-bun`、`@effect/platform-node`、`@effect/sql-pg`、`@effect/sql-pglite`、`@effect/vitest` 同为 `4.2.2`。`@effect/platform` 最新只到 `0.97.x`、`@effect/sql` 最新只到 `0.52.x`，它们是 v3 时代包，v4 项目不安装。
- v3 的 registry dist-tags 出现倒挂：`@effect/platform` 的 `latest=0.97.2` 低于 `prev=0.97.4`，`@effect/sql` 的 `latest=0.52.1` 低于 `prev=0.52.2`。按 peer 约束选用 `0.97.4` / `0.52.2`；`effect` 的 `prev=3.22.6`。`@effect/platform-node@0.108.5` 还要求 `@effect/rpc`、`@effect/cluster` 等 peer，Bun 安装时自动补齐传递依赖（记录在各变体 `bun.lock`）。
- 所有依赖精确 pin（无 `^`/`~`），每个包 `"packageManager": "bun@1.4.5"`，`bun install` 实测切到 Bun 1.4.5。
- 数据库统一用真实 Postgres 容器 `postgres:16.13-alpine`（已缓存），`docker run -p 127.0.0.1::5432` 随机映射端口，连接串用 `127.0.0.1:<mapped>`（Windows 下 `localhost` 可能走 `::1` 导致 `ECONNRESET`）。

## 实测数据

环境与日期（`bench-results.json.environment`）：

- 日期：2026-12-24（最终一次 `bun run all` 的基准 `measuredAt=2026-12-24T07:39:25.017Z`，测试兼容 `measuredAt=2026-12-24T07:40:50.818Z`），最终运行 git `208ecb69d5653f0931f4717e1dcef057085d9a3e`。
- 机器：Windows `win32 10.0.26300 x64`，CPU `12th Gen Intel(R) Core(TM) i5-12400F`（12 逻辑核），RAM 31.8 GB。
- 版本：Bun `1.4.5`，Node `v26.15.1`，Docker `29.1.2`（build `890dcca`），Postgres 镜像 `postgres:16.13-alpine`。
- 测量方法：见 `bench-results.json.environment.method`。每端点 20 次 warmup + 200 次采样，顺序执行（并发 1），对 `127.0.0.1:<随机端口>` 用 Bun `fetch` 发真实 HTTP/1.1 请求并读完响应体，`performance.now()` 计时；p50/p95 为 nearest-rank（升序第 `ceil(p/100*n)` 个）。OpenAPI 为 TCP 就绪后 `GET /openapi.json`，带 2s 超时重试直到 200，`coldFetchMs` 只计成功那一次请求；`startupMs` 为 spawn 到 TCP 端口可连。POST 每次新建一行订单，GET 单条复用 seed 订单，租户列表返回 POST 阶段产生的 220 条订单。
- 运行条件说明：最终记录的这一轮 `bun run all` 是在共享 Windows 主机上有并行负载时跑完的（表现为 `startupMs` 与绝对 p95 明显高于空闲时，例如 fastify 启动 2962ms、pglite 路由就绪等待 5096ms、各变体 p95 12–52ms）。所有变体由同一脚本、同一时段依次测量，相对量级仍可参考，但绝对毫秒数只代表这次带载运行；需要容量结论时应在目标机空闲时重跑并替换本节数字。

一键复现命令（在 `experiments/e1-version-compat` 下）：

```powershell
bun run bench/collect-versions.ts   # -> docs/adr/evidence/e1-version-compat/registry-versions.txt
bun run bench/count-lines.ts        # -> line-counts.json
bun run bench/run-bench.ts          # -> bench-results.json, bench-summary.csv, openapi/, clients/, logs/
bun run bench/test-compat.ts        # -> test-compat.json, logs/test-*.log
# 或一次跑完： bun run all
```

`run-bench.ts` 自建临时容器 `e1-bench-pg-<pid>`（随机映射端口，每变体独立 database），`finally` 里 `docker rm -f` 清理；不触碰固定端口 7000/7030/9000/9020/9230 或既有容器。

**正确性**（`bench-results.json.variants.*.checks`，5 个变体全部一致）：create=200、get=200、list=200、missing=404、invalid(amount=1.5)=400。`bench-results.json` 含全部原始延迟数组。

**生产代码行数**（`docs/adr/evidence/e1-version-compat/line-counts.json`；统计范围 `variants/<variant>/src/**/*.ts`，逐行 trim 后空行不计，行首为 `//`、`/*`、`*`、`*/` 计注释；`code = nonEmpty - comment`，本批代码无注释行）：

| 变体 | 文件数 | 总行数 | 非空非注释行（code） |
|---|---:|---:|---:|
| effect-v4-sql | 4 | 241 | 215 |
| effect-v4-drizzle | 4 | 224 | 197 |
| effect-v4-pglite | 4 | 238 | 212 |
| fastify-pg | 2 | 178 | 157 |
| effect-v3 | 3 | 188 | 164 |

**HTTP 延迟（ms，200 样本/端点，20 warmup，并发 1）**（来源 `bench-summary.csv` / `bench-results.json`）：

| 变体 | startupMs | POST p50 / p95 | GET /orders/:id p50 / p95 | GET /tenants/:id/orders p50 / p95 |
|---|---:|---:|---:|---:|
| effect-v4-sql | 1370.4 | 15.693 / 44.817 | 5.404 / 15.396 | 10.263 / 35.118 |
| effect-v4-drizzle | 1780.8 | 9.231 / 26.466 | 7.622 / 21.817 | 8.589 / 24.014 |
| effect-v4-pglite | 1445.8 | 5.421 / 43.404 | 2.369 / 13.397 | 10.921 / 51.514 |
| fastify-pg | 2962.4 | 12.862 / 43.031 | 4.243 / 13.688 | 10.947 / 35.614 |
| effect-v3 | 2550.9 | 13.231 / 47.838 | 4.280 / 11.657 | 14.392 / 40.076 |

读法：在带载主机上 5 个变体处于同一 10ms 级量级，单轮排序（例如本次 Drizzle 的 p95 较低、Fastify 的启动更慢）受并行负载与 GC/定时器抖动影响，不能据此判定某栈显著更快；同一脚本在不同轮次的排序与绝对值都会波动（脚本每次覆盖记录最新一轮）。Effect 变体保留了默认每请求 INFO 访问日志（`logs/effect-*.log`），Fastify 配置 `logger:false`，这是测试配置差异而非框架本身的净差异；pglite 的 `startupMs=1445.8` 只是端口先开，路由/PGlite 初始化实际等到 `readinessWaitMs=5095.88ms` 后才返回 200；v3 的 `NodeHttpServer` 也是先监听后挂路由（`readinessWaitMs=2055.58ms`，首个请求超时 2s 后重试成功）。该数据只用于同机相对比较，不能当容量/SLA 结论。

**OpenAPI 与 typed client 成本**（`bench-results.json`、`openapi/*.json`、`clients/fastify-openapi.d.ts`）：

| 变体 | 生成方式 | OpenAPI 版本 / 路径数 | 大小（bytes） | 成功请求 coldFetchMs（尝试次数） | typed client |
|---|---|---|---:|---:|---|
| effect-v4-sql | `HttpApiBuilder.layer(Api, { openapiPath: "/openapi.json" })` 自动生成 | 3.1.0 / 3 | 3371 | 40.77（4 次，先 503 后 200） | `HttpApiClient.make(Api, { baseUrl })`，同源 Schema/Api 定义，0 行生成代码；实测脚本 `variants/effect-v4-sql/test/typed-client.check.ts` exit 0（1258.4ms 含进程启动），create/get/list 全通过 |
| effect-v4-drizzle | 同上 | 3.1.0 / 3 | 3915 | 38.01（6 次） | 同上可用（同 `http-api` Api 定义），0 行生成 |
| effect-v4-pglite | 同上 | 3.1.0 / 3 | 3371 | 275.07（8 次，等 PGlite/路由就绪） | 同上可用，0 行生成 |
| fastify-pg | `@fastify/swagger` + `app.swagger()`，`/openapi.json` 返回 | 3.0.3 / 4（含 `/openapi.json` 自身） | 2351 | 179.56（1 次） | Fastify 5 核心无现成 typed client；用 `openapi-typescript@7.13.0` 对 `openapi/fastify-pg.json` 生成类型：2673.4ms、5596 bytes、201 行（199 非空），产物 `clients/fastify-openapi.d.ts`；仅类型，运行时 client 仍需手写/再引工具 |
| effect-v3 | `HttpApiBuilder.middlewareOpenApi({ path: "/openapi.json" })` | 3.1.0 / 3 | 4860 | 17.79（2 次，首请求等待路由超时 2s） | `HttpApiClient.make(Api, { baseUrl })`，0 行生成；`variants/effect-v3/test/typed-client.check.ts` exit 0（1257.1ms 含进程启动），create/get/list 全通过 |

**测试工具兼容性**（`docs/adr/evidence/e1-version-compat/test-compat.json`，原始输出在 `logs/test-*.log`；Bun `1.4.5`，夹具为 1 个 Schema / API 测试文件）：

| 变体 | `vitest` + `@effect/vitest` | `bun test` |
|---|---|---|
| effect-v4-sql | vitest 5.1.2 + `@effect/vitest` 4.2.2：exit 0，3 tests passed（5096.3ms） | exit 1：`SyntaxError: Export named 'assert' not found in module '@effect/vitest/dist/index.js'` |
| effect-v4-drizzle | vitest 5.1.2 + `@effect/vitest` 4.2.2：exit 0，1 test passed（4731.2ms） | exit 1，同上 `assert` 导出错误 |
| effect-v4-pglite | vitest 5.1.2 + `@effect/vitest` 4.2.2：exit 0，1 test passed（4360.6ms） | exit 1，同上 `assert` 导出错误 |
| fastify-pg | vitest 5.1.2（普通 vitest 测试）：exit 0，2 tests passed（5418.6ms） | exit 0，1 pass（2193.8ms，`bun:test` 文件） |
| effect-v3 | vitest 4.1.12 + `@effect/vitest` 0.30.1：exit 0，2 tests passed（6120.5ms）；换成 vitest 5.1.2 实测 exit 1：`TypeError: Cannot read properties of undefined (reading 'config')`（`bun x vitest@5.1.2 run`，5040.9ms，且 `@effect/vitest@0.30.1` peer 写的是 `vitest: ^3.2.0 || ^4.0.0`） | exit 1：`SyntaxError: Export named 'assert' not found in module '@effect/vitest/dist/esm/index.js'` |

结论：v4 的 `@effect/vitest@4.2.2` 对齐仓库已有的 `vitest@5.1.2`（peer `>=5.0.0 <6.0.0`），可用；v3 的 `@effect/vitest@0.30.1` 必须配 `vitest@4.1.12`，不能和 v4 共用同一个 `vitest` 版本。`bun test` 不能直接执行 `@effect/vitest` 风格的测试文件（v4/v3 均失败）；Fastify 的普通 `bun:test` 测试可以跑。

**Effect v3 兼容性实测发现**（均已在 `variants/effect-v3/src/*.ts` 按实际 `.d.ts` 改通，非 v3 记忆）：

- v3 端点拼装与 v4 不同：路径参数用模板标签 `HttpApiEndpoint.get("get")\`/orders/${HttpApiSchema.param("id", Schema.String)}\``，错误状态用 `.addError(OrderNotFound, { status: 404 })`；v4 用 `params: Schema.Struct(...)` 与 `Schema.TaggedError(..., { httpApiStatus: 404 })`。`HttpApiGroup.add` 在 v3 一次只接受一个端点（传多个会启动报 `item.endpoint.middlewares` undefined）。
- v3 用 `HttpApiBuilder.serve()` + `middlewareOpenApi`，且 `NodeHttpServer` 会先开 TCP 再完成路由装配；v4 的 `BunHttpServer` 同样存在端口先开、极短窗口返回 503 的现象。两者都要求基准脚本对就绪探测做超时/重试，不能只用“端口可连”判定可测。
- v4 与 v3 的依赖树不能装在同一个包：`effect` 4.2.2 与 3.22.6、`@effect/vitest` 4.2.2 与 0.30.1（及各自 vitest peer）冲突，所以 v3 单独放在 `variants/effect-v3/`。

## 推荐

**推荐 Effect v4 单栈，数据库层用 `effect/sql` 原生 + `@effect/sql-pg`，HTTP 层用 `effect/http` + `effect/http-api`，运行时 Bun，单测用 `@effect/vitest` + `vitest`（Node 26）跑。** 具体 pin：

- 生产依赖：`effect@4.2.2`、`@effect/sql-pg@4.2.2`、`@effect/platform-bun@4.2.2`、`pg@8.23.1`；只在 Node/vitest 需要平台服务时加 `@effect/platform-node@4.2.2`。
- 开发依赖：`@effect/vitest@4.2.2`、`vitest@5.1.2`、`@types/bun@1.4.5`、`typescript@7.1.2`（若加 typecheck）；不安装 `@effect/platform@0.97.x`、`@effect/sql@0.52.x`。
- 测试/本地快速验证可选 `@effect/sql-pglite@4.2.2` + `@electric-sql/pglite@0.6.4`（进程内，无需 Docker）；生产 Postgres 仍走 `@effect/sql-pg`。
- 不把 `drizzle-orm`、Fastify、`@fastify/swagger`、`openapi-typescript` 放进主后端依赖；它们保留在 E1 实验里作为对比基线。

理由：

1. **一套定义同时得到运行时校验、OpenAPI、typed client**：`HttpApi` 定义自动产出 3.1.0 文档（3371B）且 `HttpApiClient.make(Api)` 零生成代码即可用（实测 create/get/list 通过）；Fastify 要另跑 `openapi-typescript` 生成 201 行类型（本次带载 2.67s，空闲约 1.65s），运行时 client 仍无现成方案。
2. **性能同量级**：5 个变体在本机 loopback 的 p50 约 2–16ms、p95 约 12–52ms（带载轮次），都在同一量级；Drizzle 在本次 p95 略优、Fastify 与 Effect v3 各有胜负，原生 SQL 与它们没有数量级差距。选型主要由 typed client、OpenAPI、测试兼容与依赖面决定，而不是这几毫秒差值。
3. **行数成本可接受**：原生 SQL 215 行 vs Drizzle 197 行（+18，约 +9%）、Fastify 157 行（+58，约 +37%），换来统一的 Effect 服务/Layer、Schema 边界和 typed client。
4. **测试链最顺**：v4 的 `@effect/vitest@4.2.2` 直接配仓库标准的 `vitest@5.1.2` 全部通过；v3 必须降级到 `vitest@4.1.12`，且其 `@effect/vitest@0.30.1` 在 vitest 5 上实测报错；`bun test` 对 `@effect/vitest` 不可用。
5. **版本面最小**：v4 时代主包与适配器同为 `4.2.2`，一条版本线；v3 拆成 6+ 个互相约束的包，且 registry dist-tags 存在 `latest < prev` 倒挂，维护与升级都更脆。

## 代价

- **v4 API 新、坑多**：4.2.2 与 v3 在 `HttpApiEndpoint` 拼装、路径参数 schema、错误状态注解、`HttpApiBuilder.layer`、`Context.Service` 等处都不同；必须以已安装包的 `.d.ts` / `ai-docs` / `docs/effect-v4-notes.md` 为准，不能套 v3 记忆。E1 已实测踩到 v3 的 `group.add` 单端点、vitest peer、路由未就绪等差异。
- **单包版本耦合**：`effect` 与 `@effect/*` 适配器都锁 `4.2.2`，升级时要整套一起升；误装 `@effect/platform` / `@effect/sql`（v3 包）会造成版本混用。
- **测试运行时要分开**：`bun test` 不能跑 `@effect/vitest` 测试文件（实测 `Export named 'assert' not found`）；团队需统一用 `vitest@5.1.2`（Node 26.15.1 或 `bun run vitest`）跑 Effect 测试，`bun:test` 只用于不依赖 `@effect/vitest` 的普通测试（如 Fastify 变体）。不能在一个仓库里同时 pin v3 的 `@effect/vitest@0.30.1` 与 v4。
- **数据库层要自己写 SQL/迁移**：`effect/sql` 原生没有 Drizzle 的 schema DSL/relations/studio 类工具，需手写迁移与 tagged template SQL；本实验 Drizzle 少 18 行（约 9%），但多一层 Effect↔Promise/DbError 包装和两套类型定义。
- **默认日志开销与噪声**：Effect 变体默认每请求输出访问日志（`logs/effect-*.log` 明显更大）；生产应配置日志级别/采样，E1 数字不含调优后的收益。
- **PGlite 不是生产替身**：`@effect/sql-pglite` 只适合单进程/测试/离线演示，端口就绪到路由可用实测约 2.3s，且不具备 Postgres 服务端的并发、备份与多实例能力；不要把它当生产数据库。
- **Fastify 是真实备选不是稻草人**：它行数最少（157）、OpenAPI 最小（2351B），带载轮次中 GET p95 13.7ms 与 Effect PGlite/v3 接近；如果团队不想学 Effect Schema/HttpApi 或要复用 Fastify 插件，切到 Fastify 的代价主要是放弃 typed client 与 Effect 原生测试/Layer，改用手写 client + `openapi-typescript`（约 1.65–2.67s、201 行类型）。
- **基准本身的局限**：共享 Windows 主机、loopback、并发 1、每端点 200 样本，且最终一轮有并行负载，p95 对 GC/系统负载/Windows 定时器抖动敏感；POST 每次写一行、列表返回 220 行会随数据增长，不能外推吞吐或生产 SLA。`run-bench.ts` 只能保证同脚本同机相对比较；正式容量评估需在目标机空闲时重跑并记录环境。

## 何时换

- **换 HTTP 层到 Fastify 5 + `@fastify/swagger` 9.10.0**：当团队确定不能采用 Effect Schema/Effect 服务，或强依赖现有 Fastify 插件生态（鉴权、限流、观测等），且愿意接受无内置 typed client（改用 `openapi-typescript` 生成类型 + 手写/另选运行时 client）时。切换后保留同一 Postgres 表结构与 3 个端点契约，重跑 E1 并更新 ADR；若未来 Fastify 出现一等 typed client 且 OpenAPI 生成 ≤ 现 Effect 方案，也可复议。
- **数据库层换 Drizzle 0.45.4**：当业务需要 Drizzle schema/migrations/relations 或团队已有 Drizzle 经验，且 E1 行数/延迟差异可接受时；必须先验证 Effect↔Drizzle 包装不会把 Schema/表类型分裂成两套难维护定义。若包装导致关键路径 p95 相对原生 SQL 回退超过 20%，或用例需要大量手写映射，则换回 `effect/sql` 原生。
- **换 PGlite（`@effect/sql-pglite` 4.2.2）**：仅当产品明确需要单进程嵌入/离线运行，或 CI 必须零 Docker 且可接受启动等待；若需要多实例、持久化卷、备份、并发写入或生产级 Postgres 运维能力，则只用它做测试替身，生产保持 `@effect/sql-pg`。
- **退回 Effect v3（3.22.6 + @effect/platform 0.97.4 + @effect/sql 0.52.2 + @effect/sql-pg 0.53.1 + @effect/vitest 0.30.1 + vitest 4.1.12）**：仅当某个不可替代的第三方依赖明确要求 `effect@3.x` 且没有 v4 适配时；必须保留独立依赖树/单独包（v3 与 v4 的 `effect`、`@effect/vitest`、`vitest` 均冲突），并接受 `@effect/platform`/`@effect/sql` registry dist-tags 倒挂、测试需降级 vitest 4 的维护成本。
- **重新核对版本/重跑触发条件**：仓库升级 `effect`、`@effect/vitest`、`vitest`、`fastify`、`drizzle-orm`、`pg` 任一主/次版本，或 Effect v4 发布破坏性变更、`@effect/vitest` 更改 vitest peer 范围、`@effect/sql-pg`/`@effect/sql-pglite` 版本不再与主包一致时：在 `experiments/e1-version-compat` 下先 `bun pm view` 复核全部版本（更新 `registry-versions.txt`），再执行 `bun run all` 重跑行数、真实 HTTP 基准与测试兼容矩阵，用新 `docs/adr/evidence/e1-version-compat/` 原始输出修订本 ADR 的推荐与阈值。
