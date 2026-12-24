# 同业对比：fox-mall vs Medusa/Mercur、Saleor、Shopware（附 Spryker / Adobe Commerce）

- 调研日期 / 查阅日期：2026-12-24
- 方法：以各平台官方文档、官方 GitHub 仓库 / ADR 的一手公开资料为准（来源 S1–S15，见文末）；凡本次未能从一手来源核实的点，均显式标注「推断」或「未验证」。本仓数字全部来自仓库内 ADR 与验收证据（`docs/adr/evidence/phase1/summary.md`、`docs/adr/evidence/blackbox/` 等），可复现。
- 范围：只比较与当前决策相关的七个维度——多租户隔离、商品与库存并发、支付回调幂等、复式账本/分账、outbox/事件投递、架构与类型系统、可测性与部署；不评估 UI 美学、商务报价与市场份额。

## 一句话结论

本次核实的一手来源里，**没有一家把数据库级 RLS 当作原生多租户机制**：Medusa 明说不原生支持多租户，Saleor Channel 只是软可见性控制，Shopware 每个应用是独立安装、无跨应用租户层，Spryker 的 separated 模式是店铺级独立库，Adobe 是单实例 website/store/view 层级。同时，**Medusa、Saleor、Shopware、Adobe、Spryker 均未被一手来源证实提供原生复式总账**（Mercur Enterprise 仅宣称 settlement ledger，未验证是否复式）；Shopware 的 webhook outbox ADR 最接近事务 outbox，但官方明确它**不是事务性 outbox**、无独立死信队列、replay 仍在规划且默认开关关闭。

fox-mall 的差异化在于：**严格 RLS 多租户 + 复式账本 + 事务 outbox（死信/重放）+ 幂等回调/预留库存，并且都有可复现的实测证据**；差距在于生态、支付渠道/打款产品化、后台与 storefront 完整度、B2B/多仓成熟度、云托管与商业支持。若核心承诺是「平台收款再分账、可审计、可对账」，fox-mall 的设计更贴合；若要快速接入真实 PSP、多 vendor 打款或完整商业后台，Mercur / Saleor / Shopware / Spryker 更省力。

## 对比矩阵

`†` = 公开资料或本次未列入 15 条已抓取来源、或本次未核实；不能视为已核实事实。

| 维度 | fox-mall（本仓实测） | Medusa v2 | Mercur | Saleor | Shopware 6 | Spryker | Adobe Commerce |
|---|---|---|---|---|---|---|---|
| 多租户隔离 | 30 张租户表 + 强制 RLS + `app_user` + 平台审计 [本仓] | 可建多 store/可关联资源，但官方明说非原生多租户 [S1] | 宣称 per-vendor data isolation，非租户 RLS [S4] | Channel 多市场；权限为 soft channel visibility，不提供安全隔离 [S5] | sales channel 多店；PaaS 每应用独立安装、无跨应用租户层 [S12] | shared DB（默认）或 separated DB（每店独立库），非统一 RLS [S13] | 单实例 website/store/view 层级，非多租户† |
| 商品与库存并发 | 预占+确认+释放+回补；100 并发抢最后 1 件：1 成功 / 99 拒绝，无负库存 [本仓] | 预留 + Locking Module（Redis/PostgreSQL provider）串行化库存更新防超卖 [S2] | 继承 Medusa；自身库存策略未验证 | 可选限时预留；无预留时先完成结账者得货，其他 `INSUFFICIENT_STOCK` [S8] | 订单创建即扣减仓库库存；Multi-Inventory 多仓/仓库组；无结账预留保证描述 [S10] | 可用量=库存−预留†；并发机制未验证 | MSI 按 source 汇总可售量、结账预留、可售量扣减防超卖；锁细节未验证 [S15] |
| 支付回调幂等 | 验签先于 DB；100 次并发重复/乱序：applied 3 / duplicate 97，仅 1 次过账、1 张发货单；坏签名 422 [本仓] | 事件延迟+默认重试 3 次；`processPaymentWorkflow` 锁购物车+幂等捕获+只建一次单；验签由 Provider 处理（推断） [S3] | 继承 Medusa 事件/工作流 [S3]；自有 PSP 去重未验证 | 异步事件最多重试 5 次指数退避；顺序不保证；PSP 入站 webhook 幂等由 Payment App 负责（推断） [S6] | 出站 webhook 用 `X-Shopware-Event-Id` 去重 + sequence 重排；入站 PSP 去重未验证 [S9] | Stripe Connect 打款；平台级 webhook 去重未验证 [S14] | 同步 webhook 为主；签名可选/默认关闭†；重试与幂等未验证 |
| 复式账本/分账 | 复式账本（`sum(debit)=sum(credit)`）+ 佣金/应收/退款冲回；12 万随机操作 0 违例；日终对账三账一致 [本仓] | 支付/退款原语；无原生复式总账/分账 [S3] | 核心佣金 + Stripe Connect 打款；Enterprise 宣称 settlement ledger（是否复式未验证） [S4] | Marketplace Recipe：无内置 vendor/佣金/payout，需自建或接 Stripe Connect [S7] | 来源未发现原生多商户分账或总账 [S11][S12] | 佣金引擎 + Stripe for Marketplace 转账（平台先 capture）；无复式总账证据 [S14] | 未发现原生多商户结算/复式总账（未验证） |
| Outbox / 事件投递 | 业务写与 outbox 同事务；SKIP LOCKED 租约认领、退避、5 次进死信、可 redrive；消费者按 event id 幂等 [本仓] | 事件重试机制；未描述事务 outbox/独立 DLQ/redrive [S3] | 继承 Medusa；自身 outbox 未描述 [S3][S4] | 异步事件重试；未描述事务 outbox/DLQ/redrive [S6] | 专用 Messenger transport + 应用级 outbox，但**非事务**：提交后写 outbox 存在丢事件窗口；无独立 DLQ；replay 仅规划；`WEBHOOKS_REWORK` 默认关闭 [S9] | Publish & Synchronize 用发布订阅/RabbitMQ†；事务 outbox 未验证 | 同步 webhook + Adobe I/O Events†；事务 outbox 未验证 |
| 架构/类型系统 | Effect v4.2.2；domain/application/infra/transport 分层由 lint 强制；OpenAPI 54 路径生成前端类型客户端 | Node.js/TypeScript/Express、PostgreSQL†；模块化 commerce modules | TypeScript/Node + Medusa v2 + PostgreSQL/Redis [S4] | Python/Django、GraphQL、PostgreSQL/Redis† | PHP/Symfony、Vue/TS、MySQL/MariaDB† | PHP/Symfony、MariaDB/PG、RabbitMQ/Redis/ES† | PHP、MySQL/MariaDB、RabbitMQ/Redis/ES† |
| 可测性与部署 | PGlite+真 Postgres 测试、6 组验收脚本、Playwright 黑盒；本地 compose 四服务一键起；无 K8s/云 | Jest + Test Utils、Cloud/自托管† | 自托管，可选 Medusa Cloud [S4]；测试未验证 | Cloud/自托管†；测试未验证 | PHPUnit/Jest/Playwright†；SaaS/PaaS/自托管† | shared/separated 多店部署 [S13]；云 PaaS† | Cloud/on-prem†；测试未验证 |

## 1. Medusa v2 与 Mercur

### Medusa v2

- **多租户**：官方 Store Module 文档明确「不原生支持多租户」；可以在一个实例里建多个 store 并自行把商品、客户、订单等资源关联到 store（S1，查阅日期 2026-12-24）。这是多店建模，不是租户安全隔离。
- **库存并发**：Locking Module 提供并发控制，Provider 支持 Redis 与 PostgreSQL，本地默认内存实现只适合单实例开发；官方以「同一时间只允许一个事务更新库存」作为防超卖核心场景（S2，查阅日期 2026-12-24）。
- **支付回调幂等**：统一 `/hooks/payment/[identifier]_[id]` 路由接收 webhook 后发出 `payment.webhook_received`，默认延迟 5s、默认重试 3 次，重试依赖支持重试的 Event Module；`processPaymentWorkflow` 会锁购物车、幂等授权或捕获、只在未建单时完成购物车，因此重复投递不会重复建单（S3，查阅日期 2026-12-24）。验签通常由具体 Payment Provider 处理（推断/未验证）。
- **账本/分账**：核心提供支付、退款、购物车、订单等原语；本次来源未显示原生复式总账或 marketplace 分账（S3）。
- **Outbox**：S3 只描述事件延迟与重试，未描述事务性 outbox、独立 DLQ 或 redrive（未验证/推断不存在，S3）。
- **架构/部署**：Node.js + TypeScript（Express）+ PostgreSQL†；Jest 与 `@medusajs/test-utils`†；Medusa Cloud 或自托管†。

### Mercur（MercurJS，常简称 Mercur）

- **是什么**：构建在 Medusa v2 之上的开源 marketplace 平台/套件（核心 MIT，Enterprise 另售），提供拆车/按 vendor 拆单、规则佣金、Stripe Connect 打款、offer/卖家目录、RMA，并宣称「multi-vendor data isolation」（S4，查阅日期 2026-12-24）。
- **多租户**：官方宣称 per-vendor data isolation / auth，但未说明 RLS、schema 或强制访问控制实现；按 multi-vendor 数据隔离理解，不等同于多租户 SaaS 隔离（S4，部分推断）。
- **账本/分账**：核心是佣金 + Stripe Connect 打款；Enterprise 宣称结算总账、对账单与导出，是否为复式总账未验证（S4）。
- **支付回调 / outbox**：基于 Medusa 继承其支付事件与重试（S3、S4）；是否额外做 PSP 去重缓冲、事务 outbox、DLQ/redrive 均未说明（未验证）。
- **架构/部署**：TypeScript/Node + Medusa v2 + PostgreSQL/Redis；自托管或 Medusa Cloud（S4）。

## 2. Saleor

- **多租户**：Channel 用于在单后端服务多个区域、品牌、B2B/B2C 与外部渠道；官方明确 Channel 权限组只是「soft channel visibility control」，**不提供安全隔离**（S5，查阅日期 2026-12-24）。Channel 不是数据库级租户隔离。
- **库存并发**：库存预留可选、按时长配置；每个结账步骤都检查库存，但不保证结账完成前不售罄。未启用预留时，加入购物车不分配库存，结账完成才分配：多人可同时把最后一件加入购物车，先完成结账者获得库存，其他结账返回 `INSUFFICIENT_STOCK`（S8，查阅日期 2026-12-24）。
- **支付回调幂等**：异步事件失败最多重试 5 次（指数退避 `10 * 2**retries` 秒），HTTP 端点须在 20 秒内响应，3xx 与非瞬态 4xx 不重试，投递顺序不保证（S6，查阅日期 2026-12-24）。S6 未给出平台级幂等键或签名机制；PSP 入站 webhook 由 Payment App 自行处理（推断）。
- **账本/分账**：官方 Marketplace Recipe 明确没有内置 vendor 实体、vendor 权限模型、佣金与 vendor payout；Vendor/Operator Portal 需自建，payout 通常通过 Stripe Connect 等支付服务在付款后异步完成（S7，查阅日期 2026-12-24）。未发现原生复式总账。
- **Outbox**：S6 描述的是异步 webhook/事件重试，未描述事务性 outbox、DLQ 或 redrive（未验证/推断不存在）。
- **架构/部署**：Python/Django、GraphQL、PostgreSQL、Redis + 后台 worker†；Saleor Cloud 托管或自托管†；测试体系未验证。

## 3. Shopware 6（含 Commercial / PaaS）

- **Outbox/事件（最值得对照）**：2026-04-14 的官方 ADR 为 webhook 设计了专用 Messenger transport 与应用级 outbox，但明确**不是事务性 outbox**——outbox 写入发生在业务提交之后，提交与写入之间崩溃仍可能丢事件；语义为 at-least-once、按 app 尽力 FIFO；重试间隔 `5s → 30s → 5min → 30min → 4h`；无独立死信队列；`X-Shopware-Event-Id` 是唯一稳定去重键，`X-Shopware-Sequence` 用于重排；replay API 只在 Phase 3 规划中；`WEBHOOKS_REWORK` 默认关闭（S9，查阅日期 2026-12-24）。
- **库存并发**：Multi-Inventory 支持多仓库、仓库组、按规则计算可用量；订单创建后立即扣减仓库库存，ERP 被定位为单一事实源；需 Beyond 许可（S10，查阅日期 2026-12-24）。S10 未给出结账预留、行锁或防并发超卖的形式化保证。
- **多租户**：PaaS 提供 Shopware 自带 sales channel 多店，但官方明确不提供跨独立应用的「多客户管理层」——每个应用是独立安装，各自数据库与对象存储（S12，查阅日期 2026-12-24）。SaaS 托管不等于应用内多租户隔离 API（推断）。
- **B2B**：B2B Components 提供 quote 管理、订单审批、预算、角色与 Individual Pricing（按客户/组织单元/标签的折扣或量价），需 Evolve 计划及 Commercial 扩展，部分功能有最低版本要求（S11，查阅日期 2026-12-24）。
- **账本/入站 webhook**：本次来源未发现原生多商户分账、佣金结算或复式总账（未验证）；PSP 入站 webhook 的去重与签名不在已核实来源内（S9 的 eventId 去重仅适用于 Shopware 自己发出的 webhook）。
- **架构/部署**：PHP/Symfony、Vue/TS、MySQL/MariaDB†；PHPUnit/Jest/Playwright†；SaaS、PaaS、自托管†。

## 4. Spryker（广度参考）

- **多租户/多店**：官方给出 shared（同区域多店共享一份数据库，默认）与 separated（每店独立数据库，称为标准方案）两种模式；separated 可独立部署/下线/扩缩容，但属于店铺级数据库隔离，不是每租户 RLS 或统一多租户控制面（S13，查阅日期 2026-12-24）。
- **分账**：Stripe for Marketplace 采用 separate charges and transfers：客户每单只付一次、平台收款并承担 Stripe 费用，再按 Spryker 佣金引擎计算并转账给商户；平台须先 capture，退款由平台处理，且平台与商户需在同一 region（S14，查阅日期 2026-12-24）。未提及复式总账（未验证）。
- **库存/Outbox**：Marketplace Inventory PBC 的预留/可用量与 Publish & Synchronize 的发布订阅机制未列入本次已核实来源（未验证）。
- **架构/部署**：PHP/Symfony、MariaDB/MySQL/PostgreSQL、RabbitMQ、Redis、Elasticsearch†；多店部署见 S13。

## 5. Adobe Commerce / Magento（广度参考）

- **库存并发**：MSI 的 Source Selection Algorithm 按 stock/source 汇总虚拟可售量，结账时预留、订单处理/发货时扣减；可售量扣除 Out-of-Stock Threshold 以支持并发结账并防止超卖（S15，查阅日期 2026-12-24）。S15 未给出具体锁、预留超时或并发冲突算法（未验证）。
- **多租户/账本/webhook**：单实例 website → store → store view 层级，不是多租户 RLS（未验证）；同步 webhook 为主、I/O Events 处理异步†；签名校验可选、默认关闭†；未发现原生 marketplace 分账/复式总账（未验证）。

## 6. 本仓 fox-mall 实测基线

以下数字全部来自仓库内验收证据，可本地复现（`bun run acceptance` / `bun run e2e:blackbox`）：

- **多租户隔离**：30 张租户表启用并强制 Postgres RLS，应用连接使用非超级用户 `app_user`，每请求事务 `set_config('app.tenant_id', ..., true)`；平台操作走 owner 连接 + `authorize` + 审计。验收实测 22 个跨租户读/写/列表/聚合/导出/配置/对账/outbox/审计越权用例全部被拒（403/404，0 个 2xx），30 项非泄漏聚合检查 `leaks=[]`（`docs/adr/0003-tenant-isolation.md`、`docs/adr/evidence/phase1/summary.md`）。
- **库存并发**：100 并发抢最后 1 件：HTTP 200×1、422×99；库存 `onHand=1, reserved=1, available=0`，无负库存，订单 1 单，库存流水 2 条（`docs/adr/0004-inventory-concurrency.md`、`inventory-concurrency.ts`）。
- **支付回调幂等**：同一支付 100 次并发重复/乱序签名回调全部 200（`applied=3, duplicate=97`），坏签名/缺签名 422；`payment.captured` 仅 1 次账本过账（10000 = 500 佣金 + 9500 商户应收，借贷平衡）、1 笔渠道流水、1 张发货单，订单 `fulfilling`、支付 `captured`（`docs/adr/0005-payment-callback.md`、`payment-callback.ts`）。
- **复式账本**：120,000 次随机账本操作（17,689 订单、102,311 退款）共 4,972,027 项守恒检查 0 违例；真实链路 3 单（含部分/全额退款）日终对账 `matched`，渠道=账本=订单净额 9000，结算预览商户 8550 / 佣金 450 / 退款 6000（`docs/adr/0006-ledger.md`、`ledger-property.ts`）。
- **退款一致性**：全额/两次部分/全额补退/超时退款（到期前 422、到期后成功）；库存时间线 7→8→8→9→10，退款后渠道净额与账本净额均为 0，借贷平衡，累计退款 15000（`refund-consistency.ts`）。
- **配置化不改代码**：佣金 500→平台改 800→商户覆盖 1200→清除回 800 实际入账一致；结算周期 T+1→T+0→weekly；关闭部分退款后 422 且全额退款不回补库存；自定义券 `SAVE1000` 生效、禁用后下单 400（`config-behavior.ts`）。
- **Outbox/事件投递**：业务写与 `outbox_events` 同事务提交；后台 relay `FOR UPDATE SKIP LOCKED` + 30s 租约认领，退避 `[100,200,400,800,1600]ms`，`maxAttempts=5` 进 `dead_letter`，平台管理员可 `redrive`；消费者 `shipment` 按 `processed_events` 去重，`order.paid` 只建 1 张发货单（`docs/adr/0007-event-delivery.md`、`docs/runbook.md` 第 5 节）。
- **架构/契约**：Effect v4.2.2；`domain / application / infra / transport` 依赖方向由 oxlint `no-restricted-imports` 强制；金额一律整数最小货币单位；OpenAPI 3.1（54 路径）→ `openapi-typescript` 生成前端类型客户端；两个前端（商户端 8012 / 运营端 8011）覆盖登录、入驻申请/审核、商品/SKU/多仓库存、订单发货/退款、商品审核、费率政策配置、对账与数据导出。
- **可测性与部署**：PGlite 进程内单测 + testcontainers 真 Postgres 迁移测试 + 6 个独立 HTTP 验收脚本 + Playwright 黑盒闭环；`compose.yaml` 从空卷一键起 postgres(8000) + api(8010，自动 migrate→seed→启动) + 两前端，证据与截图归档 `docs/adr/evidence/blackbox/`。
- **缺口**：无真实 PSP/打款（仅 mock）、无 storefront/消费者端、无完整后台（批量/通知/权限管理/看板）、无插件市场、无搜索/CMS/税务/物流承运商集成、无 i18n/多币种、无 K8s/云清单、无托管 SLA/监控告警套件。

## 7. 取舍、差距与何时重新选型

### 我们主动做的取舍
- 先做「正确性硬核」：多租户隔离、库存并发、回调幂等、复式账本、outbox、对账与导出，全部有自动化验证；前端只做闭环所需最小页面，不做视觉堆砌，但保留登录封面与统一视觉语言。
- 不替 owner 决定支付渠道、佣金/结算周期/退款/券规则与 MoR 模式：全部配置化占位（`docs/choices-for-owner.md`）；默认平台收钱再分账。
- 不接真实渠道与云部署：先证明本地可重现与可验收，避免在未定商务前提下锁死供应商。

### 相对各家的差距
- **vs Medusa/Mercur**：缺模块/Provider 生态、成熟 Admin/Vendor 面板、Storefront、Stripe Connect 进件与打款、拆单/offer/RMA 等产品化能力；Mercur 的佣金+打款与多 vendor 隔离开箱更近。
- **vs Saleor**：缺 GraphQL API、Payment App 生态、Channel 多市场配置、Cloud 托管与可观测性；多市场/多品牌上线更快。
- **vs Shopware**：缺 B2B 报价/审批/预算/Individual Pricing、Beyond Multi-Inventory 级多仓与 ERP 集成、扩展市场、成熟后台与 SaaS/PaaS 交付；不过 Shopware 的 webhook outbox 是非事务的，若「事件不丢 + 可重放」是硬承诺，我们更完整。
- **vs Spryker**：缺完整 Marketplace PBC（merchant/offer/portal）、佣金引擎 + Stripe 转账、separated DB 多店与企业交付体系；其平台收款再分账路径（Stripe separate charges and transfers）更产品化，但同样未见复式总账。
- **vs Adobe Commerce**：缺 MSI 级多源库存成熟度、B2B/企业功能、云栈与全球支持。
- **通用**：无支付渠道覆盖、无税务/物流/搜索/CMS、无云托管/SLA、无插件生态与社区；RLS 单库在超多租户/大客户独立库/数据驻留场景需要额外压测与拆分方案。

### 何时应重新选型（触发条件）
1. **1–2 个季度内要接多个真实 PSP / 本地支付方式 / Stripe Connect 分账**：优先考虑 Mercur（Medusa + Stripe Connect）或 Saleor Payment App；不要自建支付公司。
2. **需要 B2B 合同价、报价、审批、预算**：Shopware（Evolve + B2B Components）或 Spryker 更成熟；B2B 不是核心差异化时不要自建全套。
3. **需要多仓/ERP 为库存事实源/复杂履约**：Shopware Beyond Multi-Inventory 或 Adobe MSI 更成熟。
4. **需要插件市场、搜索/CMS/税务/物流生态或成熟后台 UX**：Medusa/Shopware/Saleor 生态更难自建；fox-mall 前端只到最小业务页。
5. **租户规模跃升（数百至数千）或大客户要求独立库/数据驻留/SLA**：评估 DB-per-tenant 或大客户独立部署（Spryker separated 可作参照）；RLS 单库先做 noisy-neighbor、连接池与恢复演练。
6. **需要企业采购、SLA、indemnity、区域支持**：Shopware/Adobe/Spryker 商业版或 Saleor Cloud/Medusa Cloud。
7. **只有少量商户且只需 Stripe Connect 基础分账**：fox-mall 的复式账本 + 对账 + outbox 可能过重，Mercur/Spryker 更快上线。
8. **若「平台收款后分账 + 审计追踪 + 可对账可重放」是核心产品承诺**：保留 fox-mall 的账本/outbox/幂等设计，不要把非事务 outbox 或仅重试机制当作等价替代。

## 8. 公开来源（均于 2026-12-24 查阅）

- [S1] Medusa Store Module：<https://docs.medusajs.com/resources/commerce-modules/store>
- [S2] Medusa Locking Module：<https://docs.medusajs.com/resources/infrastructure-modules/locking>
- [S3] Medusa Payment Webhook Events：<https://docs.medusajs.com/resources/commerce-modules/payment/webhook-events>
- [S4] Mercur Core：<https://www.mercurjs.com/core>
- [S5] Saleor Channels：<https://docs.saleor.io/developer/channels/overview>
- [S6] Saleor Asynchronous Events：<https://docs.saleor.io/developer/extending/webhooks/asynchronous-events>
- [S7] Saleor Marketplace Recipe：<https://docs.saleor.io/recipes/marketplace>
- [S8] Saleor Stock Reservation：<https://docs.saleor.io/developer/stock/stock-reservation>
- [S9] Shopware Webhook Outbox Transport ADR（2026-04-14）：<https://developer.shopware.com/docs/resources/references/adr/2026-04-14-webhook-outbox-transport.html>
- [S10] Shopware Multi-Inventory：<https://developer.shopware.com/docs/guides/plugins/plugins/integrations/commercial/multi-inventory.html>
- [S11] Shopware B2B Components：<https://docs.shopware.com/en/shopware-6/commercial/b2b-components/>
- [S12] Shopware PaaS FAQ：<https://developer.shopware.com/docs/products/paas/shopware/faq.html>
- [S13] Spryker 多店设置（官方文档仓库）：<https://raw.githubusercontent.com/spryker/spryker-docs/master/docs/ca/dev/multi-store-setups/multi-store-setups.md>
- [S14] Spryker Stripe for Marketplace（官方文档仓库）：<https://raw.githubusercontent.com/spryker/spryker-docs/master/docs/pbc/all/payment-service-provider/latest/marketplace/stripe-third-party-integration/stripe-for-marketplace-overview.md>
- [S15] Adobe Commerce MSI Source Selection：<https://developer.adobe.com/commerce/webapi/rest/inventory/manage-source-selection>

**本次抓取失败/未采用**：`medusajs.com/marketplace`、`saleor.io/open-source`、`developer.shopware.com/what-is-shopware.html` 连接被拒；Shopware Community Edition 页面 404；`github.com/spryker/spryker` 404。这些页面未用于任何结论。Spryker 官网文档页重定向到 `llms.txt`，因此 S13/S14 采用其官方文档 GitHub 仓库原始 Markdown。

## 9. 不确定性声明

- 上表 `†` 项与正文中标注「推断」「未验证」的内容，均不是已核实的一手事实；尤其各平台 PSP 入站 webhook 的签名/幂等细节、Mercur Enterprise 的 settlement ledger 是否复式、Shopware/Adobe/Spryker 是否存在原生复式总账，均需在真正选型时向厂商或源码二次确认。
- 竞品功能随版本演进；本对比仅代表 2026-12-24 查阅到的公开资料。本仓数字为本地环境实测（Windows + Docker + Postgres 16.13 + Bun 1.4.5），非生产容量规划数据。

## 10. W6 验收补注（2026-12-24）

- 本仓当前规模已随 W4/W5/W6 演进：租户表 37 张（W4 新增 7 张）、全局表 10 张、OpenAPI 103 路径、三端前端（运营端 8011 / 商户端 8012 / 消费者商城 8013）；上文矩阵中「30 张租户表」「54 路径」「无 storefront」为本文件初稿时的旧快照，以 `docs/adr/0009-closed-loop.md` 与 `docs/adr/evidence/closed-loop/summary.md` 为准。
- W6 新增：`bun run dev` 本地 PGlite（单连接、无 RLS 强制）单命令栈与 `bun run e2e:blackbox` 三端真实浏览器闭环黑盒（7 阶段 60 步、`retries: 0`，连续两次从空数据全绿，证据 `docs/adr/evidence/closed-loop/`）。RLS 双角色与并发证据仍来自真 Postgres 测试/验收（`bun run acceptance`），PGlite 仅用于本地开发/演示，不改变上文「RLS + 复式账本 + 事务 outbox」的差异化结论。
