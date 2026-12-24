# 黑盒测试证据（2026-12-24）

> **历史归档说明**：本文件是 W3（2026-12-24）的历史黑盒证据，正文仍记录旧管理员凭据（`platform-admin@foxmall.test` / `platform-admin-pass` 等）。这些**不是**当前凭据；当前账号见根 `README.md`「演示/测试账号」与 `docs/runbook.md`。原始输出保持原样，不做改写。

## 环境

- 部署：`docker compose up -d --build --wait`（`fox-mall-postgres-1` / `fox-mall-api-1` / `fox-mall-web-operator-1` / `fox-mall-web-tenant-1` 全部 healthy）
- 地址：商户端 `http://127.0.0.1:8012`、运营端 `http://127.0.0.1:8011`、API `http://127.0.0.1:8010`、Postgres `127.0.0.1:8000`
- 运行环境：Windows 11 x64、Bun 1.4.5、Node 26.15.1、Docker 29.1.2、`@playwright/test` 1.66.1、Chromium 桌面视口 1440×900
- 说明：本机 `bunx playwright install chromium`（v1260，316.7 MiB）下载较慢，本次运行通过 `playwright.config.ts` 的 `E2E_CHROMIUM_EXECUTABLE` 选项复用本机已有 Chromium 1208 可执行文件；标准环境执行 `bunx playwright install chromium` 后直接 `bun run e2e:blackbox` 即可（无需该环境变量）。

## 命令

```powershell
docker compose up -d --build --wait
$env:E2E_CHROMIUM_EXECUTABLE = "C:\Users\zcati\AppData\Local\ms-playwright\chromium-1208\chrome-win64\chrome.exe"  # 可选
bun run e2e:blackbox
```

## 结果

- 最近一次运行：`1 passed (8.7s)`，exit code `0`，1 worker；原始输出见 `e2e-run.log`、结构化结果见 `playwright-report.json`、HTML 报告见 `html-report/index.html`。
- 连续两次运行均通过（8.9s / 8.7s；每次用随机后缀创建全新商户/商品/消费者，不依赖预置数据）。

## 用例步骤与断言（UI 与后端状态一致）

测试文件 `e2e/blackbox.spec.ts`，单条闭环用例，含 12 个 `test.step`：

1. **租户端登录封面 + 提交入驻申请**：打开 `/login`，断言封面 HTML 文案可见（「fox-mall · 多商户电商平台」「开店卖货，就这么简单」「商家入驻、商品上架、订单履约与结算，一站式完成。」）且封面内联 SVG 中 `<text>` 节点数 = 0；截图 `01-tenant-login.png`。点击「提交入驻申请」→ `/apply` 填写企业/管理员/执照信息并提交，断言成功提示含「待审核」；截图 `02-tenant-apply-submitted.png`。
2. **运营端登录 + 入驻审核**：打开 `/login`，断言封面 HTML 文案（「全局一屏，尽在掌握」等）且 SVG `<text>` = 0；截图 `03-operator-login.png`。以 `platform-admin@foxmall.test` 登录 → `/onboarding`，按企业名定位 `application-row`，点击通过（`application-approve-button`）后行从待审核列表消失；截图 `04/05`。随后用后端 API 断言：`status=approved`、租户 `slug` 对应记录 `status=active`。
3. **租户端登录 + 商品/仓库/SKU/送审/入库**：商户管理员登录 → `/products`；新建仓库 `WH-<suffix>`、新建商品 `E2E 商品 <suffix>`、添加 SKU（`199` 元 → `19900` 分）、提交审核（卡片显示「待平台审核」）、入库 20 件。API 断言：商品 `status=pending_review`、SKU `priceCents=19900`、库存 `onHand=20 / available=20`；截图 `06-tenant-products-and-inventory.png`。
4. **运营端商品审核**：`/products`（默认待审核过滤）定位商品卡片，填写审核备注并点击通过；卡片从待审列表消失；API 断言商品 `status=approved`；截图 `07-operator-product-review.png`。
5. **消费者下单 + mock 支付（API）**：`POST /auth/register-customer`（`x-tenant` 为商户 slug）→ 登录 → 取购物车 → 加购 2 件 → 结算使用 `WELCOME` 券：`subtotalCents=39800`、`discountCents=500`、`payableCents=39300` → 发起支付 → `POST /mock-payments/{paymentId}/confirm`（支付 `captured`）→ 轮询订单直至 `fulfilling`。断言 `paidCents=39300`、`commissionCents=1965`、发货单 `pending`；后端视图归档到测试附件 `order-fulfilling.json`。
6. **租户端订单列表/详情 + 发货**：`/orders` 定位订单行；截图 `08-tenant-orders.png`。进入详情断言状态徽标 `data-status=fulfilling`；截图 `09`。点击「发货」→ 断言 `data-status=completed`；API 断言订单 `completed`、发货单 `delivered`。
7. **租户端全额退款**：详情页选择 `full` 并提交 → 断言 `data-status=refunded`；截图 `10`。API 断言订单 `refunded`、`refundedCents=39300`、退款单 1 条（`status=succeeded`、`amountCents=39300`、`reason=full`）、库存回补 `onHand=20 / reserved=0 / available=20`。
8. **运营端日终对账 + 导出**：`/reconciliation` 按订单 UTC 业务日运行对账，定位该商户对账行（状态「已平账」、异常数 0），打开明细（「T+1」、三项净额 ¥0.00、退款金额 ¥393.00）；截图 `11-operator-reconciliation.png`。API 断言：当日在租户下仅 1 条 run，`status=matched`、`exceptionCount=0`、`channelNetCents=ledgerNetCents=ordersNetCents=0`。选择该商户执行导出并下载 JSON，断言 `tenantId` 为该商户、`orders` 含本单、`ledgerEntries` 非空；截图 `12-operator-export.png`。
9. 全程收集 `pageerror`，断言为 `[]`。

## 证据文件

| 路径 | 说明 |
|---|---|
| `playwright-report.json` | Playwright JSON 报告（含步骤、断言、附件 `order-fulfilling.json`） |
| `html-report/index.html` | Playwright HTML 报告（本地打开可看每步详情） |
| `e2e-run.log` | 最近一次命令原始 stdout/stderr（UTF-8） |
| `screenshots/01-tenant-login.png` … `12-operator-export.png` | 12 张关键步骤截图 |
| `export/export-<tenantId>.json` | UI 导出并下载的数据包（订单/支付/退款/账本分录/渠道流水等） |
| `test-results/.last-run.json` | 最近一次运行状态 |

## 覆盖边界

- 消费者端本轮无 storefront 页面，下单/支付/确认由 API 请求完成（真实后端 + 真实 mock 渠道，不经 UI）；商户端与运营端全部通过真实浏览器点击。
- 对账异常队列（非 0 异常）与 `platform_support` 只读/越权提示未纳入黑盒主链路；异常检出由后端验收脚本（`scripts/acceptance`）与单测覆盖，RBAC 403 由验收脚本 `cross-tenant-isolation` 覆盖。
- 黑盒运行不清空数据库（随机后缀隔离数据）；如需干净数据按 `docs/runbook.md` 第 0 节重置本仓卷。
