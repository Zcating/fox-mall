# effect-ts（fox-mall 后端，Phase 1: M1–M5）

后端唯一项目：Bun + Effect v4（`4.2.2`），依赖精确 pin（`@effect/sql-pg` / `@effect/sql-pglite` / `@effect/platform-bun` / `@effect/platform-node` / `@effect/vitest` 均 `4.2.2`）。实现 M1–M5：身份/租户/审计、商品/库存、购物车/订单/支付/退款/账本、日终对账/导出/outbox、入驻审核/配置。

## 脚本

```bash
bun run typecheck          # tsc --noEmit（strict + noUncheckedIndexedAccess + exactOptionalPropertyTypes 等）
bun run test               # vitest：单元/集成（PGlite）+ 真 Postgres 迁移（testcontainers）
bun run test:pglite        # 只跑 PGlite 测试（不含真 Postgres 迁移）
bun run test:pg            # 只跑真 Postgres 容器测试
bun run dev                # 启动：先迁移再起 HTTP + outbox relay（需要 DATABASE_URL，见 .env.example）
bun run start              # 同 dev
bun run migrate            # 只跑迁移（对 DATABASE_URL 幂等重放）
bun run seed               # 迁移 + 幂等 seed：平台租户/测试商户租户/4 个预置账号/资质/店铺资料/默认配置（PGlite 与 Postgres 均支持）
bun run demo               # 一条命令全链路演示（默认自动起随机端口 Postgres 容器；也支持外部 DATABASE_URL）
bun run openapi            # 重新生成 docs/openapi.json
bun run acceptance         # 调用根 scripts/acceptance/run-all.ts 跑全部验收
bun run lifecycle:check    # 生命周期 smoke（启动→health→openapi→中断）
```

根目录 `bun run ci` = `typecheck + lint + test + acceptance`；`lint` 由根 oxlint 按 `.oxlintrc.json` 做分层边界与 `no-explicit-any` 检查。

## 分层

- `src/domain`：纯领域 schema/状态机/规则（`identity`、`catalog`、`orders`、`payments`、`ledger`、`config`、`reconciliation`、`onboarding`、`outbox`、`Health`）；不依赖 infra/transport。
- `src/application`：服务接口（`Context.Service`）与核心用例实现（`Auth/Audit/Config/Ledger/Order/Outbox/Onboarding/Reconciliation...`）；只依赖 `ports.ts` 端口与 domain，不 import infra/transport/具体 SQL。
- `src/infra`：Postgres/PGlite 双通道（`PlatformDb` owner 绕过 RLS；`TenantDb` app_user 每事务 `set_config('app.tenant_id')` + RLS）、迁移、SQL repos、mock 支付渠道/网关、mock IdP/会话、背景 outbox relay、`appLayers.ts` 装配。
- `src/transport/http`：`Api.ts` 定义全部 OpenAPI 端点（`Health/Auth/PlatformTenants/Onboarding/PlatformMerchants/ConfigAdmin/Catalog/MerchantCatalog/Cart/Orders/Payments/Reconciliation`），`handlers/` 逐组实现，错误只在边界映射为 HTTP（`errors.ts`）。
- `src/config/AppConfig.ts`：环境变量（`DATABASE_URL`、`APP_DATABASE_URL`、`SESSION_SECRET`、`PAYMENT_WEBHOOK_SECRET`、`OUTBOX_POLL_MS`、`LOG_FORMAT`、`OTEL_EXPORTER_OTLP_ENDPOINT` 等，完整表见根 `docs/runbook.md`）。
- `src/main.ts`：先在 `DATABASE_URL` 重放迁移，再 `Layer.launch(AppLive)` 启动 HTTP/relay 并处理优雅停机。

## 数据库与迁移

- `migrations/0001_baseline.ts` 建 `app_meta`；`migrations/0002_phase1_schema.ts` 建全部业务表、约束/索引、deferred 账本借贷平衡触发器、`app_user` 非超级用户角色、30 张租户表的 `ENABLE`+`FORCE ROW LEVEL SECURITY` 与策略/授权。
- 全局表：`tenants`、`platform_settings`、`app_meta`、`effect_sql_migrations`；其余 30 张表均为租户表（`tenant_id` + `*_tenant_idx` 索引，RLS），由 `test/schema-rls.test.ts` 守卫。
- 迁移按文件名 id 递增执行、已应用跳过；重复运行 `run` 返回 `[]`。新迁移只追加文件。
- `scripts/seed.ts` 对 `DATABASE_URL`（Postgres）或 `PGLITE_DATA_DIR`（PGlite）先重放迁移，再写入平台租户、测试商户租户（`tenant-test-merchant` / slug `test-merchant`「测试商户」）、4 个预置账号（平台管理员 `admin@fox.dev` / 平台客服 `platform-support@foxmall.test` / 测试消费者 `13800000000` / 测试商户管理员 `13900000000`，密码均为 `Abcd1234`）及其 4 个 `mock_idp_identities`、测试商户 `merchant_qualifications` 与 `shop_profiles`；上述预置记录按固定 id（`shop_profiles` 按 `tenant_id`）幂等 upsert（`ON CONFLICT DO UPDATE`），旧 `.data/pglite` 或已有 Postgres/compose 卷重跑 seed 自动更新账号/邮箱/密码/名称/角色且不删除其它数据；默认 `platform_settings` 仍为 `ON CONFLICT (key) DO NOTHING`（不覆盖已有修改），其它商户 `shop_profiles` 保持 DO NOTHING。
- 运行手册见根 `docs/runbook.md`。

## 测试基础

- `test/support/testLayers.ts`：`TestAppConfigLive`、`TestDbLive`（PGlite + 迁移）、`TestCoreBaseLive`、`TestCoreLive`。
- `test/health.test.ts`、`test/migrations.pglite.test.ts`、`test/migrations.postgres.test.ts`、`test/schema-rls.test.ts`（schema/RLS 守卫）。
- 业务测试（PGlite）：`test/identity.test.ts`、`test/catalog.test.ts`、`test/orders.test.ts`、`test/onboarding.test.ts`、`test/reconciliation.test.ts`（使用真实服务层 + PGlite，外部依赖用 `Layer.mock`）。
- 真实 Postgres 的 RLS/并发/回调/账本/退款/配置行为由根 `scripts/acceptance/*.ts` 通过真实 HTTP API 验收（见根 README）。`it.effect` 使用 `TestClock`，`it.live` 用于真实容器测试。

## OpenAPI 与前端

`bun run openapi` 从 `src/transport/http/Api.ts` 生成 `../../docs/openapi.json`；服务运行时也提供 `GET /openapi.json`。前端类型化接入方式见根 `README.md`「OpenAPI 与前端类型化客户端」。
