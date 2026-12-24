# `docs/adr/evidence/closed-loop/` — W6 三端完整闭环黑盒证据

本目录保存 W6 闭环集成验收的原始证据：`bun run dev`（本地 PGlite 一键开发栈）之上，用真实 Chromium 驱动运营端（8011）、商户端（8012）、消费者商城（8013）三端，辅以后端 API 断言，走完「入驻审核 → 平台配置 → 商户上架/内容 → 跨商户购物/拆单/支付 → 履约/评价/取消/售后 → 对账/结算/提现 → 收尾/导出/权限」全流程。

- 结论与数字：`summary.md`
- 最近两次连续运行（W8 预置账号变更后于 2026-12-25 重新运行）：均从空 `.data/pglite` 开始，退出码 0，Playwright 1 passed / 60 steps / `retries=0` / `unexpected=0` / `flaky=0`；最终证据（报告、截图、导出、状态）来自 Run 2（suffix `my1sgz1slvw`）。
- 当前预置账号（密码均为 `Abcd1234`）：运营端 `admin@fox.dev`（平台管理员）、`platform-support@foxmall.test`（平台客服）；商城 `13800000000`（测试消费者）；商户端 `13900000000`（商户 `test-merchant`）。旧 `platform-admin@foxmall.test` / `platform-admin-pass` 与 `platform-support-pass` 已失效；`e2e/helpers.ts` 已改用新管理员/客服凭据。账号/seed 升级的专门证据见 `docs/adr/evidence/credentials/`。

## 如何产生

```powershell
# 浏览器：本机缓存是 chromium-1208，@playwright/test 1.66.1 默认找 chromium-1260
$env:E2E_CHROMIUM_EXECUTABLE = "$env:LOCALAPPDATA\ms-playwright\chromium-1208\chrome-win64\chrome.exe"
# 或者：bunx playwright install chromium

bun run e2e:blackbox
```

`bun run e2e:blackbox`（`scripts/e2e-run.ts`）依次：

1. 清理本目录生成物：`screenshots/`、`html-report/`、`test-results/`、`export/`、`playwright-report.json`、`run-events.log`、`state.json`、`run.log`、`dev-stack.log`、`run-meta.json`。
2. 删除 PGlite 数据目录（默认 `<repo>/.data/pglite`，可用 `PGLITE_DATA_DIR` 覆盖；`E2E_REUSE_STACK=1` 时跳过）。
3. 启动 `scripts/dev.ts`：先跑 `seed`（迁移 + 幂等 seed），再起后端 API（`packages/effect-ts/src/main.ts`，PGlite + outbox relay）与三个 Vite dev server；日志写入 `dev-stack.log`。
4. 轮询 API `/health/ready`（`{"status":"ready","database":true}`）与三个前端 `http://localhost:8011|8012|8013/` 返回 200。
5. 执行 `bun run e2e:blackbox:only`（`playwright test -c playwright.config.ts`），输出同时写入 `run.log`。
6. 写 `run-meta.json`，`taskkill /pid <pid> /T /F`（Windows）清理 dev 进程树，返回 Playwright 退出码。

## 环境与配置

| 项 | 值 |
|---|---|
| 配置 | `playwright.config.ts`：`testDir ./e2e`、`testMatch **/*.spec.ts`、workers 1、`fullyParallel: false`、`retries: 0`、`forbidOnly`、timeout 900s、`expect.timeout` 15s、`trace: retain-on-failure`、`screenshot: only-on-failure`、`video: off` |
| 报告 | list + JSON `docs/adr/evidence/closed-loop/playwright-report.json` + HTML `docs/adr/evidence/closed-loop/html-report/` |
| 输出目录 | `docs/adr/evidence/closed-loop/test-results` |
| 浏览器 | chromium 项目（Desktop Chrome，1440×900）；设置 `E2E_CHROMIUM_EXECUTABLE` 时作为 `launchOptions.executablePath` |
| 用例 | `e2e/closed-loop.spec.ts` 单条顺序用例，阶段拆分在 `e2e/phases/01-onboarding.ts` … `07-wrapup.ts`，辅助 `e2e/context.ts`、`e2e/state.ts`、`e2e/helpers.ts` |
| URL | API `http://127.0.0.1:8010`；operator `http://localhost:8011`；tenant `http://localhost:8012`；storefront `http://localhost:8013`；可用 `E2E_API_URL` / `E2E_OPERATOR_URL` / `E2E_TENANT_URL` / `E2E_STOREFRONT_URL` 覆盖 |
| 数据目录 | `.data/pglite`（gitignore；`PGLITE_DATA_DIR` 覆盖，`scripts/e2e-run.ts` 相对仓库根解析） |
| 端口 | `PORT` 覆盖 API 端口（默认 8010）；前端固定 8011/8012/8013 |

## 数据与清理

- 每次全量运行前清空 `.data/pglite`，所以每次都是「空库 → 迁移 → seed → 全流程」；`seed` 幂等输出 `seed: platform tenant + test merchant tenant + 4 accounts + qualification + shop profile + 4 settings ready (migrations applied: 3)`。
- 用例内部使用随机 suffix 创建商户/商品/消费者/内容（本次 Run 2 为 `my1sgz1slvw`，Run 1 为 `my1sfdbd5zd`），并保留 seed 默认类目 `cat-general` / `cat-general-default` 作对照。
- 手工清理：`bun run dev:reset`（删除 `.data/pglite` 并打印下一步）；先确认没有运行中的 dev 栈占用该目录（PGlite 单连接）。
- 结束清理：Windows 下 `scripts/dev.ts` / `scripts/e2e-run.ts` 使用 `taskkill /pid <pid> /T /F` 结束整个进程树；若异常中断，确认 8010/8011/8012/8013 无残留监听后再重跑。

## 目录内容

- `summary.md`：两次运行结果、分阶段步骤与断言、关键数字、截图索引、复现方法。
- `playwright-report.json`、`html-report/`、`test-results/`：Playwright 报告与输出目录。
- `screenshots/01-…56-*.png` + `permission-redirect.png`：56 张编号截图（按 7 个阶段）与权限重定向截图。
- `export/export-<tenantId>.json`：运营端 UI 下载的商户 A 导出包（本次 `export-da73c343-d222-41db-88f8-c59137ff5472.json`）。
- `run.log`（= 最终 `run-2.log`）、`run-1.log`、`run-2.log`、`run-1-meta.json`、`run-2-meta.json`、`run-meta.json`、`state.json`（= 最终 `state-2.json`）、`state-1.json`、`state-2.json`、`run-events.log`、`dev-stack.log`。
- `dev-stack.txt`：手工 `bun run dev` 启动/探活/账号与手机号登录检查/`dev:reset` 文本记录（W8 更新）。
- `verify-openapi.txt`、`ci-output.txt`、`gate-exit.txt`：门禁原始输出与退出码（W8 重跑：`ci` 含 8 个 acceptance 脚本 incl `seed-accounts`，全部 PASS）。

## 与旧 W3 证据的关系

- `docs/adr/evidence/blackbox/` 是 W3 时期（compose 本地栈 + `e2e/blackbox.spec.ts`）的历史证据，保留只读，不再更新。
- W3 旧用例 `e2e/blackbox.spec.ts` 已退役，其覆盖（登录封面 SVG 无 `<text>`、入驻申请/审核、商品/仓库/SKU/送审/审核、mock 支付、发货、退款、对账、导出）全部折进 W6 的 7 个阶段，并扩展到三端真实浏览器 + 消费者商城全链路。
- 旧 W3 证据中 `docs/adr/evidence/blackbox/` 的结论不再代表当前验收入口；当前入口为 `bun run e2e:blackbox`，证据写入本目录。
