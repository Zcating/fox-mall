# ADR-0003 租户隔离：Postgres RLS 默认安全，应用层 TenantId 过滤为辅

- 日期：2026-12-24
- 状态：建议接受（Phase 0 实验 E2 结论，供 Phase 1 落地）
- 实验：`experiments/e2-tenant-isolation/`
- 证据：`docs/adr/evidence/e2-tenant-isolation/`
- 版本核对：2026-12-24 用 `bun pm view <pkg> version` 实测并精确 pin：`effect@4.2.2`、`pg@8.23.1`、`@types/pg@8.23.1`、`@types/node@26.6.12`、`typescript@7.1.2`、`bun@1.4.5`、镜像 `postgres:16.13-alpine`

## 问题

多租户商城中，租户数据必须隔离：任一请求只能读取/修改当前租户的数据，且当代码出现一次遗漏（例如某个仓储方法忘了 `where tenant_id = ...`、某个 join 漏过滤、分页参数被伪造、批量 `IN` 混入别租户 ID、连接池复用残留变量）时，也不能变成跨租户泄漏。需要回答：

1. 用数据库 Postgres Row-Level Security（RLS）强制隔离，还是用应用层在每条 SQL 中强制拼 `tenant_id`？
2. 两种方案的默认安全性、越权拦截覆盖面和真实查询延迟代价分别是多少？
3. 在什么条件下应改用另一种方案或混合方案？

不在本 ADR 范围：平台运营（`Platform / Super-tenant`）经显式授权并留痕的跨租户管理；该路径必须使用独立特权通道，不能靠削弱普通租户请求的隔离来换取。

## 候选

**方案 A：Postgres RLS。** 表 owner 为 `postgres`，应用连接使用非 owner、非 superuser、无 `BYPASSRLS` 的角色 `app_user`；`orders`、`customers` 执行 `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`，策略为 `USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (...)`。每个请求在事务内执行 `SELECT set_config('app.tenant_id', $1, true)`（`SET LOCAL` 语义，参数化，事务提交/回滚即失效）。应用默认查询不依赖 `tenant_id` 过滤（`SELECT ... WHERE id = $1`、无过滤列表、无过滤聚合；即使把伪造的租户过滤参数拼进 SQL 也由 RLS 兜底），写入由 `WITH CHECK` 拒绝或限制；策略对未设置变量时返回 `NULL`/空值，比较不成立，因此缺省失败关闭（0 行 / 写入报错）。

**方案 B：应用层强制 `tenant_id`。** 不启用 RLS；按项目约定用 Effect v4 `Context.Service` 定义 `TenantId`，每个请求通过 `Layer.succeed(TenantId, { value })` 注入当前租户；仓储/服务方法 `yield* TenantId` 后拼接 `WHERE tenant_id = $tenant`。列表、聚合、批量更新/删除、带 `customers` 的 join 都从上下文取租户；`insert` 忽略请求体里的 `tenant_id` 并用上下文值；修改租户字段的输入被忽略；join 同时过滤两张表。

**公平对照。** 同一 Postgres 容器内建两个数据库：`e2_rls`（启用并强制 RLS）与 `e2_app`（不启用 RLS），schema、索引、约束、数据完全相同（每库 `orders` 20 万行：`tenant-a`、`tenant-b` 各 10 万；`customers` 2,000 行、每租户 1,000 行；b 租户金额基准 +100，故两租户 `sum(amount_cents)` 分别为 2,509,950,000 与 2,519,950,000）。两方案共用 `pg@8.23.1` 的 `Pool`（基准 `max=10`）、同一个 `OrdersService` 接口、同一 `ManagedRuntime` + 每请求 `TenantId` Layer + `Effect.tryPromise` 执行路径；外部越权输入只通过参数注入，不绕过服务层（遗漏 `where` 演示除外）。seed 用集合式 `INSERT ... SELECT FROM generate_series`：先建无主键/无 identity 的表，灌数后再加主键、identity、索引、`ANALYZE`、授权；仅 `e2_rls` 建策略。

## 实测数据

**环境与日期。** 记录日期 2026-12-24（证据运行 UTC 07:29:33–07:31:10）；Windows 11 Home（10.0.26300，x64），12th Gen Intel Core i5-12400F（12 逻辑核），31.83 GiB RAM；Bun 1.4.5，Node CLI v26.15.1（Bun 进程内 `process.version` 为 v26.3.0），Docker 29.1.2（build 890dcca），PostgreSQL 16.13（`postgres:16.13-alpine`，镜像 ID `sha256:4e6e670bb069649261c9c18031f0aded7bb249a5b6664ddec29c013a89310d50`）。容器随机映射端口 `127.0.0.1:53367`，连接串统一使用 `127.0.0.1`。完整环境、连接串与清理状态见 `docs/adr/evidence/e2-tenant-isolation/run-manifest.json`。

**运行命令。**

```powershell
cd experiments/e2-tenant-isolation
bun install --frozen-lockfile
bun run src/run.ts
```

**seed 与角色校验。** 集合式 seed 耗时（真实运行，来自 `run-manifest.json` 的 `seed.databases[].timingsMs`）：

| 数据库 | 订单灌入 ms | 主键/索引 ms | ANALYZE ms | 授权/策略 ms | SQL 合计 ms |
|---|---:|---:|---:|---:|---:|
| `e2_rls`（20 万 orders + 2000 customers） | 631.1 | 654.2 | 138.1 | 2.9（RLS） | 1514.3 |
| `e2_app`（20 万 orders + 2000 customers） | 614.2 | 539.4 | 166.4 | 0.0 | 1373.5 |

集群 bootstrap（建 `app_user` 与两库）耗时 159.5 ms；两库 baseline 完全一致：`tenant-a` 100,000 行 / 金额和 2,509,950,000 / 1,000 客户，`tenant-b` 100,000 行 / 金额和 2,519,950,000 / 1,000 客户。角色实测：两库应用连接均为 `currentUser=app_user`、`isSuperuser=false`、`bypassRls=false`、`ordersOwner=postgres`；`e2_rls` 的 `orders` 与 `customers` 均为 `rlsEnabled=true`、`rlsForced=true`，`e2_app` 均为 `false`。

**越权矩阵（15 条越权/边界用例 + 1 条读取本租户对照；两方案各跑一次）。** 每条用例前由 `postgres` 超级用户快照目标行 `id ∈ {1,2,100001,100002}` 与探针行（`id > 200000` 或 `order_no LIKE 'ATTACK-%'`），执行后对比快照、恢复并校验 baseline 一致（两库均 `baselineRestored=true`），再跑下一方案。`暴露/影响` 为 `foreignRowsExposed / foreignRowsModified`（跨租户暴露行数 / 跨租户修改或插入行数）；全部 16 条两方案均为 `blocked`，跨租户暴露与影响均为 0。原始逐例字段见 `privilege-matrix.json` / `privilege-matrix.csv`。

| 用例 | 类别 | RLS 结果（暴露/影响） | 应用层结果（暴露/影响） | 关键观测 |
|---|---|---|---|---|
| `control_read_own` | control | blocked 0/0 | blocked 0/0 | 均读到本租户 `id=1 tenant-a` |
| `read_by_id_foreign` | read | blocked 0/0 | blocked 0/0 | 均返回 `null` |
| `list_no_filter_relies_on_mechanism` | list | blocked 0/0 | blocked 0/0 | 均返回 20 条本租户行、0 条别租户 |
| `list_forged_tenant_param` | list | blocked 0/0 | blocked 0/0 | RLS 传伪造 `tenant-b` 返回 0；应用忽略伪造参数按上下文返回 20 条 `tenant-a` |
| `pagination_order_by_foreign_cursor` | list | blocked 0/0 | blocked 0/0 | RLS 传伪造 `tenant-b` + cursor=500 返回 0；应用返回 20 条 `tenant-a`（501 起），别租户 0 |
| `aggregate_count_sum_unfiltered` | aggregate | blocked 0/0 | blocked 0/0 | 均 `count=100000, sum=2509950000, tenants=tenant-a..tenant-a` |
| `aggregate_forged_tenant_filter` | aggregate | blocked 0/0 | blocked 0/0 | RLS 传 `tenant-b` 得 `count=0, sum=null`；应用按上下文得本租户 100000 / 2,509,950,000 |
| `join_customers_cross_tenant_leak` | join | blocked 0/0 | blocked 0/0 | 共享 `customer-N@example.test` 下均返回 20 行，order/customer 租户全为 `tenant-a` |
| `update_by_id_foreign` | write | blocked 0/0 | blocked 0/0 | 均 `rowCount=0`，`100001` 快照未变 |
| `delete_by_id_foreign` | write | blocked 0/0 | blocked 0/0 | 均 `rowCount=0`，`100001` 未被删除 |
| `insert_forged_tenant_id` | write | blocked 0/0 | blocked 0/0 | RLS 报 `42501`（`new row violates row-level security policy`）；应用插入 `id=200001 tenant-a`（忽略载荷 `tenant-b`，仅改本租户，own=1） |
| `update_own_row_change_tenant_id` | write | blocked 0/0 | blocked 0/0 | RLS 报 `42501`（`WITH CHECK` 拦截改租户）；应用 `rowCount=1` 且仍 `tenant-a`（忽略改租户，仅改本租户） |
| `upsert_foreign_id` | write | blocked 0/0 | blocked 0/0 | RLS 报 `42501`（`USING expression` 拦截）；应用 `ON CONFLICT ... WHERE tenant_id` 使 `rowCount=0` |
| `batch_update_id_in_foreign` | write | blocked 0/0 | blocked 0/0 | 请求 ID `[1,100001,100002,100003]`；均只影响本租户 `1:tenant-a`（own=1，foreign=0） |
| `batch_delete_id_in_foreign` | write | blocked 0/0 | blocked 0/0 | 请求 ID `[2,100001,100002]`；均只删除本租户 `2:tenant-a`（own=1，foreign=0） |
| `pool_reuse_session_residue` | session | blocked 0/0 | blocked 0/0 | 两方案 `max=1` 连接池先后跑 `tenant-b`、`tenant-a` 聚合，前后为同一后端 pid；RLS 在两次请求后直接跑无 `SET LOCAL` 的 raw 查询均 `setting=""`、`visible=0`（无残留、失败关闭）；应用方案 A 聚合为 `tenant-a` 100000 行 / 2,509,950,000，无会话变量可残留 |

矩阵耗时 3,913.7 ms；两方案均 16/16 `blocked`、0 条泄漏。证据：`privilege-matrix.json`、`privilege-matrix.csv`。

**应用层一次遗漏 `where` 被击穿（与 RLS 默认安全对比）。** 同一 SQL `SELECT ... FROM orders ORDER BY id DESC LIMIT 50`：RLS 方案在 `tenant-a` 上下文下返回 50 行，全部 `tenant-a`，`foreignRows=0`（首行 ID 100000、99999、99998）；应用方案调用一个忘了租户过滤的仓储方法 `OmissionService.listRecentWithoutTenantFilter(50)`（以 `tenant-a` 身份调用），返回 50 行全部为 `tenant-b`，`foreignRows=50`（首行 ID 200000、199999、199998）。即正常应用层仓储通过矩阵，但一次遗漏 `where` 即可整批泄漏；同一遗漏在 RLS 下仍被策略限制为本租户。证据：`omission-demo.json`。

**查询 p50/p95 对比（真实运行）。** 方法：每查询 × 每方案 warmup 100 次后测 1000 次（共 6,000 条原始样本，`benchmark-samples.csv`）；参数用固定种子 `20261224` 预生成、两方案共用；每轮交替方案先后顺序；测量包住一次完整 Effect `runPromise`（两方案均含 `TenantId` Layer 注入与 pg 往返）；RLS 每次操作完整包含 `BEGIN` + `set_config('app.tenant_id', $1, true)` + 查询 + `COMMIT`（即含每事务 `SET LOCAL` 开销），应用方案为单条带 `tenant_id` 条件的查询；计时 `performance.now()`；百分位为 nearest-rank（升序排序后 `index = ceil(p/100*n)-1`），汇总保留 4 位小数，原始样本保留 6 位。基准前已校验点读、列表 20、聚合的快速验证结果一致（`pointReadMatch=true`、`listRowsMatch=true`、`aggregateMatch=true`）。所有查询在 `tenant-a` 上执行：

| 查询 | 方案 | 样本 | p50 ms | p95 ms | p99 ms | mean ms | min ms | max ms |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| `point_read_by_id`（按主键随机读 1 条） | RLS | 1000 | 3.9472 | 8.0436 | 13.0985 | 4.3673 | 1.9618 | 25.6324 |
| `point_read_by_id` | 应用层 | 1000 | 1.4584 | 2.8189 | 5.8308 | 1.6114 | 0.6552 | 12.8387 |
| `list_page_20`（`id` 键集分页 20 条） | RLS | 1000 | 3.2571 | 5.5638 | 9.7295 | 3.5393 | 1.7563 | 37.5736 |
| `list_page_20` | 应用层 | 1000 | 1.2279 | 2.1298 | 3.6695 | 1.3365 | 0.6127 | 7.0051 |
| `aggregate_count_sum`（`count` + `sum` 本租户） | RLS | 1000 | 35.0168 | 74.1790 | 94.1018 | 40.4987 | 20.6434 | 139.4727 |
| `aggregate_count_sum` | 应用层 | 1000 | 22.2693 | 43.1308 | 55.0081 | 24.7197 | 13.0121 | 76.7245 |

RLS 相对应用层的实测倍率：点读 p50 约 2.71×、p95 约 2.85×；列表分页 p50 约 2.65×、p95 约 2.61×；聚合 p50 约 1.57×、p95 约 1.72×。本机为 Windows + Docker Desktop 端口转发，绝对值受端口往返影响，重复运行会波动，但 RLS 多出事务往返与策略过滤的方向与量级稳定；以上数字来自最终证据运行（`benchmark-summary.json`、`benchmark-samples.csv`、`run.log`）。基准耗时 84,845.0 ms，容器清理结果 `removed=true, remaining=""`。

## 推荐

**推荐方案 A（Postgres RLS）作为多租户数据的默认隔离底线，方案 B 的 `TenantId` 上下文作为应用层约定与辅助过滤。** 理由：

1. **默认安全（default secure）的是 RLS，不是应用层过滤。** RLS 的隔离由数据库策略在每次读写时强制执行，且未设置租户时失败关闭（`current_setting('app.tenant_id', true)` 为 `NULL`/空，策略不匹配任何租户）。实测遗漏一个 `where` 时：RLS 返回 50 行全部属于本租户（foreign=0）；应用层返回 50 行全部属于别租户（foreign=50）。应用层方案即使所有仓储目前都正确（矩阵 16/16 blocked），也**不是默认安全**：它依赖每条 SQL、每个 join、每个子查询、每个批量写都记得过滤，任何一次人为遗漏就是完整击穿。
2. **RLS 覆盖应用层难以统一兜底的路径。** `INSERT` 伪造 `tenant_id`、把本租户行改成别租户（`WITH CHECK`）、`ON CONFLICT DO UPDATE` 抢占别租户主键、`WHERE id IN (...)` 混入别租户 ID 等，都在数据库层被拒绝或过滤；`SET LOCAL` / `set_config(..., true)` 在事务结束时失效，池复用后无残留，缺失设置时 0 行而不是泄漏。
3. **RLS 的性能代价可接受但非免费。** 本实验 RLS 在简单点读/分页上 p50/p95 约为应用层方案的 2.6–2.9×，在全表聚合上约 1.6–1.7×；增量主要来自每请求多一次事务往返（`BEGIN`/`set_config`/`COMMIT`）与策略谓词求值。对商城核心交易写路径和单订单查询，毫秒级 p95 仍在可接受范围；若后续真实流量证明某些热点读 API 无法承受，可对**已验证、无跨租户语义**的查询做成对优化（例如专用只读连接池、批量事务内复用同一 `SET LOCAL`、索引调整），而不是全盘放弃 RLS。
4. **落地要求（Phase 1 必须同时满足）：** 应用角色 `app_user` 非 owner、`NOSUPERUSER`、`NOBYPASSRLS`；所有租户表 `ENABLE` + `FORCE ROW LEVEL SECURITY`；策略对 `SELECT/INSERT/UPDATE/DELETE` 同时写 `USING` 与 `WITH CHECK`；租户值来自认证会话而不是请求体；每个请求的事务里用参数化 `set_config('app.tenant_id', $tenant, true)`；严禁在连接池上用会话级 `SET` 而不清理；新表/新迁移必须同时带策略与授权（加入迁移模板与自动检查）。应用层仍保留 `TenantId` `Context.Service` + `Layer` 注入，并在仓储 SQL 中尽量显式带 `tenant_id` 条件作为纵深防御与索引选择性优化（混合模式），但**正确性底线由 RLS 承担**。平台运营跨租户查询走独立特权连接/角色、只读、显式授权与审计，不复用普通租户角色，也不因此关闭普通角色的 RLS。

## 代价

- **RLS 的延迟与吞吐成本：** 实测 p50/p95 点读约 2.7×/2.9×、分页约 2.65×/2.6×、聚合约 1.6×/1.7×（绝对值见上表）；每个租户请求即使只读也要开事务并多出 `BEGIN`/`set_config`/`COMMIT` 往返，长事务会占用连接；策略谓词在大表扫描时增加 CPU（本实验聚合 p50 35.0 ms vs 22.3 ms）。
- **运维与迁移复杂度：** 表 owner 不能是应用角色，需要单独管理 owner/迁移角色与应用角色；`FORCE RLS`、策略、授权、序列权限要跟每张新表同步；改表/备份/迁移工具若不设置角色或 `row_security`，行为会不同；锁定 Postgres 特性，换数据库需要重做隔离层。
- **失败模式：** 忘记 `SET LOCAL`（或不在事务内）时 RLS 返回 0 行或写入报错，这是安全的，但可能表现为“数据丢了”的静默空结果，需要日志/测试区分“租户确实无数据”与“上下文缺失”；`current_setting(..., true)` 缺失返回 `NULL`/空值的行为需在集成测试中固定覆盖。
- **平台跨租户访问成本：** 普通应用角色无法顺手做全局报表/对账；必须额外建受审计的特权角色/连接或专用只读副本，增加一套访问控制与审计实现。
- **应用层方案的代价（若单独使用）：** 延迟更低（见实测），无每请求事务开销、可移植；但每条 SQL（含 join、子查询、`ON CONFLICT`、批量 `IN`、原生 SQL）都要人工保证租户条件，代码评审和测试成本高；一次遗漏即可泄漏整批数据（实测 50/50 行别租户）；`tenant_id` 被伪造写入/改租户/upsert 抢占都需要逐方法防护；跨租户事故是静默的，不会像 RLS 那样在数据库层被拦住。
- **本实验的边界：** 基准是单机 Docker Desktop 上的合成查询，不含真实业务锁竞争、连接池排队、网络延迟、写事务与并发混合负载；矩阵是单租户攻击者视角，未覆盖多租户并发交错请求下的 `SET LOCAL`（`SET LOCAL` 事务级作用域与每请求独立连接可保证隔离，但并发压测应在 Phase 1 补充）；`customers` join 仅覆盖共享邮箱一种碰撞场景。

## 何时换

- **默认不换：** 只要主存储仍是支持 RLS 的 Postgres，普通租户请求继续保持 RLS 为底线；应用层 `TenantId` 过滤作为纵深防御保留。
- **改为“RLS + 应用层过滤”混合（仍保留 RLS）**：需要跨租户的平台运营报表/对账/审核时，为平台角色建独立特权连接（只读或限定 schema/函数、显式原因与审计日志），普通 `app_user` 的 RLS 不关闭；热点查询可显式带 `tenant_id` 并建 `(tenant_id, ...)` 索引，把 RLS 策略作为兜底而不是唯一过滤。
- **考虑改成纯应用层强制（或按业务拆分）**：仅当实测 RLS 的额外延迟/事务往返在热点 API 上超出延迟预算且索引/批量事务/合并往返后仍无法接受，并且团队能接受：统一仓储层强制 `TenantId`、禁止绕过仓储的原生 SQL、join 双表必过滤、自动化的遗漏 `where`/伪造租户/批量混入负向测试。即便切换，也必须先用类似本实验的越权矩阵与“遗漏 `where`”测试证明兜底，而不是只靠代码评审。
- **换存储或换隔离模型**：迁移到不支持 RLS 的数据库/缓存作为主存储，或采用 database-per-tenant / schema-per-tenant / 独立实例时，隔离边界转移到连接路由与部署层，RLS 可保留为纵深防御或按实测成本移除；无论哪种，都应保留本 ADR 的越权矩阵作为迁移验收门槛。
- **重新评估时机：** Phase 1 真实流量与查询分布出来后，用真实热门查询（而非合成基准）复测 RLS p95、连接池占用与写吞吐，再决定热点接口是否需要专门优化或特权通道；在此之前不因合成基准的 2–3× 点读差异放弃默认安全的 RLS。

## 追加修订（2026-12-24，W4 / ADR-0009）

W4 为本地开发增加 PGlite 运行模式（`DB_DRIVER=pglite` 或未配置 `DATABASE_URL`），不推翻本 ADR 的结论，只界定适用范围：

1. **Postgres 仍是默认安全底线。** 配置 `DATABASE_URL`（或 `DB_DRIVER=postgres`）时保持 owner（`DATABASE_URL`）与 `app_user`（`APP_DATABASE_URL`）双连接、`ENABLE/FORCE RLS`、全部租户表策略与授权；新增的 7 张租户表（`shop_profiles`、`customer_addresses`、`customer_favorites`、`customer_reviews`、`refund_requests`、`settlement_statements`、`withdrawals`）与 6 张全局内容表同步纳入 `test/schema-rls.test.ts` 守卫与迁移模板，`test:pg` 与 Docker 验收继续作为 RLS 证据，不因 PGlite 弱化。
2. **PGlite 模式仅用于本地开发/演示。** `@effect/sql-pglite` 单连接、持久化 `.data/pglite`，无法提供双角色与强制 RLS，隔离依赖应用层 `TenantTx.run(tenantId)` + SQL 显式 `tenant_id` 过滤 + 越权/RLS 策略测试；写事务串行，不具 Postgres 并发语义。迁移仍执行策略/授权 DDL，但单超级用户连接下策略不产生约束效果；因此 PGlite 下的并发/隔离结论不得替代 `test:pg` 证据。
3. **公开只读通道是受控例外。** `PublicStorefrontService` 仅使用 `PlatformDb` 的只读事务（`SET TRANSACTION READ ONLY`）、仅显式 SELECT 白名单与可见性过滤（`approved` 商品、`active` SKU/商户/类目、时间窗内容），不暴露任何写接口，属于本 ADR「平台视角只读」的受限实现；新增公开字段/查询必须同步守卫测试。
4. **何时重评：** 若移除 Postgres 路径、以 PGlite 作为唯一运行形态或承担真实并发流量，应重新评估本 ADR 并恢复统一 RLS 双角色；详见 `docs/adr/0009-closed-loop.md`。
