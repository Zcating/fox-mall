---
status: accepted
---

# 本地端口硬切到 8000 号段（基础设施 800x、应用 801x）

本仓的本地栈此前散落在 9100/9110/7700/9000/7001/7002/3001/7100/9300/9400 等多个不连续号段，基础设施（PG 9100、Redis 9110、Meilisearch 7700）与应用/面板/工具端口之间没有可记忆的编号关系，也容易与本机其他项目的约定混淆。我们决定把仓库内所有本地端口默认值统一迁到 8000 号段，按层分配固定号，并一次性硬切，不保留旧号兼容层。

## 编号法

- **基础设施 800x**：Postgres `8000`、Redis `8001`、Meilisearch `8002`。
- **应用/面板 801x**：api `8010`、admin `8011`（dev 与 preview 同号）、vendor `8012`（dev 与 preview 同号）、storefront `8013`。
- **e2e/工具 802x**：factory e2e API `8020`、panel `8021`。
- **perf 803x**：perf index 服务 `8030`。
- **随机端口池 804x 起**：`scripts/dev-worktree.sh` 按工作区在 8040–8099 内随机分配 api/admin/vendor，避开固定号。
- **`templates/basic`**：生成项目沿用应用层编号——api `8010`、admin `8011`、vendor `8012`，storefront/revalidate 指向 `8013`。

## 硬切口径

- 旧号不再作为默认存在：compose、`.env*`（含 tracked 的 `integration-tests/.env.test`、`e2e-tests/.env.test`、`integration-tests/.env.meilisearch.test`）、app scripts、tools、CI、包默认值、仓内现行文档全部改成新号。
- 原本支持环境变量覆盖的入口继续可覆盖：`PORT`、`FACTORY_API_PORT`、`FACTORY_PANEL_PORT`、`DB_PORT`、`DATABASE_URL`、`REDIS_URL`、`MEILISEARCH_HOST` 等不做改名或删减，只改默认值。
- **packages 默认值**：`@fox-mall/dashboard-sdk` 的 `backendUrl` 默认、`@fox-mall/admin` / `@fox-mall/vendor` client 兜底、`@fox-mall/dashboard-shared` 与面板的图片地址转换、Stripe/Magento 插件 client 兜底、core 的 dashboard 日志与 admin-ui/vendor-ui `viteDevServerPort` 默认（`8011`/`8012`）、`create-mercur-app` 打印的本地地址、registry 文档示例统一为 `8010`（原 `localhost:9000`）。
- **CI**：`e2e.yml` 与 `integration-tests.yml` 的 Postgres/Redis service 映射到 runner 的 `8000:5432` / `8001:6379`，对应 `DB_*`、`DATABASE_URL`、`REDIS_URL` 同步为 `8000` / `8001`。
- **e2e 栈不动端口分配**：`e2e-tests/src/stack/stack.ts` 仍用 `get-port` 随机临时端口启动 Medusa、admin、vendor、storefront，只跟随新的 DB/Redis 连接约定。
- **历史记录与第三方通用示例保留原文**：`docs/fox-mall-rename-report.md`、`docs/storefront-tanstack/D3-spike.md`、`docs/storefront-tanstack/D4-ledger.md`、`tools/factory/fixtures/issues/*` 保留当时记录（必要时补现行端口表指针）；`apps/docs` 里 `-p 5432:5432 postgres:16` 这类第三方工具通用示例、`packages/registry` 里 Meilisearch 默认 `7700` 的块文档/单测也不改。`scripts/deploy.sh` 的远端 VPS 实例端口（`9000`/`9001`）不是本地端口栈，同样不在本次改名范围。

## Considered Options

- **硬切到 8000 号段，不做兼容别名**：默认值、脚本、CI、文档一次改齐；旧号可用 grep 机械复查，避免两套端口长期并存。选此方案。
- **保留旧号，只在新文档里推荐新号**：改动最小，但默认值仍是旧号，agent 与新会话会继续按旧号跑，等于没统一 —— 否决。
- **同时监听旧号或加兼容代理**：本地进程多一份监听与维护成本，且 `get-port`/CI 的端口占用更复杂，收益只是短期少改几个 untracked 本地 `.env` —— 否决。
- **只统一基础设施（PG/Redis/Meilisearch），应用端口保持 90xx/70xx**：基础设施与面板仍分属两套编号，排查端口冲突时还要记两张表 —— 否决。

## Consequences

- 本机原先 untracked 的 `apps/api/.env` 等本地文件不会被 git 自动迁移，需要按新端口表手动更新（本仓当前没有这类 tracked 文件）。
- `docker compose -p fox-mall up -d` 会按新端口重建容器；`container_name` 与命名卷 `fox-mall-pgdata` / `fox-mall-redisdata` 保持不变，数据卷是否仍在取决于此前是否执行过 `down -v`。
- 复查命令：`rg -n --no-heading -g '!node_modules' -g '!bun.lock' -g '!*.lock' '(9100|9110|9300|9400|7700|7001|7002)'` 与 `:9000\b` / `:3001\b` 只应命中历史文档、第三方通用示例、issue fixtures 与远端部署端口。
- 新端口段的归属与清理规则同步写入 `docs/agents/workflow.md` 第 4 节，后续新增服务应落在对应层（800x/801x/802x/803x）。
