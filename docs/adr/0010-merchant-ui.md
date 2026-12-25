# ADR-0010 商家端（狐助理企业端）：18 页真实 API、业务域后端与 C 端营销联动

- 日期：2026-12-25
- 状态：已接受（本轮交付记录；未推翻 ADR-0001–0009，对 ADR-0008 的前端范围作追加）

## 背景

按原型「狐助理企业端」的商家电脑端页面，把 `packages/web-tenant` 从 W5 的 7 个基础页扩展为 18 个菜单页，视觉与内容 1:1 对齐原型，同时不改动 `packages/effect-ts` 既有的身份/租户/商品/订单/售后/资金闭环。原型的 12 块内容没有对应后端，需要在现有分层内补齐真实域（表、迁移、领域、HTTP、RLS、OpenAPI、seed、验收），并让营销活动真实参与消费者商城（`packages/web-storefront`）算价。

前置约束：

- 视觉只用 `@fox-mall/web-core` 组件 + `theme.css` token（本轮新增 `checkbox`、`progress`、`separator`、`switch`、`tabs`、`toast`、`tooltip`），不复制原型 CSS；不做手机端/其他角色端。
- 18 页全部接真实 API，写作尽量落库；原型中的本地交互（tab、筛选、弹窗、toast、跳转）保留。
- 保留旧路由与旧 API 能力；`test-merchant` 与既有闭环行为不变；演示数据落独立租户。

## 决定

### 1. 前端范围与视觉

- `packages/web-tenant` 实现 18 个页面：我的中心、工作台、资料完整度、商品管理、订单中心、售后服务、会员与客户、评价管理、营销活动、采购管理、合同与电子签、结算对账、台账中心、单据模板、协作看板、协同沟通、离线与补录、店铺设置。
- 全部页面通过共享类型化客户端（`docs/openapi.json` → `bun run gen:client` 生成的 `packages/web-core/src/api/schema.d.ts`）调用真实 API，加载/空/错误（可重试）状态沿用 `web-core` 约定；金额整数最小货币单位 + `formatCents`，写操作禁用提交中按钮。
- 旧 5 页按原型重写但保留旧功能：`/finance` 用 tab 整合「结算/资金（余额、结算单、提现申请与记录）/对账运行」；`/shop-profile` 用 tab 保留旧店铺资料表单并接入店铺设置域；`/products` 保留商品/SKU/多仓库存/二级类目/编辑，新增 CSV 模板下载与批量导入；`/orders`（含 `/orders/$orderId` 发货与承运商/运单号）与 `/refund-requests`（同意/拒绝）保留旧接口能力并套用新外壳。

### 2. 路由

- 保留旧路由：`/login`、`/apply`、`/products`、`/orders`、`/orders/$orderId`、`/refund-requests`、`/finance`、`/shop-profile`。
- 新增路由：`/dashboard`、`/my`、`/completeness`、`/crm`、`/reviews`、`/marketing`、`/purchase`、`/contract`、`/ledger`、`/templates`、`/collab`、`/chat`、`/offline`。
- `/` 重定向 `/dashboard`；登录成功默认进入 `/dashboard`。受保护路由仍由 `RequireAuth` 守卫。

### 3. 外壳与菜单（`packages/web-tenant/src/lib/merchant-nav.ts`、`components/merchant-shell.tsx`）

- 侧栏品牌「狐助理企业端」（徽标「狐」）+ 租户名称；18 项菜单按 6 组展示：
  - 个人：我的中心
  - 经营看板：工作台、资料完整度、协作看板、协同沟通、离线与补录、订单中心、售后服务、会员与客户、评价管理、营销活动
  - 仓储供应：采购管理
  - 财务法务：结算对账、合同与电子签、台账中心、单据模板
  - 系统与运营：店铺设置
  - 其他：商品管理
- 每项绑定权限点（`merchant.my.read`、`merchant.dashboard.read`、`merchant.completeness.read`、`catalog.read`、`order.read.tenant`、`merchant.crm.read`、`merchant.review.read`、`merchant.marketing.read`、`merchant.purchase.read`、`merchant.contract.read`、`finance.read`、`merchant.ledger.read`、`merchant.template.read`、`merchant.collab.read`、`merchant.chat.read`、`merchant.offline.read`、`merchant.settings.read`）：前端按 `ROLE_PERMISSIONS` 合并角色权限隐藏无权限菜单与分组；后端对应端点仍二次校验（无权限 403 `missing_permission`）。
- 侧栏底部显示 `<角色>管理员`（`ROLE_FOOTER_LABELS`）与截断的租户简称（`tenantShortName`：≤6 字原样，否则前 6 字加 `…`），并保留退出登录。
- 顶栏：移动端品牌、面包屑「商家端 / 当前页」、每页占位文案的搜索框（`searchHintForPath`，提交为 toast 提示）、铃铛（`data-testid=topbar-bell`）→ `/chat`、设置（`topbar-settings`）→ `/shop-profile`、头像（`topbar-avatar`）→ `/my`。

### 4. 后端分层与迁移

- 遵循既有分层：`domain/merchantUi.ts` 放纯 Schema/类型；`application/merchantOps.ts` 声明三个服务接口；`infra/merchantOpsCore.ts`、`infra/merchantOpsBiz.ts`、`infra/storefrontPromo.ts` 承载实现（`TenantTx`/`PlatformTx`、`authorize`、审计、`Clock`）；`transport/http/handlers/MerchantOpsCoreHandlers.ts`、`MerchantOpsBizHandlers.ts` 映射 HTTP，错误在 transport 边界映射。`Api.ts` 注册后重生成 `docs/openapi.json` 与 `packages/web-core/src/api/schema.d.ts`（`bun run openapi` + `bun run gen:client`）。
- 共享服务（均挂在 `/merchant/ops/*`，消费者营销挂在 `/storefront/promos/*`）：
  - `MerchantOpsCoreService`：37 个 HTTP 端点（工作台、我的中心、资料完整度、台账、单据模板、协作看板、协同沟通、离线补录、子账号、CSV 导出、商品导入）。
  - `MerchantOpsBizService`：20 个端点（CRM、评价管理、营销活动、采购管理、合同与电子签、店铺设置与通知）。
  - `StorefrontPromoService`：4 个端点（`GET /storefront/promos`、`GET /storefront/promos/mine`、`POST /storefront/promos/coupons/claim`、`POST /storefront/promos/group-buys/join`）。
- 迁移 `packages/effect-ts/migrations/0004_merchant_ui.ts`：
  - 新增 39 张租户表（`merchant_subaccounts`、`merchant_todos`、`merchant_staff_*`、`merchant_completeness_*`、`merchant_ledger_*`、`merchant_doc_template*`、`merchant_collab_items`、`merchant_chat_*`、`merchant_offline_*`、`merchant_campaign*`、`merchant_group_buy*`、`merchant_coupon_grants`、`merchant_suppliers`、`merchant_purchases`、`merchant_contract*`、`merchant_crm_*`、`merchant_review_*`、`merchant_kpi_cards`、`merchant_distribution_stats`、`merchant_dashboard_*`、`merchant_settings_qualifications`）与 4 张以 `tenant_id` 为主键的 keyed 表（`merchant_contract_quota`、`merchant_shop_settings`、`merchant_notification_settings`、`merchant_review_settings`）。
  - 全部租户表与 keyed 表启用 `ENABLE` + `FORCE ROW LEVEL SECURITY`（策略 `tenant_id = current_setting('app.tenant_id', true)`），与既有 Postgres 双连接（owner + `app_user`）一致；每张表都有 `*_tenant_idx (tenant_id)` 索引，另加台账、聊天、活动、合同事件、拼团成员唯一等复合/唯一索引；向 `app_user` 授权。
  - `mock_idp_identities` 新增 `disabled boolean NOT NULL DEFAULT false`，停用子账号登录返回 401。
  - 守卫测试同步更新 39 租户表 + 4 keyed 表与 10 张全局表清单（`test/schema-rls.test.ts` 等）。

### 5. 业务域

| 域 | 落地要点 |
|---|---|
| 工作台 | `/merchant/ops/dashboard` 由真实库聚合：今日成交额（含较昨日与单数）、待发货订单（含超 24 小时）、待处理售后（退款/退货/换货拆分）、在售商品（缺货/下架）、近 7 日趋势、今日待办（可勾选持久化）、热销商品；复用 `merchant_kpi_cards`/`merchant_dashboard_*` 作为 seed 与展示口径。 |
| 我的中心 | 员工档案（工号/部门/岗位/入职/完整度/手机/紧急联系人/银行卡/证件说明）、申请（新增 → 待审核 → 撤回）、报销（新增待审核）、工资条列表；`PUT /merchant/ops/my/profile` 更新并持久化，页面有打印。 |
| 资料完整度 | KPI、部门列表、缺漏事项；`POST /merchant/ops/completeness/:id/remind` 写入 `last_reminded_at_ms` 并持久化。 |
| 会员与客户 | 真实 C 端用户与订单聚合出会员视图（姓名/脱敏手机/等级/积分/累计消费/最近下单/标签/订单数），含 KPI、等级与跟进记录；可新增跟进、给会员发券（`POST /merchant/ops/crm/:customerId/coupon`，写入跟进记录并关联活动）。演示客户为写入 `users` 的独立记录（见取舍）。 |
| 评价管理 | 来自真实 C 端评价（`customer_reviews`）与部分演示评价：KPI（综合评分/好评率/待回复/回复率）、评分分布、差评原因、设置（自动回复开关与模板落库）；`POST /merchant/ops/reviews/:id/reply` 回复落库（`merchant_review_replies`），已回复状态与时间可见。 |
| 营销活动 | 四类活动（`coupon` 优惠券、`seckill` 限时秒杀、`groupbuy` 拼团、`fullreduce` 满减）列表与创建/更新/上下线/结束；优惠券支持满减、折扣（`discountBps`）与代金券（无门槛 `thresholdCents: 0`）；秒杀含活动价、时段与 `limitPerUser`；拼团含 `groupSize` 与拼团价；模板库 4 个。活动状态 `draft/scheduled/active/ended`，GMV/参与人数与统计按 seed 与接口返回展示。 |
| 采购管理 | 供应商与采购单列表/KPI；新建采购单校验供应商存在且已签合同（`contract_signed`，未签合同返回 422 `supplier_contract_required` 并带合同号）；采购状态流转（待审核 → 进行中 → 已完成 → 已取消，终态不可再改 422 `purchase_closed`）；已完成写入「已入库」备注。 |
| 合同与电子签 | 合同起草 → 部门会签 → 财务审金额 → 老板终审 → 电子签归档（`draft → dept_review → finance_review → boss_review → pending_sign → active`，可拒签 `rejected`，可催办）；提交预占电子签额度、拒签释放，状态转移非法返回 422 `invalid_contract_transition`；每次动作写 `merchant_contract_events`；模板库 3 个。电子签额度 `merchant_contract_quota` 初始 `total=300, used=114`（剩余 186）真实落库并随动作增减。 |
| 台账中心 | 4 个账册（财务账/人事账/仓库与生产账/业务与机构账）及下属账户（列定义 + 行数据）；单据新建（自动归入进行中账期、待审核）、状态更新（非法状态 400）、账期新建与推进（进行中 → 已锁定 → 已归档，已锁备注「只读，调整走调账凭证」）；KPI 与规则说明。 |
| 单据模板 | 模板列表/新建/编辑（版本号递增并写 `merchant_doc_template_versions` 快照）/启用停用/复制（副本名为原名 +「（副本）」，版本重置 1）/版本历史；字段编辑与四项开关（编辑锁、版本日志、自动归档、允许导出）。 |
| 协作看板 | 跨部门在途单据 KPI 与列表（当前节点/下一节点/责任人/停留时长/超时标记）；新建、推进到下一节点（指定下一节点与责任人，`stayLabel` 变「刚刚」）、标记闭环（`已闭环`）。 |
| 协同沟通 | 5 类会话（群聊/协作/私聊/公告）列表、未读与成员数；新建会话、发消息（更新会话 preview 与时间并持久化）。顶栏铃铛直达。 |
| 离线与补录 | 设备状态 5 项、5 个部门分类补录规则（人事考勤/财务做账/仓储出入库/生产报工/业务服务）、记录列表与 KPI；新建记录（待补录）→ 提交复核（填凭证，待复核）→ 复核通过/驳回（已通过/已驳回），非待复核状态再复核返回 422 `offline_not_reviewable`。 |
| 店铺装修与设置 | 店铺设置读取/保存（主营类目、简介、营业状态、配送范围、主题、资质列表）、通知开关（新订单/售后/合同到期）；与 `/shop-profile` 的旧店铺资料（`displayName/logoUrl/announcement`）并存于该页 tab。 |
| 子账号 RBAC | 固定 5 个角色：`merchant_admin`、`merchant_order`、`merchant_goods`、`merchant_support`、`merchant_finance`；权限矩阵见 `merchant-nav.ts`（前端隐藏）与后端 `authorize`（二次校验、403 `missing_permission`）。主管理员可新增子账号（`merchant_order`/`merchant_goods`/`merchant_support`/`merchant_finance` 四选一，创建 `merchant_admin` 返回 400 `role not allowed`）、停用/启用、重置临时密码（默认 `Abcd1234`），子账号可真实登录；主管理员账号不可停用/重置（422 `primary_admin_immutable`）；`13900000000` 仍为 `test-merchant` 主管理员。 |

### 6. 导出、导入与打印

- CSV 导出：`GET /merchant/ops/export?kind=` 返回 `{ kind, filename, content }`，内容为 UTF-8 BOM（`\uFEFF`）+ CSV（CRLF）。`kind` 支持：`dashboard`、`products`、`orders`、`refunds`、`crm`、`reviews`、`campaigns`、`purchases`、`contracts`、`ledger`、`templates`、`collab`、`offline`、`subaccounts`、`finance`，以及 `ledger-book:<bookKey>`、`ledger-account:<accountId>`（验收覆盖 17 种含 `ledger-book:finance`、`ledger-account:ledger-acct-finance-expense`）。部分列在缺少真实来源时写占位 `—`（见取舍）。
- 商品批量导入：`POST /merchant/ops/products/import` 接收 `{csv}`，表头必须为「商品名称,类目,售价,库存,商品卖点」；按类目名匹配启用类目、生成草稿商品与一个 SKU（价格/库存写入），返回 `{createdCount, errors:[{row,message}]}`，行级错误（缺名称、负价格等）逐行反馈且不创建该行；商品页提供同表头的 CSV 模板下载。
- 打印：各页「打印」按钮调用浏览器 `window.print()`，不做服务端 PDF。

### 7. C 端联动（`packages/web-storefront`）

- `GET /storefront/promos` 公开返回活动标签（秒杀活动价、满减标签、拼团）、可领优惠券与进行中的拼团；登录消费者可再用 `GET /storefront/promos/mine` 看到已领券并领券（`POST /storefront/promos/coupons/claim`，重复领取 422 `coupon_already_claimed`，发 `CP-` 前缀券码）。`promos` 为空（未登录且无活动）时商城保持原闭环展示与算价兼容。
- 算价：购物车与结算按当前生效活动计算——秒杀命中商品 SKU 且在时段/限购内使用活动价；满减按阶梯 `tiers`（或 `thresholdCents/discountCents`）取最优一档；已领优惠券按规则（满减/折扣/代金券）抵扣并在下单时核销；`couponCode` 写入订单。`fullreduce` 只在算价时生效，不改变商品原价展示；拼团仅记录参团（`merchant_group_buy_members`）与人数，人数达到 `groupSize` 置 `formed` 并从公开可参团列表消失（重复参团 422 `already_joined`），**不改结算价格**。
- 页面：首页/商品列表/商品详情展示活动价、活动标签、领券入口与拼团入口；购物车/结算展示优惠估算与已选券；活动模块独立组件（`components/promo.tsx`、`lib/promo.ts`）。

### 8. 演示 seed（`packages/effect-ts/scripts/seedMerchantDemo.ts`，由 `seed.ts` 调用）

- 独立演示租户：`tenant-demo-zhongshan`（slug `zhongshan-muying`，名称「中山火炬母婴生活馆」，`kind=merchant`、`status=active`），不修改 `test-merchant` 及其它租户。
- 演示账号（密码均为 `Abcd1234`）：主管理员 张经理 `13900000001`（`merchant_admin`）、林晓 `13900000002`（`merchant_order`）、陈果 `13900000003`（`merchant_goods`）、周敏 `13900000004`（`merchant_support`）、赵会计 `13900000005`（`merchant_finance`）；停用账号 `13900000009`（小林，`disabled=true`，登录 401）；`13900000000` 仍为 `test-merchant` 主管理员。
- 演示数据：76 个商品（70 个已审核 + 6 个草稿）与 4 个二级类目、近 7 日订单（今日 46 笔含待支付/已取消等）与退款申请（含 `SH1208003` 等）、6 条 CRM 客户档案与 4 条评价、7 个活动 + 4 个活动模板、3 个供应商 + 3 张采购单、8 份合同 + 3 个合同模板（电子签额度 300/已用 114）、4 本台账/3 个账期/4 个单据模板、8 条协作单据、5 个会话、5 台离线设备/5 个补录部门规则/多条补录记录、店铺设置与通知设置、KPI/分布/趋势/热销商品。
- 财务演示数据：对账 `demo-recon-2026-12`（`2026-12`，matched，1842000）、`demo-recon-2026-11`（`2026-11`，matched，7333400）；结算单 `demo-settlement-2026-12`（pending，1842000）、`demo-settlement-2026-11`（confirmed，7333400）；提现 `demo-withdrawal-2026-11`（paid，500000）。
- 幂等：所有演示记录按固定 id（keyed 表按 `tenant_id`）`ON CONFLICT ... DO UPDATE`，可重复运行/升级旧库而不删除其它数据；`test-merchant` 与旧闭环 seed 行为不变。

### 9. 本地端口与数据目录覆盖

- `scripts/dev.ts`、`scripts/e2e-run.ts` 与三个前端 `vite.config.ts` 统一读取 `FOX_API_PORT`（`dev` 亦回退 `PORT`）、`FOX_OPERATOR_PORT`、`FOX_TENANT_PORT`、`FOX_STOREFRONT_PORT`，默认 8010–8013；三个 `web-*/package.json` 的 `dev`/`preview` 去掉硬编码 `--port`，使脚本传入的覆盖对单独启动与 e2e 生效（带 `strictPort`）。
- `PGLITE_DATA_DIR` 可指定 PGlite 数据目录（相对仓库根解析，默认 `.data/pglite`）；e2e 的 `E2E_*_URL`/`E2E_CHROMIUM_EXECUTABLE` 等既有覆盖保持。

### 10. 验证

- 验收：`scripts/acceptance/merchant-ui.ts` 注册到 `scripts/acceptance/run-all.ts` 的 `--group merchant-ui`（及默认全量运行），19 步覆盖：演示/旧账号登录与停用账号、子账号 RBAC 越权、工作台、我的中心、资料完整度、CRM、评价、营销活动生命周期、采购与合同拦截、合同全流程与额度增减、台账、模板、协作、沟通、离线补录、子账号生命周期、17 种 CSV 导出（BOM/CRLF/文件名）、商品导入（成功/行级错误）、C 端 promos/领券/拼团/秒杀/满减/券/拼团算价；通过状态由全量门禁验证，证据写入 `docs/adr/evidence/phase1/merchant-ui.{json,txt}` 与 `summary.*`。
- 浏览器：新增 Playwright `e2e/merchant-ui.spec.ts` 覆盖商家端 18 页真实浏览器，截图/汇总归档在 `docs/adr/evidence/merchant-ui/`；既有 `e2e/closed-loop.spec.ts` 保持回归；通过状态由全量门禁验证。
- 全量门禁：`bun run typecheck`、`bun run lint`、`bun run build:web`、`bun run test`、`bun run acceptance`、`bun run e2e:blackbox`（以及 `bun run verify:openapi` 防漂移）；本轮通过状态由全量门禁验证，不在此记录未经复核的数字。

## 取舍与已知限制

- **手机预览二维码占位**：店铺设置页「手机预览」不生成真实二维码（不做手机端），点击为占位 toast。
- **演示 CRM 客户身份**：演示客户（`demo-customer-*`）写入 `users` 作为展示/统计记录，不创建 mock IdP 登录身份，不能用于需要登录的 C 端流程；需要登录的流程使用 `test customer`（`13800000000`）或新注册客户。
- **商品导入生成草稿**：导入按表头生成草稿商品与单一 SKU，后续仍需在商品页编辑/提审；不生成多规格 SKU、不直接上架。
- **导出占位列**：部分导出列缺少真实来源时写 `—`（如评价订单号、部分售后原因/联系人、台账户空的字段、合同关联号等）；`finance` 导出在无真实行时可为仅表头 CSV。
- **原型硬编码统计**：原型中的统计/展示文案（如售后满意度 96%、评价分布、KPI 卡片、活动 GMV 等）以 `merchant_kpi_cards`/`merchant_distribution_stats`/seed 固定值落库保留字面或由 seed 汇总，不全部由实时库重算；原型中非商家端的工厂/人事/生产类文案按原型内容保留展示。
- **满赠**：活动模板名沿用原型「满减满赠」，当前后端只建模满减阶梯（`fullreduce` + `tiers`），没有独立赠品记录实体与赠品库存扣减；若需真正满赠需另加规则与库存策略。
- **电子签为状态机假签**：不接第三方电子签服务商，对方同意/拒签由动作状态模拟；额度计数真实落库但不等同真实计费。
- **协同沟通/通知**：会话与消息为租户内落库，不接 WebSocket/推送；铃铛仅为 `/chat` 入口。资料完整度提醒、CRM 发券等为记录/关联动作，不发送外部短信/推送。
- **旧页面与旧 API 并存**：`/finance` 等旧页重写后仍调用原 `/merchant/finance/*`、`/merchant/shop-profile` 等接口；新老能力同页 tab 共存，后续若合并需统一契约。
- **迁移 0004 的 RLS/全局表守卫**：39 张租户表 + 4 张 keyed 表全部纳入 RLS 与索引守卫；PGlite 模式仍为单连接、应用层租户过滤，真 Postgres 路径提供 RLS 底线。
- **e2e 浏览器依赖**：沿用 `E2E_CHROMIUM_EXECUTABLE` 或安装匹配版本 Chromium；新 spec 的通过状态由全量门禁验证。

## 后果

- 商户端从最小闭环升级为 18 页完整后台，内容/路由/菜单分组与原型一致；视觉统一在 `web-core` 组件与 token 体系内，后续换肤或组件升级集中在一处。
- 后端新增 3 个服务与 61 个 HTTP 端点（37 + 20 + 4），OpenAPI 与前端类型同步生成；迁移 0004 表数量增长但保持「租户表 + RLS + tenant_id 索引」的统一模式，守卫测试继续约束。
- 消费者商城新增营销展示与算价路径，`promos` 为空时保持旧闭环兼容；营销活动、优惠券、拼团与订单算价共用同一套规则 Schema。
- 演示租户与 `test-merchant` 隔离，既有多轮闭环 e2e/验收不因演示数据变化；seed 幂等支持旧库/旧卷升级。

## 何时重评

- owner 决定补真实满赠/赠品库存、手机端/H5、真实电子签服务商、真实消息推送或短信时，扩展对应域与渠道适配器。
- 演示数据与真实统计口径偏离到影响运营判断时，将 `merchant_kpi_cards`/`merchant_distribution_stats` 等字面值改为实时聚合。
- 商户端页面继续增长或多角色端分域时，重评路由/菜单权限模型（当前权限矩阵写在前端 `merchant-nav.ts` 与后端 `authorize` 两处，需保持一致）。
- CSV 导入/导出扩展列、多 SKU 或大文件时，改为流式/任务化处理并补齐真实列映射。
