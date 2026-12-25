# 商户端（狐助理企业端）浏览器 E2E 证据汇总

- 日期：2026-12-25
- 分支：`feat/merchant-ui`
- 测试文件：`e2e/merchant-ui.spec.ts`、`e2e/merchant-ui-helpers.ts`
- 证据目录：`docs/adr/evidence/merchant-ui/`

## 运行环境与命令

- 浏览器：`%LOCALAPPDATA%\ms-playwright\chromium-1208\chrome-win64\chrome.exe`
- 最终全量门禁运行（`bun run e2e:blackbox`，2026-12-25，`run-meta.json` 记录 exitCode=0、durationMs=251239）；
  - 隔离 dev 栈由 `scripts/e2e-run.ts` 自起自停：API `http://127.0.0.1:18310`、Operator `http://localhost:18311`、Tenant `http://localhost:18312`、Storefront `http://localhost:18313`；
  - 数据目录：`.data/pglite-e2e`（干净 seed 起步，运行后已删除）；
  - 命令（PowerShell）：

```powershell
$env:PGLITE_DATA_DIR='.data/pglite-e2e'; $env:FOX_API_PORT='18310'; $env:FOX_OPERATOR_PORT='18311'; $env:FOX_TENANT_PORT='18312'; $env:FOX_STOREFRONT_PORT='18313'
$env:E2E_CHROMIUM_EXECUTABLE="$env:LOCALAPPDATA\ms-playwright\chromium-1208\chrome-win64\chrome.exe"
bun run e2e:blackbox
```

  - 全量结果：**31 passed / 0 failed / 0 skipped**（`closed-loop.spec.ts` 1 + `merchant-ui.spec.ts` 30），耗时 251.2 秒（3.7 分钟，单 worker）；
  - 全量报告：`docs/adr/evidence/closed-loop/playwright-report.json`、`docs/adr/evidence/closed-loop/html-report/index.html`、`docs/adr/evidence/closed-loop/run-meta.json`、`docs/adr/evidence/closed-loop/run.log`、`docs/adr/evidence/closed-loop/dev-stack.log`；
  - 本次全量运行重新生成了 `docs/adr/evidence/merchant-ui/screenshots/`（34 张）与 `docs/adr/evidence/closed-loop/screenshots/`（57 张）。
- 单跑 `e2e/merchant-ui.spec.ts` 报告（2026-12-25，`expected=30, unexpected=0, flaky=0, skipped=0`）：
  - 隔离栈 API `18210` / Operator `18211` / Tenant `18212` / Storefront `18213`，数据目录 `.data/pglite-verify-ui`（已删除）；
  - 命令：设置 `E2E_API_URL` / `E2E_OPERATOR_URL` / `E2E_TENANT_URL` / `E2E_STOREFRONT_URL` 与 `E2E_EVIDENCE_ROOT="docs/adr/evidence/merchant-ui"` 后执行 `bunx playwright test e2e/merchant-ui.spec.ts`。

## 最终运行结果

- 测试数：**31 passed / 0 failed / 0 skipped**（`bun run e2e:blackbox`：closed-loop 1 + merchant-ui 30；`merchant-ui.spec.ts` 单独运行为 **30 passed / 0 failed / 0 skipped**，`expected=30, unexpected=0, flaky=0, skipped=0`）
- 耗时：全量 **251.2 秒**（3.7 分钟）；merchant-ui 单独运行 **91.4 秒**（单 worker、Chromium、`fullyParallel=false`）
- 报告：
  - 全量：`docs/adr/evidence/closed-loop/playwright-report.json`、`docs/adr/evidence/closed-loop/html-report/index.html`、`docs/adr/evidence/closed-loop/run-meta.json`
  - merchant-ui 单跑：`docs/adr/evidence/merchant-ui/playwright-report.json`、`docs/adr/evidence/merchant-ui/html-report/index.html`、`docs/adr/evidence/merchant-ui/test-results/.last-run.json`

### 分组通过情况

| 套件 | 用例数 | 结果 |
|---|---:|---|
| 商户端壳层与登录 | 1 | 通过 |
| 角色权限与子账号（5 角色 RBAC 菜单 + 越权 403 + 禁用账号 + 子账号生命周期） | 8 | 通过 |
| 商户端页面 · 工作台与个人（工作台 / 我的中心 / 资料完整度） | 3 | 通过 |
| 商户端页面 · 客户与营销（CRM / 评价 / 营销活动） | 3 | 通过 |
| 商户端页面 · 供应链与合同（采购 / 合同） | 2 | 通过 |
| 商户端页面 · 财务与台账（结算对账 / 财务只读 / 台账 / 模板） | 4 | 通过 |
| 商户端页面 · 协作与沟通（协作看板 / 协同沟通） | 2 | 通过 |
| 商户端页面 · 离线与补录 | 1 | 通过 |
| 商户端页面 · 店铺设置 | 1 | 通过 |
| C 端联动 · 优惠活动与结算 | 1 | 通过 |
| 商户端页面 · 商品与订单履约（商品 / 订单 / 订单详情 / 售后） | 4 | 通过 |

本轮基线运行时发现营销活动用例失败原因为 spec 断言与真实页面/导出文案不一致（页面结束后行内徽标为「已完成」+「复盘」，CSV 导出状态列为「已结束」），已修正 spec 断言；4 页页面源码未做任何修复（**页面缺陷最小修复 0 条**）。

## 18 页清单与截图

| 页面 | 路由 / nav key | 主要断言与写操作 | 截图 |
|---|---|---|---|
| 登录 | `/login` | 账号登录、错误提示、禁用账号提示 `account disabled` | `01-login.png` |
| 工作台 | `/dashboard` | 指标（今日成交额/待发货/待处理售后/在售商品）、7 日趋势、4 条待办勾选持久化、热销商品、导出、打印 | `02-shell-dashboard.png`、`03-dashboard.png` |
| 我的中心 | `/my` | 档案、请假申请提交/撤回、报销提交、资料保存、打印 | `04-my.png` |
| 资料完整度 | `/completeness` | KPI、6 个部门卡、缺漏明细、部门提醒与明细提醒落库、刷新、打印 | `05-completeness.png` |
| 商品管理 | `/products` | 真实统计、导入空/坏表头/混合行校验、成功导入 2 个草稿、行内提交审核、批量上架、新建仓库、库存入库、Tab 切换、导出 CSV、打印 | `30-products.png` |
| 订单中心 | `/orders` | 顶部统计、6 个快捷 chips 与 `order-status-filter` 联动、`order-row`/`data-order-id`、详情跳转、真实发货（顺丰/京东/自提承运商、仓库、运单号、空运单校验、状态变 shipped、API 校验物流）、导出 CSV、打印 | `31-orders.png` |
| 订单详情 | `/orders/$orderId` | 五步步骤条、收货信息、买家备注（—）、商品明细、收款核销、支付/物流信息、返回订单中心、打印；真实发货与待支付订单取消 | `32-order-detail.png` |
| 售后服务 | `/refund-requests` | 3 张 KPI 卡、五步回流流程、待处理按类型统计、记录表、状态筛选、详情 Dialog（流转步骤/订单链接/原因/交接）、真实同意（触发退款并把订单置为已退款）与拒绝、导出 CSV、打印 | `33-refund-requests.png` |
| 会员与客户 | `/crm` | 等级卡、会员行、等级规则弹窗、跟进新增、发券留痕、导出、打印 | `06-crm.png` |
| 评价管理 | `/reviews` | KPI、评价行、回复落库、状态筛选、自动回复开关与模板保存、导出、打印 | `07-reviews.png` |
| 营销活动 | `/marketing` | 四类活动（满减模板保留为满赠文案）、历史筛选、创建/编辑/结束、导出、打印 | `08-marketing.png` |
| 采购管理 | `/purchase` | 供应商、采购单、未签合同拦截、流转入库、筛选、导出、打印 | `09-purchase.png` |
| 合同与电子签 | `/contract` | 合同模板库、发起、会签/审核/签署、存证、额度增减、导出、打印 | `10-contract.png` |
| 结算对账 | `/finance` | 确认结算、提现申请、余额变动、对账运行、财务管理员只读视图、导出、打印 | `11-finance.png`、`11b-finance-readonly.png`、`12-finance-withdraw.png`、`13-finance-runs.png` |
| 台账中心 | `/ledger` | 新建单据流转归档、新建账期锁账归档、台账视图、导出、打印 | `14-ledger.png` |
| 单据模板 | `/templates` | 新建、编辑、版本、复制、停启用、导出、打印 | `15-templates.png` |
| 协作看板 | `/collab` | 指标、筛选、新建协作、推进/闭环、导出、打印 | `24-collab.png` |
| 协同沟通 | `/chat` | 会话筛选、新建会话、发送消息、成员提示 | `25-chat.png` |
| 离线与补录 | `/offline` | 设备与规则、补录创建、提交复核、驳回重提/通过、导出、打印 | `26-offline.png` |
| 店铺设置 | `/shop-profile` | 店铺信息保存、通知开关、员工账号生命周期、店铺资料旧表单、导出、打印 | `27-shop-profile-settings.png`、`28-shop-profile-accounts.png`、`29-shop-profile-profile.png` |

C 端联动截图：`16-storefront-home-promos.png`、`17-storefront-cart-coupon.png`、`18-storefront-checkout.png`、`19-storefront-order-coupon.png`、`20-storefront-cart-seckill.png`、`21-storefront-order-seckill.png`、`22-storefront-cart-fullreduce.png`、`23-storefront-order-fullreduce.png`。

## 本轮新增 4 页测试的写操作与断言

所有写操作均带唯一后缀（`suffix()` 或每次随机 `idempotencyKey`），重跑不冲突；统计采用相对变化或从 API 读取当前值，不依赖固定总数。

### 商品管理（`30-products.png`）

- 内容断言：`page-products`、标题与副标题正则（`共 N 个商品 · 在售 X · 缺货 Y`）、商品行数量与 `/merchant/products` 一致、种子商品 `demo-prod-001`「月子餐 · 三餐三点」为 `on_sale`、商品/库存 Tab、仓库条、导入/新增/导出/打印入口。
- 导入 Dialog（真实写）：
  - 空内容提交 → `product-import-error`「请先上传 CSV 文件或粘贴 CSV 内容。」
  - 缺列/坏表头 CSV（`名称,价格`）→ 结果区「成功导入 0 个商品，1 行导入失败：第 1 行 CSV 表头需为：商品名称,类目,售价,库存,商品卖点」+ toast「未导入任何商品」，并调用 API 确认坏表头商品未落库。
  - 混合 CSV（2 行合法 + 空名称行 + 不存在类目行）→「成功导入 2 个商品，2 行导入失败」，逐行展示「第 4 行 商品名称不能为空」「第 5 行 类目不存在：不存在的类目」；API 校验新增 2 条草稿商品、描述/售价（1250/3900 分）/单一 SKU 与 CSV 一致；`products-notice` 同步。
- 状态变化（真实写）：
  - 对导入商品 A 点击行内「提交审核」→ toast「已提交平台审核」，行 `data-product-status` 变 `pending_review`，API 复查状态落库。
  - 对导入商品 B 勾选 `product-select-checkbox` →「批量上架（1）」→ toast「已批量上架 1 个商品」，行状态变 `pending_review`，API 复查。
  - 切换「库存与流水」Tab，校验库存行/仓库行/流水行；新建唯一仓库（toast「仓库已创建」）；对导入商品 B 的 SKU 向新仓库入库 7 件（toast「库存入库成功」，`products-notice` 含「已入库 7 件」），并轮询 `/merchant/inventory` 校验对应 `skuId + warehouseId` 的 `onHand=7`。
- 导出/打印：`export-csv` 下载断言文件名 `商品列表_YYYYMMDD.csv`、UTF-8 BOM、表头「商品名称,类目,售价,库存,状态,更新时间」，内容含 A/B 商品名与 `pending_review`；`print-page` stub `window.print` 计数递增。

### 订单中心（`31-orders.png`）

- 测试数据：通过 C 端 API 注册新客户 → 新建地址 → 加购 `demo-sku-003a` → checkout → pay → mock confirm，并轮询商户端 `/merchant/orders/{id}` 直到 `paid/fulfilling` 且已由 outbox 生成 shipment（seed 订单无 payment/shipment，不能直接发货）。
- 内容/筛选断言：`page-orders`、顶部统计正则（`今日 X 单 · 待发货 Y · 待售后 Z`）、全部 6 个 chips 文案与 `aria-pressed`、`order-status-filter`、刷新/批量发货按钮；`order-row[data-order-id]` 含订单号与金额。
  - 点击「待发货」chip → 仅显示 `paid/fulfilling` 行；select 切到 `pending_payment` → 新订单行消失且仅剩待支付行；切回 `to_deliver` → 新订单行恢复；点「全部」恢复。
- 跳转断言：`order-detail-link` 的 `href=/orders/{id}`，点击后进入 `page-order-detail`，点「返回订单中心」回 `/orders`。
- 真实发货（UI 写操作）：点行内「发货」打开 `order-ship-dialog`；空运单号确认 → `order-ship-error` 提示运单号；选择承运商「京东物流」、仓库第 1 项、填唯一运单号 → 确认；toast「发货成功，库存已扣减，C 端已同步物流」，弹窗关闭，行 `data-order-status=shipped` 且文案「已发货」；API 校验订单 `shipped`、shipment `carrier=京东物流`/`trackingNo`/`status=shipped`。
- 导出/打印：下载 `订单列表_YYYYMMDD.csv`，BOM + 表头「订单号,买家,金额,状态,下单时间」，含新订单号、`49.00`、`shipped`；`print-page` stub。

### 订单详情（`32-order-detail.png`）

- 测试数据：同法创建 1 笔已支付可发货订单 + 1 笔待支付订单。
- 内容断言：从订单列表点 `order-detail-link` 进入 `page-order-detail`/`order-detail-page`；标题「订单详情」与 `订单号 {orderNo}`；`order-detail-step-list` 5 个步骤「下单/付款/发货/完成/收款核销」；状态徽标 `paid|fulfilling`；收货人、地址（广东省 中山市 火炬开发区 + 唯一地址）、买家备注「—」、商品明细（1 行、¥49.00、未回补）；收款核销说明全文；支付信息/物流信息区块；`order-detail-back` 文案「返回订单中心」且 `href=/orders`；`print-page` stub。
- 真实发货（UI 写操作）：`order-deliver-button` → 弹窗；空运单号提交 → `order-deliver-error`「请填写运单号。」；选「顺丰速运」+ 仓库 + 唯一运单号 → 确认；toast「发货成功，库存已扣减，C 端已同步物流」；状态徽标 `shipped`/「已发货」、发货按钮消失、页面显示承运商与运单号、`order-detail-notice` 含「订单 {orderNo} 已通过顺丰速运发货，运单号 …」；API 校验订单与 shipment。
- 取消待支付订单（UI 写操作）：直接访问 `/orders/{pendingId}`，`order-cancel-button` → `order-cancel-dialog` → 确认 → toast「订单已取消」，状态徽标 `cancelled`/「已取消」、取消按钮消失、步骤提示「订单已取消，未进入后续履约环节。」；API 校验取消；点返回链接回 `/orders`。

### 售后服务（`33-refund-requests.png`）

- 测试数据：创建 2 笔已支付订单，通过 `POST /storefront/orders/{tenantId}/{orderId}/refund-requests` 各造 1 条 `pending` 退款申请（全额，唯一原因 `退款 · E2E同意-…` / `退款 · E2E拒绝-…`）。
- 内容断言：`page-refund-requests`/`refund-requests-page`；顶部描述 `待处理 N 单 · 平均处理时长 4.2 小时 · …`（N 从 API 当前 pending 数计算）；`refund-kpi-pending` 数值与按原因拆分的「退款 x · 退货 y · 换货 z」、`refund-kpi-rate` 1.8%、`refund-kpi-satisfaction` 96%；`refund-flow-card` 五步「客服受理/退货入库验收/二次质检/财务退款 / 换货补发/回写订单与库存」；`refund-status-filter`、刷新按钮。
- 详情 Dialog：目标行 `refund-request-row[data-refund-request-id]` 状态 `pending`/「待审核」；点 `refund-detail-button` 打开 `refund-detail-dialog`，断言标题 `售后详情 · {id}`、退款流程 4 步、`refund-detail-reason` 为唯一原因、`refund-detail-order-link` 文案与 `href` 指向原订单、`refund-detail-handover`「当前节点：待审核 / 责任人：— / 下一环节：—」，关闭。
- 真实写操作：
  - 同意：`refund-approve-button` → `refund-decision-dialog`「同意退款申请」，填唯一备注 → 提交 → toast「已同意退款申请」，行状态 `approved`/「已同意」；API 校验申请状态/备注/订单号，并校验原订单最终 `refunded`。
  - 拒绝：`refund-reject-button` → 弹窗「拒绝退款申请」，空备注时提交按钮禁用；填唯一拒绝原因 → 提交 → toast「已拒绝退款申请」，行状态 `rejected`/「已拒绝」；API 校验申请状态/备注，拒绝订单保持 `paid|fulfilling`。
  - 统计变化：轮询 API pending 数变为 `pendingBefore - 2`，KPI 数值与顶部描述同步更新。
  - 筛选：依次选 `approved` / `rejected` / `pending` / 全部，断言仅显示对应状态行（空状态显示「该状态下暂无售后申请」），最后恢复全部。
- 导出/打印：下载 `售后列表_YYYYMMDD.csv`，BOM + 表头「售后单号,订单号,类型,原因,金额,状态,下一环节,责任人」，内容含两条申请 ID、原因、`approved`、`rejected`；`print-page` stub。

## RBAC、子账号与 C 端联动证据

- RBAC 5 角色菜单可见性逐一断言（主管理员 18 项；订单管理员 9 项；商品管理员 8 项；客服管理员 8 项；财务管理员 9 项），同时断言无权菜单链接数量为 0；侧栏角色标签分别显示主管理员/订单管理员/商品管理员/客服管理员/财务管理员。
- 越权接口校验：订单管理员读/写子账号、商品管理员发起合同/读 CRM、客服管理员同意退款/发起合同、财务管理员创建活动均返回 403 `ApiForbidden` + `missing_permission`。
- 禁用账号 `13900000009` 登录返回 `account disabled`；子账号生命周期覆盖创建（订单专员/`merchant_order`）、非法角色 `merchant_admin` 400 `role not allowed`、停用后登录 401 `account disabled`、启用恢复登录、重置密码旧密码失效/新密码 `Abcd1234` 可登录、主管理员停用/重置返回 422 `primary_admin_immutable`，并在 `finally` 清理停用。
- C 端联动：新客户 UI 注册；券 `demo-campaign-6` 领取成功生成 `CP-` 券码并写入 `/storefront/promos/mine`，重复领取 422；拼团 `demo-groupbuy-1` 参团成功（开放或已成团两种路径均校验角标与公开接口一致）；三笔真实订单：
  - 优惠券单：商品 2×¥49.00 小计 9800 分，券减 500 分，应付 9300 分，订单 `couponCode` 为券码；
  - 秒杀单：2×¥19.90 小计 3980 分，优惠 0，应付 3980 分，无券；
  - 满减单：2×¥128.00 小计 25600 分，满 200 减 30（3000 分），应付 22600 分，无券。

## CSV 导出 / 导入 / 打印覆盖

- 导出：浏览器真实触发下载，逐项校验 `suggestedFilename = {base}_YYYYMMDD.csv`、UTF-8 BOM（`EF BB BF`）、CRLF 行、表头与非空内容；覆盖工作台（今日指标）、我的中心无导出按钮、完整度无导出、CRM 客户列表、评价列表、活动列表、采购列表、合同列表、结算台账、台账单据/账本/账户、单据模板、协作单据、子账号、离线补录、商品列表、订单列表、售后列表。
- 导入：商品管理弹窗覆盖空内容、坏表头、空名称行、不存在类目行与合法行混合，校验逐行错误提示、成功计数、API 落库（草稿 + 单 SKU + 库存）与界面行出现。
- 打印：所有有打印按钮的页面通过 `clickPrint` 将 `window.print` 替换为计数 stub 并断言触发，不产生实际打印/PDF。

## 已知限制与后端缺口

- 手机预览二维码为占位 toast（无手机端/H5 预览）；店铺装修不生成真实二维码。
- demo CRM 客户（`demo-customer-*`）仅作为 `users` 展示/统计记录写入，不创建可登录身份；需要登录的 C 端流程使用新注册客户。
- `finance` 导出已中文化（表头「账期,订单笔数,成交额,退款,佣金,应结金额,状态」，状态映射「待结算/已结算」），其中订单笔数、退款、佣金列当前为占位「—」。
- 活动结束后列表徽标显示「已完成」并出现「复盘」操作（CSV 导出状态列为「已结束」），两处文案口径未统一。
- 无独立满赠实体：活动模板沿用「满减满赠」，后端只建模满减阶梯，不扣赠品库存。
- 订单详情「买家备注」与售后详情「责任人 / 下一环节」当前 API 无对应字段，界面固定显示「—」。
- 发货仓库仅在 UI 选择并展示，`POST /merchant/orders/{id}/deliver` 请求体只接收 `carrier` 与 `trackingNo`，仓库选择不随请求落库/扣减指定仓。
- seed 订单只写入 `orders`/`order_items`/`refund_requests`，没有 `payments` 与 `shipments` 记录：
  - 对 seed 的 `paid` 订单直接发货会返回 422 `shipment_not_created`（页面本地化为「该订单尚未生成发货单，暂时无法发货。」）；
  - 对 seed 的 pending 售后单直接同意会因缺少支付记录触发 `no_payment`，无法完成退款。
  - 因此订单/订单详情/售后用例通过 C 端 API 真实下单并完成 mock 支付，等待 outbox 生成 shipment 后再在 UI 执行发货与售后审批；后端侧未修改。
- 原型硬编码统计（售后满意度 96%、退款率 1.8%、活动参与人数/GMV 等）来自 `merchant_kpi_cards`/`merchant_distribution_stats` 或 seed 固定值；部分 KPI/文案保留原型字面值。
- 协同沟通/通知为租户内落库，不接 WebSocket/外部短信/推送；CRM 发券、完整度提醒等为记录动作。
- 电子签为状态机假签，不接第三方电子签；额度计数真实落库。
- 旧闭环 e2e（`e2e/phases/*`）仅做匹配新 UI 的最小路由/选择器/文案适配（登录落地 `/dashboard`、店铺资料 tab、仓库条、订单标题与发货弹窗、财务资金 tab），业务流程步骤未改变。

## 证据文件列表

- `docs/adr/evidence/merchant-ui/summary.md`（本文件）
- `docs/adr/evidence/merchant-ui/playwright-report.json`
- `docs/adr/evidence/merchant-ui/html-report/index.html`
- `docs/adr/evidence/merchant-ui/test-results/.last-run.json`
- `docs/adr/evidence/merchant-ui/screenshots/`：
  - `01-login.png`
  - `02-shell-dashboard.png`、`03-dashboard.png`
  - `04-my.png`、`05-completeness.png`、`06-crm.png`、`07-reviews.png`、`08-marketing.png`
  - `09-purchase.png`、`10-contract.png`
  - `11-finance.png`、`11b-finance-readonly.png`、`12-finance-withdraw.png`、`13-finance-runs.png`
  - `14-ledger.png`、`15-templates.png`
  - `16-storefront-home-promos.png`、`17-storefront-cart-coupon.png`、`18-storefront-checkout.png`、`19-storefront-order-coupon.png`
  - `20-storefront-cart-seckill.png`、`21-storefront-order-seckill.png`、`22-storefront-cart-fullreduce.png`、`23-storefront-order-fullreduce.png`
  - `24-collab.png`、`25-chat.png`、`26-offline.png`
  - `27-shop-profile-settings.png`、`28-shop-profile-accounts.png`、`29-shop-profile-profile.png`
  - `30-products.png`、`31-orders.png`、`32-order-detail.png`、`33-refund-requests.png`
