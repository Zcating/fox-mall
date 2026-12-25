import {
  SEED_ADMIN,
  SEED_CUSTOMER,
  SEED_MERCHANT_ADMIN,
  api,
  archiveResult,
  assertCondition,
  expectOk,
  expectStatus,
  login,
  startStack,
  uniqueSuffix,
  type HttpResult,
  type Stack
} from "./support/harness.ts"

interface ActorShape {
  readonly userId: string
  readonly tenantId: string
  readonly email: string
  readonly name: string
  readonly roles: ReadonlyArray<string>
}

interface TenantShape {
  readonly id: string
  readonly slug: string
  readonly name: string
  readonly kind: string
  readonly status: string
}

interface LoginShape {
  readonly token: string
  readonly expiresAtMs: number
  readonly actor: ActorShape
  readonly tenant: TenantShape
}

interface MetricShape {
  readonly label: string
  readonly value: string
  readonly desc: string
}

interface TodoShape {
  readonly id: string
  readonly icon: string
  readonly title: string
  readonly detail: string
  readonly timeLabel: string
  readonly done: boolean
}

interface HotProductShape {
  readonly id: string
  readonly name: string
  readonly skuLabel: string
  readonly category: string
  readonly todaySales: string
  readonly stockLabel: string
  readonly status: string
}

interface DashboardShape {
  readonly dateLabel: string
  readonly storeStatus: string
  readonly metrics: ReadonlyArray<MetricShape>
  readonly trend: ReadonlyArray<{ readonly dateLabel: string; readonly amountCents: number }>
  readonly todos: ReadonlyArray<TodoShape>
  readonly hotProducts: ReadonlyArray<HotProductShape>
}

interface MyCenterShape {
  readonly profile: {
    readonly name: string
    readonly employeeNo: string
    readonly dept: string
    readonly position: string
    readonly joinedAt: string
    readonly employmentType: string
    readonly completenessPct: number
    readonly phone: string
    readonly emergencyContact: string
    readonly bankCard: string
    readonly idDocs: string
  }
  readonly summary: {
    readonly todoCount: number
    readonly attendanceDays: number
    readonly overtimeHours: number
    readonly grossCents: number
    readonly netCents: number
    readonly pendingCount: number
  }
  readonly requests: ReadonlyArray<{
    readonly id: string
    readonly type: string
    readonly period: string
    readonly duration: string
    readonly status: string
    readonly createdAtMs: number
  }>
  readonly expenses: ReadonlyArray<{
    readonly id: string
    readonly docNo: string
    readonly reason: string
    readonly amountCents: number
    readonly status: string
    readonly createdAtMs: number
  }>
  readonly payslips: ReadonlyArray<unknown>
  readonly contract: Record<string, unknown>
}

interface CompletenessShape {
  readonly kpis: ReadonlyArray<MetricShape>
  readonly depts: ReadonlyArray<unknown>
  readonly items: ReadonlyArray<{
    readonly id: string
    readonly dept: string
    readonly item: string
    readonly owner: string
    readonly status: string
    readonly lastRemindedAtMs: number | null
  }>
  readonly note: string
}

interface CrmShape {
  readonly kpis: ReadonlyArray<MetricShape>
  readonly members: ReadonlyArray<{
    readonly customerId: string
    readonly name: string
    readonly phoneMasked: string
    readonly level: string
    readonly points: number
    readonly totalSpendCents: number
    readonly lastOrderLabel: string
    readonly tag: string
    readonly orderCount: number
  }>
  readonly levels: ReadonlyArray<unknown>
  readonly followups: ReadonlyArray<{
    readonly id: string
    readonly customerId: string
    readonly kind: string
    readonly content: string
    readonly createdBy: string
    readonly createdAtMs: number
  }>
}

interface ReviewItemShape {
  readonly id: string
  readonly customerName: string
  readonly rating: number
  readonly content: string
  readonly productName: string
  readonly timeLabel: string
  readonly createdAtMs: number
  readonly status: string
  readonly reply: string | null
  readonly repliedAtMs: number | null
}

interface ReviewsShape {
  readonly kpis: ReadonlyArray<MetricShape>
  readonly reviews: ReadonlyArray<ReviewItemShape>
  readonly ratingDistribution: ReadonlyArray<unknown>
  readonly negativeReasons: ReadonlyArray<unknown>
  readonly settings: {
    readonly autoReply: boolean
    readonly autoReplyTemplate: string
    readonly updatedAtMs: number
  }
}

interface CampaignShape {
  readonly id: string
  readonly name: string
  readonly type: string
  readonly typeLabel: string
  readonly status: string
  readonly statusLabel: string
  readonly description: string
  readonly startAtMs: number
  readonly endAtMs: number
  readonly timeLabel: string
  readonly rule: Record<string, unknown>
  readonly participants: number
  readonly gmvCents: number
}

interface CampaignsShape {
  readonly summaryGmvCents: number
  readonly summarySharePct: number
  readonly activeCounts: {
    readonly coupon: number
    readonly seckill: number
    readonly groupbuy: number
    readonly fullreduce: number
  }
  readonly campaigns: ReadonlyArray<CampaignShape>
  readonly templates: ReadonlyArray<unknown>
}

interface SupplierShape {
  readonly id: string
  readonly name: string
  readonly category: string
  readonly terms: string
  readonly rating: string
  readonly status: string
  readonly contractSigned: boolean
}

interface PurchaseShape {
  readonly id: string
  readonly purchaseNo: string
  readonly material: string
  readonly quantityLabel: string
  readonly supplierId: string
  readonly supplierName: string
  readonly status: string
  readonly tracking: string
  readonly inboundNote: string
  readonly amountCents: number
  readonly contractNo: string | null
  readonly createdAtMs: number
}

interface PurchasesShape {
  readonly kpis: ReadonlyArray<MetricShape>
  readonly purchases: ReadonlyArray<PurchaseShape>
  readonly suppliers: ReadonlyArray<SupplierShape>
}

interface ContractShape {
  readonly id: string
  readonly contractNo: string
  readonly counterparty: string
  readonly contractType: string
  readonly amountCents: number
  readonly signMethod: string
  readonly status: string
  readonly statusLabel: string
  readonly quotaReserved: boolean
  readonly effectiveAtMs: number | null
  readonly expiresAtMs: number | null
  readonly signedAtMs: number | null
  readonly updatedAtMs: number
  readonly events: ReadonlyArray<{
    readonly id: string
    readonly action: string
    readonly detail: string
    readonly actorName: string
    readonly createdAtMs: number
  }>
}

interface ContractsShape {
  readonly quota: {
    readonly total: number
    readonly used: number
    readonly remaining: number
  }
  readonly stats: Record<string, unknown>
  readonly contracts: ReadonlyArray<ContractShape>
  readonly templates: ReadonlyArray<unknown>
}

interface LedgerDocShape {
  readonly id: string
  readonly docNo: string
  readonly accountType: string
  readonly bookName: string
  readonly bookKey: string
  readonly dept: string
  readonly summary: string
  readonly status: string
  readonly period: string
  readonly amountCents: number
  readonly rowData: ReadonlyArray<string>
  readonly createdAtMs: number
  readonly updatedAtMs: number
}

interface LedgerPeriodShape {
  readonly id: string
  readonly period: string
  readonly status: string
  readonly note: string
}

interface LedgerShape {
  readonly kpis: ReadonlyArray<MetricShape>
  readonly books: ReadonlyArray<{
    readonly id: string
    readonly bookKey: string
    readonly bookName: string
    readonly note: string
    readonly accounts: ReadonlyArray<{
      readonly id: string
      readonly name: string
      readonly recordCount: number
      readonly columns: ReadonlyArray<string>
    }>
  }>
  readonly docs: ReadonlyArray<LedgerDocShape>
  readonly periods: ReadonlyArray<LedgerPeriodShape>
  readonly rules: ReadonlyArray<unknown>
}

interface DocTemplateShape {
  readonly id: string
  readonly name: string
  readonly category: string
  readonly appliesTo: string
  readonly fields: ReadonlyArray<{ readonly label: string; readonly type: string }>
  readonly enabled: boolean
  readonly editLock: boolean
  readonly versionLog: boolean
  readonly autoArchive: boolean
  readonly allowExport: boolean
  readonly version: number
  readonly updatedAtMs: number
}

interface TemplatesShape {
  readonly templates: ReadonlyArray<DocTemplateShape>
}

interface TemplateVersionsShape {
  readonly versions: ReadonlyArray<{
    readonly id: string
    readonly templateId: string
    readonly version: number
    readonly note: string
    readonly changedBy: string
    readonly createdAtMs: number
  }>
}

interface CollabItemShape {
  readonly id: string
  readonly docNo: string
  readonly type: string
  readonly chain: string
  readonly currentNode: string
  readonly nextNode: string
  readonly owner: string
  readonly stayLabel: string
  readonly status: string
  readonly overdue: boolean
}

interface CollabShape {
  readonly kpis: ReadonlyArray<MetricShape>
  readonly items: ReadonlyArray<CollabItemShape>
}

interface ChatConversationShape {
  readonly id: string
  readonly kind: string
  readonly title: string
  readonly preview: string
  readonly timeLabel: string
  readonly unread: number
  readonly memberCount: number
  readonly meta: string
}

interface ChatMessageShape {
  readonly id: string
  readonly conversationId: string
  readonly senderName: string
  readonly senderRole: string
  readonly content: string
  readonly timeLabel: string
  readonly mine: boolean
}

interface ChatConversationsShape {
  readonly conversations: ReadonlyArray<ChatConversationShape>
}

interface ChatMessagesShape {
  readonly conversation: ChatConversationShape
  readonly messages: ReadonlyArray<ChatMessageShape>
}

interface OfflineRecordShape {
  readonly id: string
  readonly docNo: string
  readonly dept: string
  readonly subject: string
  readonly occurredLabel: string
  readonly reason: string
  readonly proof: string
  readonly owner: string
  readonly status: string
  readonly createdAtMs: number
}

interface OfflineShape {
  readonly kpis: ReadonlyArray<MetricShape>
  readonly devices: ReadonlyArray<unknown>
  readonly rules: ReadonlyArray<unknown>
  readonly records: ReadonlyArray<OfflineRecordShape>
}

interface SubaccountShape {
  readonly id: string
  readonly userId: string
  readonly name: string
  readonly username: string
  readonly role: string
  readonly roleLabel: string
  readonly status: string
  readonly createdAtMs: number
}

interface SubaccountsShape {
  readonly subaccounts: ReadonlyArray<SubaccountShape>
  readonly roleOptions: ReadonlyArray<{ readonly role: string; readonly label: string }>
}

interface ExportCsvShape {
  readonly kind: string
  readonly filename: string
  readonly content: string
}

interface ImportProductsShape {
  readonly createdCount: number
  readonly errors: ReadonlyArray<{ readonly row: number; readonly message: string }>
}

interface ProductShape {
  readonly id: string
  readonly title: string
  readonly description: string
  readonly status: string
  readonly skus: ReadonlyArray<{
    readonly id: string
    readonly name: string
    readonly priceCents: number
    readonly status: string
  }>
}

interface ProductsShape {
  readonly products: ReadonlyArray<ProductShape>
}

interface PromoBadgeShape {
  readonly campaignId: string
  readonly campaignType: string
  readonly label: string
  readonly priceCents: number | null
}

interface PromoCouponShape {
  readonly campaignId: string
  readonly name: string
  readonly description: string
  readonly type: string
  readonly rule: Record<string, unknown>
  readonly endAtMs: number
  readonly claimed: boolean
}

interface PromoGroupBuyShape {
  readonly campaignId: string
  readonly groupBuyId: string
  readonly name: string
  readonly productId: string
  readonly priceCents: number
  readonly groupSize: number
  readonly memberCount: number
  readonly status: string
}

interface StorefrontPromosShape {
  readonly badges: ReadonlyArray<PromoBadgeShape>
  readonly coupons: ReadonlyArray<PromoCouponShape>
  readonly groupBuys: ReadonlyArray<PromoGroupBuyShape>
}

interface CouponGrantShape {
  readonly id: string
  readonly campaignId: string
  readonly campaignName: string
  readonly code: string
  readonly status: string
}

interface GroupBuyJoinShape {
  readonly groupBuyId: string
  readonly campaignId: string
  readonly memberCount: number
  readonly requiredCount: number
  readonly status: string
}

interface AddressShape {
  readonly id: string
  readonly recipientName: string
  readonly phone: string
  readonly province: string
  readonly city: string
  readonly district: string
  readonly detail: string
  readonly isDefault: boolean
}

interface StorefrontCartShape {
  readonly cartId: string
  readonly groups: ReadonlyArray<{
    readonly tenantId: string
    readonly items: ReadonlyArray<{
      readonly skuId: string
      readonly unitPriceCents: number
      readonly qty: number
      readonly lineTotalCents: number
    }>
    readonly subtotalCents: number
  }>
  readonly totalSubtotalCents: number
  readonly totalItems: number
}

interface OrderShape {
  readonly id: string
  readonly tenantId: string
  readonly orderNo: string
  readonly customerId: string
  readonly status: string
  readonly subtotalCents: number
  readonly discountCents: number
  readonly payableCents: number
  readonly couponCode: string | null
}

interface OrderItemShape {
  readonly id: string
  readonly skuId: string
  readonly qty: number
  readonly unitPriceCents: number
  readonly productTitle: string
}

interface OrderViewShape {
  readonly order: OrderShape
  readonly items: ReadonlyArray<OrderItemShape>
}

interface CheckoutResultShape {
  readonly orders: ReadonlyArray<OrderViewShape>
}

const main = async (): Promise<void> => {
  const stack: Stack = await startStack()
  let checks = 0

  const check = (condition: unknown, message: string): void => {
    checks += 1
    assertCondition(condition, message)
  }

  const expect = (result: HttpResult, status: number, label: string): void => {
    checks += 1
    expectStatus(result, status, label)
  }

  const expectOkCounted = (result: HttpResult, label: string): void => {
    checks += 1
    expectOk(result, label)
  }

  const expectErrorCode = (
    result: HttpResult,
    status: number,
    code: string,
    label: string
  ): void => {
    checks += 1
    if (result.status !== status) {
      throw new Error(`${label}: expected HTTP ${status} got ${result.status}: ${result.text}`)
    }
    if (!result.text.includes(code)) {
      throw new Error(`${label}: expected body to include "${code}" got ${result.status}: ${result.text}`)
    }
  }

  const expectRejectedStatus = (result: HttpResult, status: number, label: string): void => {
    checks += 1
    if (result.status !== status) {
      throw new Error(`${label}: expected HTTP ${status} got ${result.status}: ${result.text}`)
    }
  }

  try {
    const suffix = uniqueSuffix()
    const tenantId = "tenant-demo-zhongshan"
    const tenantSlug = "zhongshan-muying"
    const demoAccounts = [
      { username: "13900000001", role: "merchant_admin", name: "张经理", userId: "demo-zhongshan-admin" },
      { username: "13900000002", role: "merchant_order", name: "林晓", userId: "demo-zhongshan-order" },
      { username: "13900000003", role: "merchant_goods", name: "陈果", userId: "demo-zhongshan-goods" },
      { username: "13900000004", role: "merchant_support", name: "周敏", userId: "demo-zhongshan-support" },
      { username: "13900000005", role: "merchant_finance", name: "赵会计", userId: "demo-zhongshan-finance" }
    ] as const

    console.log("=== merchant-ui: step 1 demo accounts, login, legacy accounts ===")

    const tokens: Record<string, string> = {}
    for (const account of demoAccounts) {
      const result = await login(stack, account.username, "Abcd1234")
      check(result.actor.userId === account.userId, `${account.username} userId ${account.userId}`)
      check(result.actor.name === account.name, `${account.username} name ${account.name}`)
      check(
        result.actor.roles.length === 1 && result.actor.roles[0] === account.role,
        `${account.username} role ${account.role}`
      )
      check(result.tenant.id === tenantId, `${account.username} tenant id`)
      check(result.tenant.slug === tenantSlug, `${account.username} tenant slug`)
      tokens[account.role] = result.token
    }
    const adminToken = tokens["merchant_admin"] ?? ""
    check(adminToken.length > 0, "demo admin token present")

    const disabledLogin = await api(stack, "POST", "/auth/login", {
      body: { username: "13900000009", password: "Abcd1234" }
    })
    expectRejectedStatus(disabledLogin, 401, "disabled account login rejected")

    const legacyMerchant = await login(stack, SEED_MERCHANT_ADMIN.username, SEED_MERCHANT_ADMIN.password)
    check(legacyMerchant.actor.roles.includes("merchant_admin"), "legacy merchant admin role")
    check(legacyMerchant.tenant.id === "tenant-test-merchant", "legacy merchant tenant")
    const legacyCustomer = await login(stack, SEED_CUSTOMER.username, SEED_CUSTOMER.password)
    check(legacyCustomer.actor.roles.includes("customer"), "legacy customer role")
    const legacyAdmin = await login(stack, SEED_ADMIN.username, SEED_ADMIN.password)
    check(legacyAdmin.actor.roles.includes("platform_admin"), "legacy platform admin role")

    console.log("=== merchant-ui: step 2 subaccount RBAC ===")

    const orderDenied = await api(stack, "POST", "/merchant/ops/subaccounts", {
      token: tokens["merchant_order"],
      body: { name: "越权", username: `deny-${suffix}`, role: "merchant_order" }
    })
    expectErrorCode(orderDenied, 403, "missing_permission", "order cannot create subaccount")

    const goodsDenied = await api(stack, "POST", "/merchant/ops/contracts", {
      token: tokens["merchant_goods"],
      body: { counterparty: "越权", contractType: "采购合同", amountCents: 100, signMethod: "电子签" }
    })
    expectErrorCode(goodsDenied, 403, "missing_permission", "goods cannot create contract")

    const supportDenied = await api(stack, "POST", "/merchant/refund-requests/SH1208003/approve", {
      token: tokens["merchant_support"],
      body: { note: "越权审批" }
    })
    expectErrorCode(supportDenied, 403, "missing_permission", "support cannot approve refund")

    const financeDenied = await api(stack, "POST", "/merchant/ops/campaigns", {
      token: tokens["merchant_finance"],
      body: {
        name: "越权活动",
        type: "coupon",
        startAtMs: Date.now() - 1000,
        endAtMs: Date.now() + 86400000,
        rule: { thresholdCents: 100, discountCents: 10 }
      }
    })
    expectErrorCode(financeDenied, 403, "missing_permission", "finance cannot create campaign")

    const goodsCrmDenied = await api(stack, "GET", "/merchant/ops/crm", { token: tokens["merchant_goods"] })
    expectErrorCode(goodsCrmDenied, 403, "missing_permission", "goods cannot read crm")
    const supportContractDenied = await api(stack, "POST", "/merchant/ops/contracts", {
      token: tokens["merchant_support"],
      body: { counterparty: "越权", contractType: "采购合同", amountCents: 100, signMethod: "电子签" }
    })
    expectErrorCode(supportContractDenied, 403, "missing_permission", "support cannot create contract")
    const orderSubaccountRead = await api(stack, "GET", "/merchant/ops/subaccounts", {
      token: tokens["merchant_order"]
    })
    expectErrorCode(orderSubaccountRead, 403, "missing_permission", "order cannot read subaccounts")

    const adminDomainPaths = [
      "/merchant/ops/dashboard",
      "/merchant/ops/my",
      "/merchant/ops/completeness",
      "/merchant/ops/crm",
      "/merchant/ops/reviews",
      "/merchant/ops/campaigns",
      "/merchant/ops/purchases",
      "/merchant/ops/contracts",
      "/merchant/ops/ledger",
      "/merchant/ops/templates",
      "/merchant/ops/collab",
      "/merchant/ops/chat/conversations",
      "/merchant/ops/offline",
      "/merchant/ops/subaccounts"
    ] as const
    for (const path of adminDomainPaths) {
      const result = await api(stack, "GET", path, { token: adminToken })
      expect(result, 200, `admin GET ${path}`)
    }

    const orderDashboard = await api(stack, "GET", "/merchant/ops/dashboard", {
      token: tokens["merchant_order"]
    })
    expect(orderDashboard, 200, "order role can read dashboard")
    const goodsReviews = await api(stack, "GET", "/merchant/ops/reviews", {
      token: tokens["merchant_goods"]
    })
    expect(goodsReviews, 200, "goods role can read reviews")
    const supportCrm = await api(stack, "GET", "/merchant/ops/crm", {
      token: tokens["merchant_support"]
    })
    expect(supportCrm, 200, "support role can read crm")
    const financeLedger = await api(stack, "GET", "/merchant/ops/ledger", {
      token: tokens["merchant_finance"]
    })
    expect(financeLedger, 200, "finance role can read ledger")

    console.log("=== merchant-ui: step 3 dashboard ===")

    const dashboardResult = await api<DashboardShape>(stack, "GET", "/merchant/ops/dashboard", {
      token: adminToken
    })
    expect(dashboardResult, 200, "get dashboard")
    const dashboard = dashboardResult.body
    const metricMap = new Map(dashboard.metrics.map((metric) => [metric.label, metric] as const))
    const gmvMetric = metricMap.get("今日成交额")
    check(gmvMetric !== undefined, "dashboard metric 今日成交额 present")
    check(gmvMetric?.value === "¥12,860", `dashboard 今日成交额 value ${gmvMetric?.value}`)
    check(gmvMetric?.desc.startsWith("较昨日") === true, "dashboard 今日成交额 desc prefix")
    check(gmvMetric?.desc.includes("单") === true, "dashboard 今日成交额 desc order count")
    const shipMetric = metricMap.get("待发货订单")
    check(shipMetric !== undefined, "dashboard metric 待发货订单 present")
    check(shipMetric?.value === "23", `dashboard 待发货订单 value ${shipMetric?.value}`)
    check(shipMetric?.desc.includes("已超 24 小时") === true, "dashboard 待发货订单 desc overdue")
    const refundMetric = metricMap.get("待处理售后")
    check(refundMetric !== undefined, "dashboard metric 待处理售后 present")
    check(refundMetric?.value === "5", `dashboard 待处理售后 value ${refundMetric?.value}`)
    check(
      refundMetric?.desc === "退款 2 · 退货 2 · 换货 1",
      `dashboard 待处理售后 desc ${refundMetric?.desc}`
    )
    const productMetric = metricMap.get("在售商品")
    check(productMetric !== undefined, "dashboard metric 在售商品 present")
    check(productMetric?.value === "68", `dashboard 在售商品 value ${productMetric?.value}`)
    check(
      productMetric?.desc === "缺货 2 · 已下架 6",
      `dashboard 在售商品 desc ${productMetric?.desc}`
    )
    check(dashboard.metrics.length === 4, `dashboard metrics count ${dashboard.metrics.length}`)
    check(dashboard.trend.length === 7, `dashboard trend points ${dashboard.trend.length}`)
    check(dashboard.todos.length >= 4, `dashboard todos ${dashboard.todos.length}`)
    check(dashboard.hotProducts.length === 3, `dashboard hotProducts ${dashboard.hotProducts.length}`)

    const todoTarget = dashboard.todos[0]
    check(todoTarget !== undefined, "dashboard first todo present")
    const toggleResult = await api<TodoShape>(
      stack,
      "POST",
      `/merchant/ops/todos/${todoTarget?.id ?? ""}`,
      { token: adminToken, body: { done: true } }
    )
    expect(toggleResult, 200, "toggle todo done true")
    check(toggleResult.body.done === true, "toggle todo response done true")
    const dashboardAfterTodo = await api<DashboardShape>(stack, "GET", "/merchant/ops/dashboard", {
      token: adminToken
    })
    expect(dashboardAfterTodo, 200, "get dashboard after todo toggle")
    const persistedTodo = dashboardAfterTodo.body.todos.find((todo) => todo.id === todoTarget?.id)
    check(persistedTodo?.done === true, "dashboard todo done persisted")

    console.log("=== merchant-ui: step 4 my center ===")

    const myResult = await api<MyCenterShape>(stack, "GET", "/merchant/ops/my", { token: adminToken })
    expect(myResult, 200, "get my center")
    const my = myResult.body
    check(my.profile.name === "李建国", `my profile name ${my.profile.name}`)
    check(my.profile.employeeNo === "FG1105", `my profile employeeNo ${my.profile.employeeNo}`)
    check(my.requests.length >= 3, `my seeded requests ${my.requests.length}`)
    check(my.expenses.length >= 2, `my seeded expenses ${my.expenses.length}`)
    check(my.payslips.length >= 3, `my payslips ${my.payslips.length}`)

    const updatedPhone = "139****8888"
    const updatedEmergency = "李母 · 137****7777"
    const updateProfile = await api<MyCenterShape>(stack, "PUT", "/merchant/ops/my/profile", {
      token: adminToken,
      body: {
        name: my.profile.name,
        phone: updatedPhone,
        emergencyContact: updatedEmergency,
        bankCard: my.profile.bankCard,
        idDocs: my.profile.idDocs
      }
    })
    expect(updateProfile, 200, "update my profile")
    check(updateProfile.body.profile.phone === updatedPhone, "updated profile phone response")
    check(updateProfile.body.profile.emergencyContact === updatedEmergency, "updated profile emergency response")
    const myAfterProfile = await api<MyCenterShape>(stack, "GET", "/merchant/ops/my", {
      token: adminToken
    })
    expect(myAfterProfile, 200, "get my center after profile update")
    check(myAfterProfile.body.profile.phone === updatedPhone, "profile phone persisted")
    check(myAfterProfile.body.profile.emergencyContact === updatedEmergency, "profile emergency persisted")

    const requestPeriod = `12-25 全天-${suffix}`
    const createRequest = await api<MyCenterShape>(stack, "POST", "/merchant/ops/my/requests", {
      token: adminToken,
      body: { type: "事假", period: requestPeriod, duration: "1 天" }
    })
    expect(createRequest, 200, "create my request")
    const createdRequest = createRequest.body.requests.find((request) => request.period === requestPeriod)
    check(createdRequest !== undefined, "created request present")
    check(createdRequest?.status === "待审核", `created request status ${createdRequest?.status}`)
    const withdrawRequest = await api<MyCenterShape>(
      stack,
      "POST",
      `/merchant/ops/my/requests/${createdRequest?.id ?? ""}/withdraw`,
      { token: adminToken }
    )
    expect(withdrawRequest, 200, "withdraw my request")
    const withdrawn = withdrawRequest.body.requests.find((request) => request.id === createdRequest?.id)
    check(withdrawn?.status === "已撤回", `withdrawn request status ${withdrawn?.status}`)

    const expenseReason = `验收报销-${suffix}`
    const createExpense = await api<MyCenterShape>(stack, "POST", "/merchant/ops/my/expenses", {
      token: adminToken,
      body: { reason: expenseReason, amountCents: 12345 }
    })
    expect(createExpense, 200, "create my expense")
    const createdExpense = createExpense.body.expenses.find((expense) => expense.reason === expenseReason)
    check(createdExpense !== undefined, "created expense present")
    check(createdExpense?.amountCents === 12345, `created expense amount ${createdExpense?.amountCents}`)
    check(createdExpense?.status === "待审核", `created expense status ${createdExpense?.status}`)

    console.log("=== merchant-ui: step 5 completeness ===")

    const completenessResult = await api<CompletenessShape>(stack, "GET", "/merchant/ops/completeness", {
      token: adminToken
    })
    expect(completenessResult, 200, "get completeness")
    check(completenessResult.body.kpis.length === 4, `completeness kpis ${completenessResult.body.kpis.length}`)
    check(completenessResult.body.depts.length === 6, `completeness depts ${completenessResult.body.depts.length}`)
    const remindTarget = completenessResult.body.items.find((item) => item.lastRemindedAtMs === null)
    check(remindTarget !== undefined, "completeness item with null lastRemindedAtMs")
    const remindResult = await api<CompletenessShape>(
      stack,
      "POST",
      `/merchant/ops/completeness/${remindTarget?.id ?? ""}/remind`,
      { token: adminToken }
    )
    expect(remindResult, 200, "remind completeness item")
    const reminded = remindResult.body.items.find((item) => item.id === remindTarget?.id)
    check(reminded?.lastRemindedAtMs !== null && reminded?.lastRemindedAtMs !== undefined, "reminded item timestamp non-null")
    check((reminded?.lastRemindedAtMs ?? 0) > 0, "reminded item timestamp positive")
    const completenessAfter = await api<CompletenessShape>(stack, "GET", "/merchant/ops/completeness", {
      token: adminToken
    })
    expect(completenessAfter, 200, "get completeness after remind")
    const remindedPersisted = completenessAfter.body.items.find((item) => item.id === remindTarget?.id)
    check(
      remindedPersisted?.lastRemindedAtMs !== null && remindedPersisted?.lastRemindedAtMs !== undefined,
      "reminded timestamp persisted"
    )

    console.log("=== merchant-ui: step 6 crm ===")

    const crmResult = await api<CrmShape>(stack, "GET", "/merchant/ops/crm", { token: adminToken })
    expect(crmResult, 200, "get crm")
    check(crmResult.body.members.length === 4, `crm members ${crmResult.body.members.length}`)
    const crmMember = crmResult.body.members.find((member) => member.customerId === "demo-customer-wang")
    check(crmMember !== undefined, "crm member demo-customer-wang present")
    const followupContent = `验收跟进-${suffix}`
    const followupResult = await api<CrmShape>(
      stack,
      "POST",
      "/merchant/ops/crm/demo-customer-wang/followups",
      { token: adminToken, body: { content: followupContent } }
    )
    expect(followupResult, 200, "create crm followup")
    check(
      followupResult.body.followups.some(
        (followup) => followup.customerId === "demo-customer-wang" && followup.content === followupContent
      ),
      "crm followup present"
    )
    const couponSendResult = await api<CrmShape>(
      stack,
      "POST",
      "/merchant/ops/crm/demo-customer-wang/coupon",
      { token: adminToken, body: { campaignId: "demo-campaign-1" } }
    )
    expect(couponSendResult, 200, "send crm member coupon")
    check(
      couponSendResult.body.followups.some(
        (followup) => followup.kind === "发券" && followup.content.includes("满 99 减 10")
      ),
      "crm coupon send followup present"
    )

    console.log("=== merchant-ui: step 7 reviews ===")

    const reviewsResult = await api<ReviewsShape>(stack, "GET", "/merchant/ops/reviews", {
      token: adminToken
    })
    expect(reviewsResult, 200, "get reviews")
    check(reviewsResult.body.reviews.length === 4, `reviews count ${reviewsResult.body.reviews.length}`)
    const pendingReview = reviewsResult.body.reviews.find((review) => review.status === "pending")
    check(pendingReview !== undefined, "pending review present")
    const replyContent = `验收回复-${suffix}`
    const replyResult = await api<ReviewsShape>(
      stack,
      "POST",
      `/merchant/ops/reviews/${pendingReview?.id ?? ""}/reply`,
      { token: adminToken, body: { content: replyContent } }
    )
    expect(replyResult, 200, "reply review")
    const replied = replyResult.body.reviews.find((review) => review.id === pendingReview?.id)
    check(replied?.status === "replied", `replied review status ${replied?.status}`)
    check(replied?.reply === replyContent, `replied review content ${replied?.reply}`)
    check(replied?.repliedAtMs !== null && replied?.repliedAtMs !== undefined, "replied review timestamp")
    const replyTemplate = `感谢您的评价-${suffix}`
    const reviewSettingsResult = await api<ReviewsShape>(
      stack,
      "PUT",
      "/merchant/ops/reviews/settings",
      { token: adminToken, body: { autoReply: true, autoReplyTemplate: replyTemplate } }
    )
    expect(reviewSettingsResult, 200, "update review settings")
    check(reviewSettingsResult.body.settings.autoReply === true, "review settings autoReply true")
    check(reviewSettingsResult.body.settings.autoReplyTemplate === replyTemplate, "review settings template")
    const reviewsAfter = await api<ReviewsShape>(stack, "GET", "/merchant/ops/reviews", {
      token: adminToken
    })
    expect(reviewsAfter, 200, "get reviews after settings update")
    check(reviewsAfter.body.settings.autoReply === true, "review settings autoReply persisted")
    check(reviewsAfter.body.settings.autoReplyTemplate === replyTemplate, "review settings template persisted")
    const repliedPersisted = reviewsAfter.body.reviews.find((review) => review.id === pendingReview?.id)
    check(repliedPersisted?.status === "replied" && repliedPersisted.reply === replyContent, "review reply persisted")

    console.log("=== merchant-ui: step 8 marketing campaigns ===")

    const campaignsResult = await api<CampaignsShape>(stack, "GET", "/merchant/ops/campaigns", {
      token: adminToken
    })
    expect(campaignsResult, 200, "get campaigns")
    const campaigns = campaignsResult.body
    check(campaigns.summaryGmvCents === 3842000, `campaigns summaryGmvCents ${campaigns.summaryGmvCents}`)
    check(campaigns.summarySharePct === 42, `campaigns summarySharePct ${campaigns.summarySharePct}`)
    check(
      campaigns.activeCounts.coupon === 3 &&
        campaigns.activeCounts.seckill === 1 &&
        campaigns.activeCounts.groupbuy === 1 &&
        campaigns.activeCounts.fullreduce === 1,
      `campaigns activeCounts ${JSON.stringify(campaigns.activeCounts)}`
    )
    check(campaigns.campaigns.length === 7, `campaigns seeded count ${campaigns.campaigns.length}`)
    check(campaigns.templates.length === 4, `campaign templates ${campaigns.templates.length}`)

    const campaignName = `验收满减-${suffix}`
    const createCampaignResult = await api<CampaignsShape>(stack, "POST", "/merchant/ops/campaigns", {
      token: adminToken,
      body: {
        name: campaignName,
        type: "fullreduce",
        description: "验收创建",
        startAtMs: Date.now() - 3600000,
        endAtMs: Date.now() + 7 * 86400000,
        rule: { thresholdCents: 15000, discountCents: 2000 }
      }
    })
    expect(createCampaignResult, 200, "create campaign")
    const createdCampaign = createCampaignResult.body.campaigns.find((campaign) => campaign.name === campaignName)
    check(createdCampaign !== undefined, "created campaign present")
    check(createdCampaign?.status === "draft", `created campaign status ${createdCampaign?.status}`)
    check(createdCampaign?.statusLabel === "草稿", `created campaign label ${createdCampaign?.statusLabel}`)

    const campaignNameUpdated = `验收满减更新-${suffix}`
    const updateCampaignResult = await api<CampaignsShape>(
      stack,
      "PUT",
      `/merchant/ops/campaigns/${createdCampaign?.id ?? ""}`,
      {
        token: adminToken,
        body: {
          name: campaignNameUpdated,
          description: "验收更新",
          rule: { thresholdCents: 18000, discountCents: 2500 }
        }
      }
    )
    expect(updateCampaignResult, 200, "update campaign")
    const updatedCampaign = updateCampaignResult.body.campaigns.find(
      (campaign) => campaign.id === createdCampaign?.id
    )
    check(updatedCampaign?.name === campaignNameUpdated, `updated campaign name ${updatedCampaign?.name}`)
    check(updatedCampaign?.description === "验收更新", `updated campaign description ${updatedCampaign?.description}`)
    check(updatedCampaign?.rule.thresholdCents === 18000, `updated campaign threshold ${updatedCampaign?.rule.thresholdCents}`)
    check(updatedCampaign?.rule.discountCents === 2500, `updated campaign discount ${updatedCampaign?.rule.discountCents}`)

    const endCampaignResult = await api<CampaignsShape>(
      stack,
      "POST",
      `/merchant/ops/campaigns/${createdCampaign?.id ?? ""}/status`,
      { token: adminToken, body: { status: "ended" } }
    )
    expect(endCampaignResult, 200, "end campaign")
    const endedCampaign = endCampaignResult.body.campaigns.find((campaign) => campaign.id === createdCampaign?.id)
    check(endedCampaign?.status === "ended", `ended campaign status ${endedCampaign?.status}`)
    check(endedCampaign?.statusLabel === "已完成", `ended campaign label ${endedCampaign?.statusLabel}`)
    check(endCampaignResult.body.summaryGmvCents === 3842000, "campaign summary gmv unchanged")

    const campaignsAfter = await api<CampaignsShape>(stack, "GET", "/merchant/ops/campaigns", {
      token: adminToken
    })
    expect(campaignsAfter, 200, "get campaigns after lifecycle")
    const endedPersisted = campaignsAfter.body.campaigns.find((campaign) => campaign.id === createdCampaign?.id)
    check(endedPersisted?.status === "ended", "ended campaign persisted")
    check(endedPersisted?.name === campaignNameUpdated, "updated campaign name persisted")
    check(campaignsAfter.body.campaigns.length === 8, `campaigns count after create ${campaignsAfter.body.campaigns.length}`)

    console.log("=== merchant-ui: step 9 purchases ===")

    const purchasesResult = await api<PurchasesShape>(stack, "GET", "/merchant/ops/purchases", {
      token: adminToken
    })
    expect(purchasesResult, 200, "get purchases")
    check(purchasesResult.body.purchases.length === 3, `purchases seeded count ${purchasesResult.body.purchases.length}`)
    check(purchasesResult.body.suppliers.length === 3, `suppliers seeded count ${purchasesResult.body.suppliers.length}`)
    const signedSupplier = purchasesResult.body.suppliers.find((supplier) => supplier.id === "demo-sup-1")
    check(signedSupplier?.contractSigned === true, "demo-sup-1 contract signed")
    check(signedSupplier?.name === "火炬生鲜站", `demo-sup-1 name ${signedSupplier?.name}`)

    const newSupplierName = `验收供应商-${suffix}`
    const createSupplierResult = await api<PurchasesShape>(
      stack,
      "POST",
      "/merchant/ops/purchases/suppliers",
      {
        token: adminToken,
        body: { name: newSupplierName, category: "生鲜", terms: "现结", rating: "4.5" }
      }
    )
    expect(createSupplierResult, 200, "create supplier")
    const newSupplier = createSupplierResult.body.suppliers.find((supplier) => supplier.name === newSupplierName)
    check(newSupplier !== undefined, "new supplier present")
    check(newSupplier?.contractSigned === false, "new supplier contractSigned false")

    const rejectedPurchase = await api(stack, "POST", "/merchant/ops/purchases", {
      token: adminToken,
      body: {
        material: `验收无合同采购-${suffix}`,
        quantityLabel: "1 箱",
        supplierId: newSupplier?.id ?? "",
        amountCents: 10000
      }
    })
    expectErrorCode(rejectedPurchase, 422, "supplier_contract_required", "purchase without contract rejected")

    const purchaseMaterial = `验收采购物料-${suffix}`
    const createPurchaseResult = await api<PurchasesShape>(stack, "POST", "/merchant/ops/purchases", {
      token: adminToken,
      body: {
        material: purchaseMaterial,
        quantityLabel: "10 箱",
        supplierId: "demo-sup-1",
        amountCents: 12345
      }
    })
    expect(createPurchaseResult, 200, "create purchase with signed supplier")
    const createdPurchase = createPurchaseResult.body.purchases.find(
      (purchase) => purchase.material === purchaseMaterial
    )
    check(createdPurchase !== undefined, "created purchase present")
    check(createdPurchase?.status === "待审核", `created purchase status ${createdPurchase?.status}`)
    check(createdPurchase?.supplierName === "火炬生鲜站", `created purchase supplier ${createdPurchase?.supplierName}`)
    check(createdPurchase?.contractNo === "HT-2026-0182", `created purchase contractNo ${createdPurchase?.contractNo}`)

    const purchaseInProgress = await api<PurchasesShape>(
      stack,
      "POST",
      `/merchant/ops/purchases/${createdPurchase?.id ?? ""}/status`,
      { token: adminToken, body: { status: "进行中", tracking: "验收物流单号" } }
    )
    expect(purchaseInProgress, 200, "update purchase to 进行中")
    const inProgressPurchase = purchaseInProgress.body.purchases.find(
      (purchase) => purchase.id === createdPurchase?.id
    )
    check(inProgressPurchase?.status === "进行中", `purchase status ${inProgressPurchase?.status}`)
    check(inProgressPurchase?.tracking === "验收物流单号", `purchase tracking ${inProgressPurchase?.tracking}`)

    const purchaseCompleted = await api<PurchasesShape>(
      stack,
      "POST",
      `/merchant/ops/purchases/${createdPurchase?.id ?? ""}/status`,
      { token: adminToken, body: { status: "已完成" } }
    )
    expect(purchaseCompleted, 200, "update purchase to 已完成")
    const completedPurchase = purchaseCompleted.body.purchases.find(
      (purchase) => purchase.id === createdPurchase?.id
    )
    check(completedPurchase?.status === "已完成", `purchase completed status ${completedPurchase?.status}`)
    check(completedPurchase?.inboundNote === "已入库", `purchase inboundNote ${completedPurchase?.inboundNote}`)
    const closedPurchase = await api(
      stack,
      "POST",
      `/merchant/ops/purchases/${createdPurchase?.id ?? ""}/status`,
      { token: adminToken, body: { status: "已取消" } }
    )
    expectErrorCode(closedPurchase, 422, "purchase_closed", "closed purchase cannot change status")

    console.log("=== merchant-ui: step 10 contracts ===")

    const contractsResult = await api<ContractsShape>(stack, "GET", "/merchant/ops/contracts", {
      token: adminToken
    })
    expect(contractsResult, 200, "get contracts")
    check(contractsResult.body.quota.total === 300, `contract quota total ${contractsResult.body.quota.total}`)
    check(contractsResult.body.quota.used === 114, `contract quota used ${contractsResult.body.quota.used}`)
    check(contractsResult.body.quota.remaining === 186, `contract quota remaining ${contractsResult.body.quota.remaining}`)
    check(contractsResult.body.contracts.length === 8, `contracts seeded count ${contractsResult.body.contracts.length}`)
    check(contractsResult.body.templates.length === 3, `contract templates ${contractsResult.body.templates.length}`)
    check(contractsResult.body.stats.activeCount === 6, `contract stats activeCount ${String(contractsResult.body.stats.activeCount)}`)

    const rejectCounterparty = `验收拒签合同-${suffix}`
    const createRejectContract = await api<ContractsShape>(stack, "POST", "/merchant/ops/contracts", {
      token: adminToken,
      body: {
        counterparty: rejectCounterparty,
        contractType: "采购合同",
        amountCents: 123400,
        signMethod: "电子签",
        expiresInDays: 30
      }
    })
    expect(createRejectContract, 200, "create contract draft")
    const rejectContract = createRejectContract.body.contracts.find(
      (contract) => contract.counterparty === rejectCounterparty
    )
    check(rejectContract !== undefined, "created contract present")
    check(rejectContract?.status === "draft", `created contract status ${rejectContract?.status}`)
    check(rejectContract?.quotaReserved === false, "created contract quota not reserved")
    check(createRejectContract.body.quota.used === 114, "quota unchanged after draft")

    const submitRejectContract = await api<ContractsShape>(
      stack,
      "POST",
      `/merchant/ops/contracts/${rejectContract?.id ?? ""}/action`,
      { token: adminToken, body: { action: "submit" } }
    )
    expect(submitRejectContract, 200, "submit contract")
    const submittedContract = submitRejectContract.body.contracts.find(
      (contract) => contract.id === rejectContract?.id
    )
    check(submittedContract?.status === "dept_review", `submitted contract status ${submittedContract?.status}`)
    check(submittedContract?.quotaReserved === true, "submitted contract quota reserved")
    check(submitRejectContract.body.quota.used === 115, `quota used after submit ${submitRejectContract.body.quota.used}`)
    check(submitRejectContract.body.quota.remaining === 185, `quota remaining after submit ${submitRejectContract.body.quota.remaining}`)

    const rejectAction = await api<ContractsShape>(
      stack,
      "POST",
      `/merchant/ops/contracts/${rejectContract?.id ?? ""}/action`,
      { token: adminToken, body: { action: "reject" } }
    )
    expect(rejectAction, 200, "reject contract")
    const rejectedContract = rejectAction.body.contracts.find((contract) => contract.id === rejectContract?.id)
    check(rejectedContract?.status === "rejected", `rejected contract status ${rejectedContract?.status}`)
    check(rejectedContract?.quotaReserved === false, "rejected contract quota released")
    check(rejectAction.body.quota.used === 114, `quota used after reject ${rejectAction.body.quota.used}`)
    check(rejectAction.body.quota.remaining === 186, `quota remaining after reject ${rejectAction.body.quota.remaining}`)

    const activeCounterparty = `验收生效合同-${suffix}`
    const createActiveContract = await api<ContractsShape>(stack, "POST", "/merchant/ops/contracts", {
      token: adminToken,
      body: {
        counterparty: activeCounterparty,
        contractType: "采购合同",
        amountCents: 567800,
        signMethod: "电子签",
        expiresInDays: 180
      }
    })
    expect(createActiveContract, 200, "create second contract draft")
    const activeContract = createActiveContract.body.contracts.find(
      (contract) => contract.counterparty === activeCounterparty
    )
    check(activeContract !== undefined, "second contract present")
    const activeContractId = activeContract?.id ?? ""

    const illegalSignDraft = await api(
      stack,
      "POST",
      `/merchant/ops/contracts/${activeContractId}/action`,
      { token: adminToken, body: { action: "sign" } }
    )
    expectErrorCode(illegalSignDraft, 422, "invalid_contract_transition", "cannot sign draft contract")

    const actionSequence = [
      { action: "submit", expectedStatus: "dept_review" },
      { action: "dept_approve", expectedStatus: "finance_review" },
      { action: "finance_approve", expectedStatus: "boss_review" },
      { action: "boss_approve", expectedStatus: "pending_sign" }
    ] as const
    for (const step of actionSequence) {
      const stepResult = await api<ContractsShape>(
        stack,
        "POST",
        `/merchant/ops/contracts/${activeContractId}/action`,
        { token: adminToken, body: { action: step.action } }
      )
      expect(stepResult, 200, `contract action ${step.action}`)
      const stepContract = stepResult.body.contracts.find((contract) => contract.id === activeContractId)
      check(stepContract?.status === step.expectedStatus, `contract after ${step.action} status ${stepContract?.status}`)
    }

    const remindContract = await api<ContractsShape>(
      stack,
      "POST",
      `/merchant/ops/contracts/${activeContractId}/action`,
      { token: adminToken, body: { action: "remind" } }
    )
    expect(remindContract, 200, "remind contract")
    const remindedContract = remindContract.body.contracts.find((contract) => contract.id === activeContractId)
    check(remindedContract?.status === "pending_sign", `reminded contract status ${remindedContract?.status}`)
    check(
      remindedContract?.events.some((event) => event.action === "催办") === true,
      "contract remind event recorded"
    )

    const signContract = await api<ContractsShape>(
      stack,
      "POST",
      `/merchant/ops/contracts/${activeContractId}/action`,
      { token: adminToken, body: { action: "sign" } }
    )
    expect(signContract, 200, "sign contract")
    const signedContract = signContract.body.contracts.find((contract) => contract.id === activeContractId)
    check(signedContract?.status === "active", `signed contract status ${signedContract?.status}`)
    check(signedContract?.quotaReserved === true, "signed contract quota reserved")
    check(signedContract?.signedAtMs !== null && signedContract?.signedAtMs !== undefined, "signed contract timestamp")
    check(signContract.body.quota.used === 115, `quota used after active ${signContract.body.quota.used}`)
    check(signContract.body.quota.remaining === 185, `quota remaining after active ${signContract.body.quota.remaining}`)

    const illegalSignActive = await api(
      stack,
      "POST",
      `/merchant/ops/contracts/${activeContractId}/action`,
      { token: adminToken, body: { action: "sign" } }
    )
    expectErrorCode(illegalSignActive, 422, "invalid_contract_transition", "cannot re-sign active contract")
    const illegalSubmitRejected = await api(
      stack,
      "POST",
      `/merchant/ops/contracts/${rejectContract?.id ?? ""}/action`,
      { token: adminToken, body: { action: "submit" } }
    )
    expectErrorCode(illegalSubmitRejected, 422, "invalid_contract_transition", "cannot submit rejected contract")

    console.log("=== merchant-ui: step 11 ledger ===")

    const ledgerResult = await api<LedgerShape>(stack, "GET", "/merchant/ops/ledger", { token: adminToken })
    expect(ledgerResult, 200, "get ledger")
    check(ledgerResult.body.books.length >= 3, `ledger books ${ledgerResult.body.books.length}`)
    check(ledgerResult.body.docs.length > 0, "ledger docs non-empty")
    check(ledgerResult.body.periods.length === 3, `ledger periods ${ledgerResult.body.periods.length}`)
    const activePeriod = ledgerResult.body.periods.find((period) => period.period === "2026-12")
    check(activePeriod?.status === "进行中", `ledger active period status ${activePeriod?.status}`)

    const ledgerSummary = `验收台账摘要-${suffix}`
    const createLedgerDoc = await api<LedgerShape>(stack, "POST", "/merchant/ops/ledger/docs", {
      token: adminToken,
      body: {
        bookKey: "finance",
        accountType: "费用报销台账",
        summary: ledgerSummary,
        amountCents: 23456
      }
    })
    expect(createLedgerDoc, 200, "create ledger doc")
    const createdDoc = createLedgerDoc.body.docs.find((doc) => doc.summary === ledgerSummary)
    check(createdDoc !== undefined, "created ledger doc present")
    check(createdDoc?.status === "待审核", `created ledger doc status ${createdDoc?.status}`)
    check(createdDoc?.bookKey === "finance", `created ledger doc bookKey ${createdDoc?.bookKey}`)
    check(createdDoc?.amountCents === 23456, `created ledger doc amount ${createdDoc?.amountCents}`)
    check(createdDoc?.period === "2026-12", `created ledger doc period ${createdDoc?.period}`)

    const updateLedgerDoc = await api<LedgerShape>(
      stack,
      "POST",
      `/merchant/ops/ledger/docs/${createdDoc?.id ?? ""}/status`,
      { token: adminToken, body: { status: "已完成" } }
    )
    expect(updateLedgerDoc, 200, "update ledger doc status")
    const updatedDoc = updateLedgerDoc.body.docs.find((doc) => doc.id === createdDoc?.id)
    check(updatedDoc?.status === "已完成", `updated ledger doc status ${updatedDoc?.status}`)
    const invalidLedgerStatus = await api(
      stack,
      "POST",
      `/merchant/ops/ledger/docs/${createdDoc?.id ?? ""}/status`,
      { token: adminToken, body: { status: "非法状态" } }
    )
    expect(invalidLedgerStatus, 400, "invalid ledger doc status rejected")

    const createPeriod = await api<LedgerShape>(stack, "POST", "/merchant/ops/ledger/periods", {
      token: adminToken,
      body: { period: "2027-01" }
    })
    expect(createPeriod, 200, "create ledger period")
    const newPeriod = createPeriod.body.periods.find((period) => period.period === "2027-01")
    check(newPeriod !== undefined, "created ledger period present")
    check(newPeriod?.status === "进行中", `created ledger period status ${newPeriod?.status}`)
    const advancePeriod = await api<LedgerShape>(
      stack,
      "POST",
      `/merchant/ops/ledger/periods/${newPeriod?.id ?? ""}/advance`,
      { token: adminToken }
    )
    expect(advancePeriod, 200, "advance ledger period")
    const advancedPeriod = advancePeriod.body.periods.find((period) => period.id === newPeriod?.id)
    check(advancedPeriod?.status === "已锁定", `advanced ledger period status ${advancedPeriod?.status}`)
    check(advancedPeriod?.note === "只读，调整走调账凭证", `advanced ledger period note ${advancedPeriod?.note}`)
    const advancePeriodAgain = await api<LedgerShape>(
      stack,
      "POST",
      `/merchant/ops/ledger/periods/${newPeriod?.id ?? ""}/advance`,
      { token: adminToken }
    )
    expect(advancePeriodAgain, 200, "advance ledger period again")
    const archivedPeriod = advancePeriodAgain.body.periods.find((period) => period.id === newPeriod?.id)
    check(archivedPeriod?.status === "已归档", `archived ledger period status ${archivedPeriod?.status}`)

    console.log("=== merchant-ui: step 12 templates ===")

    const templatesResult = await api<TemplatesShape>(stack, "GET", "/merchant/ops/templates", {
      token: adminToken
    })
    expect(templatesResult, 200, "get templates")
    check(templatesResult.body.templates.length === 4, `templates seeded count ${templatesResult.body.templates.length}`)

    const templateName = `验收模板-${suffix}`
    const createTemplate = await api<DocTemplateShape>(stack, "POST", "/merchant/ops/templates", {
      token: adminToken,
      body: {
        name: templateName,
        category: "财务账",
        appliesTo: "验收角色",
        fields: [
          { label: "单据号", type: "text" },
          { label: "金额", type: "text" }
        ]
      }
    })
    expect(createTemplate, 200, "create template")
    check(createTemplate.body.name === templateName, `created template name ${createTemplate.body.name}`)
    check(createTemplate.body.enabled === true, "created template enabled")
    check(createTemplate.body.version === 1, `created template version ${createTemplate.body.version}`)
    check(createTemplate.body.fields.length === 2, `created template fields ${createTemplate.body.fields.length}`)
    const templateId = createTemplate.body.id

    const updateTemplate = await api<DocTemplateShape>(
      stack,
      "PUT",
      `/merchant/ops/templates/${templateId}`,
      {
        token: adminToken,
        body: {
          name: `${templateName}-更新`,
          fields: [
            { label: "单据号", type: "text" },
            { label: "金额", type: "text" },
            { label: "部门", type: "text" }
          ]
        }
      }
    )
    expect(updateTemplate, 200, "update template")
    check(updateTemplate.body.name === `${templateName}-更新`, `updated template name ${updateTemplate.body.name}`)
    check(updateTemplate.body.version === 2, `updated template version ${updateTemplate.body.version}`)
    check(updateTemplate.body.fields.length === 3, `updated template fields ${updateTemplate.body.fields.length}`)

    const toggleTemplate = await api<DocTemplateShape>(
      stack,
      "POST",
      `/merchant/ops/templates/${templateId}/toggle`,
      { token: adminToken }
    )
    expect(toggleTemplate, 200, "toggle template")
    check(toggleTemplate.body.enabled === false, `toggled template enabled ${toggleTemplate.body.enabled}`)

    const duplicateTemplate = await api<DocTemplateShape>(
      stack,
      "POST",
      `/merchant/ops/templates/${templateId}/duplicate`,
      { token: adminToken }
    )
    expect(duplicateTemplate, 200, "duplicate template")
    check(duplicateTemplate.body.id !== templateId, "duplicated template new id")
    check(
      duplicateTemplate.body.name === `${templateName}-更新（副本）`,
      `duplicated template name ${duplicateTemplate.body.name}`
    )
    check(duplicateTemplate.body.enabled === true, "duplicated template enabled")
    check(duplicateTemplate.body.version === 1, `duplicated template version ${duplicateTemplate.body.version}`)

    const versionsResult = await api<TemplateVersionsShape>(
      stack,
      "GET",
      `/merchant/ops/templates/${templateId}/versions`,
      { token: adminToken }
    )
    expect(versionsResult, 200, "get template versions")
    check(versionsResult.body.versions.length >= 2, `template versions ${versionsResult.body.versions.length}`)
    check(
      versionsResult.body.versions.some((version) => version.version === 2 && version.note === "更新模板"),
      "template version 2 update record present"
    )
    const templatesAfter = await api<TemplatesShape>(stack, "GET", "/merchant/ops/templates", {
      token: adminToken
    })
    expect(templatesAfter, 200, "get templates after lifecycle")
    check(
      templatesAfter.body.templates.some((template) => template.id === duplicateTemplate.body.id),
      "duplicated template listed"
    )

    console.log("=== merchant-ui: step 13 collab ===")

    const collabResult = await api<CollabShape>(stack, "GET", "/merchant/ops/collab", { token: adminToken })
    expect(collabResult, 200, "get collab")
    check(collabResult.body.kpis.length === 4, `collab kpis ${collabResult.body.kpis.length}`)
    check(collabResult.body.items.length === 8, `collab seeded items ${collabResult.body.items.length}`)

    const collabDocNo = `YS-${suffix}`
    const createCollab = await api<CollabItemShape>(stack, "POST", "/merchant/ops/collab", {
      token: adminToken,
      body: {
        docNo: collabDocNo,
        type: "验收协作",
        chain: "客服 → 仓储 → 财务",
        currentNode: "待拣货",
        nextNode: "仓储出库",
        owner: "张三"
      }
    })
    expect(createCollab, 200, "create collab item")
    check(createCollab.body.docNo === collabDocNo, `created collab docNo ${createCollab.body.docNo}`)
    check(createCollab.body.currentNode === "待拣货", `created collab currentNode ${createCollab.body.currentNode}`)
    check(createCollab.body.nextNode === "仓储出库", `created collab nextNode ${createCollab.body.nextNode}`)
    check(createCollab.body.owner === "张三", `created collab owner ${createCollab.body.owner}`)
    check(createCollab.body.status === "进行中", `created collab status ${createCollab.body.status}`)
    const collabId = createCollab.body.id

    const advanceCollab = await api<CollabItemShape>(
      stack,
      "POST",
      `/merchant/ops/collab/${collabId}/advance`,
      { token: adminToken, body: { nextNode: "财务复核", owner: "李四" } }
    )
    expect(advanceCollab, 200, "advance collab item")
    check(advanceCollab.body.currentNode === "财务复核", `advanced collab currentNode ${advanceCollab.body.currentNode}`)
    check(advanceCollab.body.nextNode === "待指定", `advanced collab nextNode ${advanceCollab.body.nextNode}`)
    check(advanceCollab.body.owner === "李四", `advanced collab owner ${advanceCollab.body.owner}`)
    check(advanceCollab.body.status === "进行中", `advanced collab status ${advanceCollab.body.status}`)
    check(advanceCollab.body.stayLabel === "刚刚", `advanced collab stayLabel ${advanceCollab.body.stayLabel}`)

    const completeCollab = await api<CollabItemShape>(
      stack,
      "POST",
      `/merchant/ops/collab/${collabId}/advance`,
      { token: adminToken, body: { nextNode: "已归档", owner: "王五", complete: true } }
    )
    expect(completeCollab, 200, "complete collab item")
    check(completeCollab.body.status === "已闭环", `completed collab status ${completeCollab.body.status}`)
    check(completeCollab.body.nextNode === "已闭环", `completed collab nextNode ${completeCollab.body.nextNode}`)
    const collabAfter = await api<CollabShape>(stack, "GET", "/merchant/ops/collab", { token: adminToken })
    expect(collabAfter, 200, "get collab after advance")
    const persistedCollab = collabAfter.body.items.find((item) => item.id === collabId)
    check(persistedCollab?.status === "已闭环" && persistedCollab.owner === "王五", "collab changes persisted")

    console.log("=== merchant-ui: step 14 chat ===")

    const conversationsResult = await api<ChatConversationsShape>(
      stack,
      "GET",
      "/merchant/ops/chat/conversations",
      { token: adminToken }
    )
    expect(conversationsResult, 200, "get chat conversations")
    check(conversationsResult.body.conversations.length === 5, `seeded conversations ${conversationsResult.body.conversations.length}`)

    const chatTitle = `验收会话-${suffix}`
    const createConversation = await api<ChatConversationShape>(
      stack,
      "POST",
      "/merchant/ops/chat/conversations",
      { token: adminToken, body: { kind: "group", title: chatTitle } }
    )
    expect(createConversation, 200, "create chat conversation")
    check(createConversation.body.title === chatTitle, `created conversation title ${createConversation.body.title}`)
    check(createConversation.body.kind === "group", `created conversation kind ${createConversation.body.kind}`)
    const conversationId = createConversation.body.id

    const chatContent = `验收消息-${suffix}`
    const sendMessage = await api<ChatMessagesShape>(
      stack,
      "POST",
      `/merchant/ops/chat/conversations/${conversationId}/messages`,
      { token: adminToken, body: { content: chatContent } }
    )
    expect(sendMessage, 200, "send chat message")
    check(
      sendMessage.body.messages.some((message) => message.content === chatContent),
      "sent message returned"
    )
    check(sendMessage.body.conversation.preview === chatContent, `conversation preview ${sendMessage.body.conversation.preview}`)
    const messagesResult = await api<ChatMessagesShape>(
      stack,
      "GET",
      `/merchant/ops/chat/conversations/${conversationId}/messages`,
      { token: adminToken }
    )
    expect(messagesResult, 200, "get chat messages")
    check(
      messagesResult.body.messages.some((message) => message.content === chatContent),
      "sent message persisted in conversation"
    )
    const conversationsAfter = await api<ChatConversationsShape>(
      stack,
      "GET",
      "/merchant/ops/chat/conversations",
      { token: adminToken }
    )
    expect(conversationsAfter, 200, "get chat conversations after create")
    const createdConversation = conversationsAfter.body.conversations.find(
      (conversation) => conversation.id === conversationId
    )
    check(createdConversation !== undefined, "created conversation listed")
    check(createdConversation?.preview === chatContent, "created conversation preview persisted")

    console.log("=== merchant-ui: step 15 offline records ===")

    const offlineResult = await api<OfflineShape>(stack, "GET", "/merchant/ops/offline", {
      token: adminToken
    })
    expect(offlineResult, 200, "get offline")
    check(offlineResult.body.kpis.length === 4, `offline kpis ${offlineResult.body.kpis.length}`)
    check(offlineResult.body.devices.length === 5, `offline devices ${offlineResult.body.devices.length}`)
    check(offlineResult.body.rules.length > 0, "offline rules non-empty")

    const approveSubject = `验收补录通过-${suffix}`
    const createApproveRecord = await api<OfflineShape>(stack, "POST", "/merchant/ops/offline", {
      token: adminToken,
      body: {
        dept: "仓储",
        subject: approveSubject,
        occurredLabel: "2026-12-25",
        reason: "设备离线期间人工记录",
        proof: ""
      }
    })
    expect(createApproveRecord, 200, "create offline record for approve")
    const approveRecord = createApproveRecord.body.records.find((record) => record.subject === approveSubject)
    check(approveRecord !== undefined, "created offline record present")
    check(approveRecord?.status === "待补录", `created offline record status ${approveRecord?.status}`)
    const approveRecordId = approveRecord?.id ?? ""

    const submitApprove = await api<OfflineShape>(
      stack,
      "POST",
      `/merchant/ops/offline/${approveRecordId}/submit`,
      { token: adminToken, body: { proof: "现场照片凭证" } }
    )
    expect(submitApprove, 200, "submit offline record")
    const submittedRecord = submitApprove.body.records.find((record) => record.id === approveRecordId)
    check(submittedRecord?.status === "待复核", `submitted offline record status ${submittedRecord?.status}`)
    check(submittedRecord?.proof === "现场照片凭证", `submitted offline record proof ${submittedRecord?.proof}`)

    const reviewApprove = await api<OfflineShape>(
      stack,
      "POST",
      `/merchant/ops/offline/${approveRecordId}/review`,
      { token: adminToken, body: { decision: "approve" } }
    )
    expect(reviewApprove, 200, "review offline record approve")
    const approvedRecord = reviewApprove.body.records.find((record) => record.id === approveRecordId)
    check(approvedRecord?.status === "已通过", `approved offline record status ${approvedRecord?.status}`)

    const rejectSubject = `验收补录驳回-${suffix}`
    const createRejectRecord = await api<OfflineShape>(stack, "POST", "/merchant/ops/offline", {
      token: adminToken,
      body: {
        dept: "财务",
        subject: rejectSubject,
        occurredLabel: "2026-12-25",
        reason: "凭证不足",
        proof: ""
      }
    })
    expect(createRejectRecord, 200, "create offline record for reject")
    const rejectRecord = createRejectRecord.body.records.find((record) => record.subject === rejectSubject)
    check(rejectRecord !== undefined, "created reject offline record present")
    const rejectRecordId = rejectRecord?.id ?? ""
    const submitReject = await api<OfflineShape>(
      stack,
      "POST",
      `/merchant/ops/offline/${rejectRecordId}/submit`,
      { token: adminToken, body: { proof: "模糊凭证" } }
    )
    expect(submitReject, 200, "submit offline record for reject")
    const reviewReject = await api<OfflineShape>(
      stack,
      "POST",
      `/merchant/ops/offline/${rejectRecordId}/review`,
      { token: adminToken, body: { decision: "reject" } }
    )
    expect(reviewReject, 200, "review offline record reject")
    const rejectedRecord = reviewReject.body.records.find((record) => record.id === rejectRecordId)
    check(rejectedRecord?.status === "已驳回", `rejected offline record status ${rejectedRecord?.status}`)

    const illegalReview = await api(
      stack,
      "POST",
      `/merchant/ops/offline/${approveRecordId}/review`,
      { token: adminToken, body: { decision: "approve" } }
    )
    expectErrorCode(illegalReview, 422, "offline_not_reviewable", "illegal offline review rejected")

    console.log("=== merchant-ui: step 16 subaccounts ===")

    const subaccountsResult = await api<SubaccountsShape>(
      stack,
      "GET",
      "/merchant/ops/subaccounts",
      { token: adminToken }
    )
    expect(subaccountsResult, 200, "get subaccounts")
    check(subaccountsResult.body.subaccounts.length === 6, `seeded subaccounts ${subaccountsResult.body.subaccounts.length}`)
    check(subaccountsResult.body.roleOptions.length === 4, `role options ${subaccountsResult.body.roleOptions.length}`)
    check(
      subaccountsResult.body.subaccounts.some(
        (subaccount) => subaccount.username === "13900000001" && subaccount.role === "merchant_admin"
      ),
      "seeded primary admin subaccount present"
    )
    check(
      subaccountsResult.body.subaccounts.some(
        (subaccount) => subaccount.username === "13900000009" && subaccount.status === "disabled"
      ),
      "seeded disabled subaccount present"
    )
    const primaryAdminSub = subaccountsResult.body.subaccounts.find(
      (subaccount) => subaccount.username === "13900000001"
    )
    check(primaryAdminSub?.id === "sub-demo-zhongshan-admin", `primary admin subaccount id ${primaryAdminSub?.id}`)

    const newSubUsername = `acc-${suffix}`
    const createSubaccount = await api<SubaccountsShape>(
      stack,
      "POST",
      "/merchant/ops/subaccounts",
      { token: adminToken, body: { name: "验收子账号", username: newSubUsername, role: "merchant_order" } }
    )
    expect(createSubaccount, 200, "create subaccount")
    const newSub = createSubaccount.body.subaccounts.find((subaccount) => subaccount.username === newSubUsername)
    check(newSub !== undefined, "created subaccount present")
    check(newSub?.status === "active", `created subaccount status ${newSub?.status}`)
    check(newSub?.role === "merchant_order", `created subaccount role ${newSub?.role}`)
    const newSubId = newSub?.id ?? ""

    const newSubLogin = await login(stack, newSubUsername, "Abcd1234")
    check(newSubLogin.actor.roles.includes("merchant_order"), "new subaccount default password login role")
    check(newSubLogin.tenant.id === tenantId, "new subaccount tenant id")

    const toggleDisable = await api<SubaccountsShape>(
      stack,
      "POST",
      `/merchant/ops/subaccounts/${newSubId}/toggle`,
      { token: adminToken }
    )
    expect(toggleDisable, 200, "disable subaccount")
    const disabledSub = toggleDisable.body.subaccounts.find((subaccount) => subaccount.id === newSubId)
    check(disabledSub?.status === "disabled", `disabled subaccount status ${disabledSub?.status}`)
    const disabledSubLogin = await api(stack, "POST", "/auth/login", {
      body: { username: newSubUsername, password: "Abcd1234" }
    })
    expectRejectedStatus(disabledSubLogin, 401, "disabled subaccount login rejected")

    const toggleEnable = await api<SubaccountsShape>(
      stack,
      "POST",
      `/merchant/ops/subaccounts/${newSubId}/toggle`,
      { token: adminToken }
    )
    expect(toggleEnable, 200, "enable subaccount")
    const enabledSub = toggleEnable.body.subaccounts.find((subaccount) => subaccount.id === newSubId)
    check(enabledSub?.status === "active", `enabled subaccount status ${enabledSub?.status}`)
    const enabledSubLogin = await login(stack, newSubUsername, "Abcd1234")
    check(enabledSubLogin.actor.userId === newSub?.userId, "re-enabled subaccount login succeeds")

    const resetPassword = await api<SubaccountsShape>(
      stack,
      "POST",
      `/merchant/ops/subaccounts/${newSubId}/reset-password`,
      { token: adminToken }
    )
    expect(resetPassword, 200, "reset subaccount password")
    const resetSubLogin = await login(stack, newSubUsername, "Abcd1234")
    check(resetSubLogin.actor.userId === newSub?.userId, "reset subaccount password login succeeds")

    const primaryToggle = await api(
      stack,
      "POST",
      "/merchant/ops/subaccounts/sub-demo-zhongshan-admin/toggle",
      { token: adminToken }
    )
    expectErrorCode(primaryToggle, 422, "primary_admin_immutable", "primary admin toggle rejected")
    const primaryReset = await api(
      stack,
      "POST",
      "/merchant/ops/subaccounts/sub-demo-zhongshan-admin/reset-password",
      { token: adminToken }
    )
    expectErrorCode(primaryReset, 422, "primary_admin_immutable", "primary admin reset rejected")
    const createAdminSubaccount = await api(
      stack,
      "POST",
      "/merchant/ops/subaccounts",
      { token: adminToken, body: { name: "越权管理员", username: `admin-${suffix}`, role: "merchant_admin" } }
    )
    expect(createAdminSubaccount, 400, "create merchant_admin subaccount rejected")
    check(
      createAdminSubaccount.text.includes("role not allowed"),
      `create admin subaccount message ${createAdminSubaccount.text}`
    )

    console.log("=== merchant-ui: step 17 export csv ===")

    const exportKinds = [
      "dashboard",
      "products",
      "orders",
      "refunds",
      "crm",
      "reviews",
      "campaigns",
      "purchases",
      "contracts",
      "ledger",
      "templates",
      "collab",
      "offline",
      "subaccounts",
      "finance",
      "ledger-book:finance",
      "ledger-account:ledger-acct-finance-expense"
    ] as const
    let exportChecked = 0
    let financeExportRows = 0
    for (const kind of exportKinds) {
      const exportResult = await api<ExportCsvShape>(
        stack,
        "GET",
        `/merchant/ops/export?kind=${encodeURIComponent(kind)}`,
        { token: adminToken }
      )
      expect(exportResult, 200, `export csv ${kind}`)
      const body = exportResult.body
      check(body.kind === kind, `export ${kind} kind ${body.kind}`)
      check(body.filename.length > 0 && body.filename.endsWith(".csv"), `export ${kind} filename ${body.filename}`)
      check(body.content.startsWith("\uFEFF"), `export ${kind} starts with BOM`)
      const withoutBom = body.content.slice(1)
      const headerLine = withoutBom.split("\r\n")[0] ?? ""
      check(headerLine.trim().length > 0, `export ${kind} header non-empty`)
      const hasCrlf = body.content.includes("\r\n")
      if (kind === "finance") {
        financeExportRows = hasCrlf ? body.content.split("\r\n").length - 1 : 0
        check(hasCrlf || headerLine.length > 0, "export finance header-only csv allowed")
      } else {
        check(hasCrlf, `export ${kind} contains CRLF`)
      }
      exportChecked += 1
    }
    check(exportChecked === exportKinds.length, `export kinds checked ${exportChecked}`)

    console.log("=== merchant-ui: step 18 product import ===")

    const productsBefore = await api<ProductsShape>(stack, "GET", "/merchant/products", { token: adminToken })
    expect(productsBefore, 200, "get merchant products before import")
    const productsBeforeCount = productsBefore.body.products.length

    const importTitleA = `验收导入商品A-${suffix}`
    const importTitleB = `验收导入商品B-${suffix}`
    const validCsv = [
      "商品名称,类目,售价,库存,商品卖点",
      `${importTitleA},生鲜食材,12.5,20,新鲜直供`,
      `${importTitleB},月子餐,39,8,营养搭配`
    ].join("\n")
    const importValid = await api<ImportProductsShape>(stack, "POST", "/merchant/ops/products/import", {
      token: adminToken,
      body: { csv: validCsv }
    })
    expect(importValid, 200, "import valid products csv")
    check(importValid.body.createdCount === 2, `import createdCount ${importValid.body.createdCount}`)
    check(importValid.body.errors.length === 0, `import valid errors ${importValid.body.errors.length}`)
    const productsAfter = await api<ProductsShape>(stack, "GET", "/merchant/products", { token: adminToken })
    expect(productsAfter, 200, "get merchant products after import")
    check(
      productsAfter.body.products.length === productsBeforeCount + 2,
      `products count after import ${productsAfter.body.products.length} vs ${productsBeforeCount}`
    )
    const importedA = productsAfter.body.products.find((product) => product.title === importTitleA)
    const importedB = productsAfter.body.products.find((product) => product.title === importTitleB)
    check(importedA?.status === "draft", `imported product A status ${importedA?.status}`)
    check(importedA?.description === "新鲜直供", `imported product A description ${importedA?.description}`)
    check(importedA?.skus.length === 1 && importedA.skus[0]?.priceCents === 1250, "imported product A sku price")
    check(importedB?.status === "draft", `imported product B status ${importedB?.status}`)
    check(importedB?.skus.length === 1 && importedB.skus[0]?.priceCents === 3900, "imported product B sku price")

    const badTitle = `验收坏商品-${suffix}`
    const invalidCsv = [
      "商品名称,类目,售价,库存,商品卖点",
      ",生鲜食材,10,5,缺名称",
      `${badTitle},生鲜食材,-5,5,负价格`
    ].join("\n")
    const importInvalid = await api<ImportProductsShape>(stack, "POST", "/merchant/ops/products/import", {
      token: adminToken,
      body: { csv: invalidCsv }
    })
    expect(importInvalid, 200, "import invalid products csv")
    check(importInvalid.body.createdCount === 0, `invalid import createdCount ${importInvalid.body.createdCount}`)
    check(importInvalid.body.errors.length === 2, `invalid import errors ${importInvalid.body.errors.length}`)
    const errorRow2 = importInvalid.body.errors.find((error) => error.row === 2)
    const errorRow3 = importInvalid.body.errors.find((error) => error.row === 3)
    check(errorRow2 !== undefined && errorRow2.message.length > 0, "invalid import row 2 error present")
    check(errorRow3 !== undefined && errorRow3.message.length > 0, "invalid import row 3 error present")
    check(errorRow2?.message.includes("商品名称") === true, `row 2 error message ${errorRow2?.message}`)
    check(errorRow3?.message.includes("售价") === true, `row 3 error message ${errorRow3?.message}`)
    const productsAfterInvalid = await api<ProductsShape>(stack, "GET", "/merchant/products", {
      token: adminToken
    })
    expect(productsAfterInvalid, 200, "get merchant products after invalid import")
    check(
      productsAfterInvalid.body.products.some((product) => product.title === badTitle) === false,
      "invalid import did not create product"
    )

    console.log("=== merchant-ui: step 19 storefront promos and pricing ===")

    const publicPromos = await api<StorefrontPromosShape>(stack, "GET", "/storefront/promos")
    expect(publicPromos, 200, "get public storefront promos")
    check(publicPromos.body.badges.length === 3, `promo badges ${publicPromos.body.badges.length}`)
    check(
      publicPromos.body.badges.some(
        (badge) => badge.campaignType === "seckill" && badge.label === "限时秒杀 · ¥19.9" && badge.priceCents === 1990
      ),
      "seckill badge present"
    )
    check(
      publicPromos.body.badges.some(
        (badge) => badge.campaignType === "fullreduce" && badge.label === "满 200 减 30，满 100 减 15"
      ),
      "fullreduce badge present"
    )
    check(
      publicPromos.body.badges.some((badge) => badge.campaignType === "groupbuy" && badge.label === "拼团"),
      "groupbuy badge present"
    )
    check(publicPromos.body.coupons.length === 3, `promo coupons ${publicPromos.body.coupons.length}`)
    check(
      publicPromos.body.coupons.every((coupon) => coupon.claimed === false),
      "public promos coupons unclaimed without customer"
    )
    check(publicPromos.body.groupBuys.length === 1, `promo groupBuys ${publicPromos.body.groupBuys.length}`)
    const publicGroupBuy = publicPromos.body.groupBuys.find((offer) => offer.groupBuyId === "demo-groupbuy-1")
    check(publicGroupBuy !== undefined, "demo-groupbuy-1 listed")
    check(publicGroupBuy?.groupSize === 2 && publicGroupBuy?.memberCount === 0, "demo-groupbuy-1 initial members")
    check(publicGroupBuy?.priceCents === 4900 && publicGroupBuy?.status === "open", "demo-groupbuy-1 price and status")

    const storefrontLogin = await api<LoginShape>(stack, "POST", "/storefront/auth/login", {
      body: { username: SEED_CUSTOMER.username, password: SEED_CUSTOMER.password }
    })
    expect(storefrontLogin, 200, "storefront login demo customer")
    const customerToken = storefrontLogin.body.token
    const customerId = storefrontLogin.body.actor.userId
    check(storefrontLogin.body.actor.roles.includes("customer"), "storefront customer role")
    check(storefrontLogin.body.tenant.kind === "platform", "storefront customer platform tenant")

    const mineBefore = await api<StorefrontPromosShape>(stack, "GET", "/storefront/promos/mine", {
      token: customerToken
    })
    expect(mineBefore, 200, "get my promos before claim")
    const coupon6Before = mineBefore.body.coupons.find((coupon) => coupon.campaignId === "demo-campaign-6")
    const coupon1Before = mineBefore.body.coupons.find((coupon) => coupon.campaignId === "demo-campaign-1")
    check(coupon6Before?.claimed === false, "campaign-6 unclaimed before")
    check(coupon1Before?.claimed === false, "campaign-1 unclaimed before")

    const claimCoupon6 = await api<CouponGrantShape>(
      stack,
      "POST",
      "/storefront/promos/coupons/claim",
      { token: customerToken, body: { campaignId: "demo-campaign-6" } }
    )
    expect(claimCoupon6, 200, "claim campaign-6 coupon")
    check(claimCoupon6.body.campaignId === "demo-campaign-6", `claimed campaign id ${claimCoupon6.body.campaignId}`)
    check(claimCoupon6.body.status === "claimed", `claimed coupon status ${claimCoupon6.body.status}`)
    check(claimCoupon6.body.code.startsWith("CP-"), `claimed coupon code ${claimCoupon6.body.code}`)
    const mineAfterClaim6 = await api<StorefrontPromosShape>(stack, "GET", "/storefront/promos/mine", {
      token: customerToken
    })
    expect(mineAfterClaim6, 200, "get my promos after claim")
    check(
      mineAfterClaim6.body.coupons.find((coupon) => coupon.campaignId === "demo-campaign-6")?.claimed === true,
      "campaign-6 claimed visible in mine"
    )
    const duplicateClaim = await api(
      stack,
      "POST",
      "/storefront/promos/coupons/claim",
      { token: customerToken, body: { campaignId: "demo-campaign-6" } }
    )
    expectErrorCode(duplicateClaim, 422, "coupon_already_claimed", "duplicate coupon claim rejected")

    const claimCoupon1 = await api<CouponGrantShape>(
      stack,
      "POST",
      "/storefront/promos/coupons/claim",
      { token: customerToken, body: { campaignId: "demo-campaign-1" } }
    )
    expect(claimCoupon1, 200, "claim campaign-1 coupon")
    check(claimCoupon1.body.campaignId === "demo-campaign-1", "claimed campaign-1 id")
    const mineAfterClaim1 = await api<StorefrontPromosShape>(stack, "GET", "/storefront/promos/mine", {
      token: customerToken
    })
    expect(mineAfterClaim1, 200, "get my promos after second claim")
    check(
      mineAfterClaim1.body.coupons.find((coupon) => coupon.campaignId === "demo-campaign-1")?.claimed === true,
      "campaign-1 claimed visible in mine"
    )
    check(
      mineAfterClaim1.body.coupons.find((coupon) => coupon.campaignId === "demo-campaign-6")?.claimed === true,
      "campaign-6 still claimed in mine"
    )

    const registerCustomer = async (
      email: string,
      name: string
    ): Promise<{ readonly userId: string; readonly token: string }> => {
      const password = "Abcd1234"
      const registerResult = await api<ActorShape>(stack, "POST", "/storefront/auth/register", {
        body: { email, name, password }
      })
      expectOkCounted(registerResult, `register storefront customer ${email}`)
      check(registerResult.body.roles.includes("customer"), `registered customer ${email} role`)
      const loginResult = await api<LoginShape>(stack, "POST", "/storefront/auth/login", {
        body: { username: email, password }
      })
      expect(loginResult, 200, `storefront login ${email}`)
      return { userId: loginResult.body.actor.userId, token: loginResult.body.token }
    }

    const customerB = await registerCustomer(`merchant-ui-b-${suffix}@acceptance.test`, "验收客户乙")
    const customerBToken = customerB.token
    check(customerB.userId !== customerId, "second customer distinct")

    const createAddress = async (token: string, label: string): Promise<string> => {
      const addressResult = await api<AddressShape>(stack, "POST", "/storefront/addresses", {
        token,
        body: {
          recipientName: label,
          phone: "13800000088",
          province: "广东省",
          city: "中山市",
          district: "火炬开发区",
          detail: `验收地址-${label}`,
          isDefault: true
        }
      })
      expectOkCounted(addressResult, `create address ${label}`)
      check(addressResult.body.id.length > 0, `address id ${label}`)
      return addressResult.body.id
    }

    const customerAddressId = await createAddress(customerToken, "验收客户甲")
    const customerBAddressId = await createAddress(customerBToken, "验收客户乙")

    const joinFirst = await api<GroupBuyJoinShape>(
      stack,
      "POST",
      "/storefront/promos/group-buys/join",
      { token: customerToken, body: { groupBuyId: "demo-groupbuy-1" } }
    )
    expect(joinFirst, 200, "first customer join group buy")
    check(joinFirst.body.groupBuyId === "demo-groupbuy-1", "first join groupBuyId")
    check(joinFirst.body.memberCount === 1, `first join memberCount ${joinFirst.body.memberCount}`)
    check(joinFirst.body.requiredCount === 2, `first join requiredCount ${joinFirst.body.requiredCount}`)
    check(joinFirst.body.status === "open", `first join status ${joinFirst.body.status}`)

    const duplicateJoin = await api(
      stack,
      "POST",
      "/storefront/promos/group-buys/join",
      { token: customerToken, body: { groupBuyId: "demo-groupbuy-1" } }
    )
    expectErrorCode(duplicateJoin, 422, "already_joined", "duplicate group buy join rejected")

    const joinSecond = await api<GroupBuyJoinShape>(
      stack,
      "POST",
      "/storefront/promos/group-buys/join",
      { token: customerBToken, body: { groupBuyId: "demo-groupbuy-1" } }
    )
    expect(joinSecond, 200, "second customer join group buy")
    check(joinSecond.body.memberCount === 2, `second join memberCount ${joinSecond.body.memberCount}`)
    check(joinSecond.body.requiredCount === 2, `second join requiredCount ${joinSecond.body.requiredCount}`)
    check(joinSecond.body.status === "formed", `second join status ${joinSecond.body.status}`)
    const promosAfterFormed = await api<StorefrontPromosShape>(stack, "GET", "/storefront/promos")
    expect(promosAfterFormed, 200, "get promos after group buy formed")
    check(
      promosAfterFormed.body.groupBuys.some((offer) => offer.groupBuyId === "demo-groupbuy-1") === false,
      "formed group buy no longer open"
    )

    const addCartItem = async (token: string, skuId: string, qty: number): Promise<StorefrontCartShape> => {
      const result = await api<StorefrontCartShape>(stack, "POST", "/storefront/cart/items", {
        token,
        body: { skuId, qty }
      })
      expect(result, 200, `add cart item ${skuId} x${qty}`)
      return result.body
    }

    const getCart = async (token: string): Promise<StorefrontCartShape> => {
      const result = await api<StorefrontCartShape>(stack, "GET", "/storefront/cart", { token })
      expect(result, 200, "get storefront cart")
      return result.body
    }

    const checkout = async (
      token: string,
      addressId: string,
      idempotencyKey: string
    ): Promise<CheckoutResultShape> => {
      const result = await api<CheckoutResultShape>(stack, "POST", "/storefront/checkout", {
        token,
        body: { idempotencyKey, addressId, coupons: [] }
      })
      expect(result, 200, `storefront checkout ${idempotencyKey}`)
      return result.body
    }

    await addCartItem(customerBToken, "demo-sku-002a", 2)
    const seckillCart = await getCart(customerBToken)
    check(seckillCart.groups.length === 1, `seckill cart groups ${seckillCart.groups.length}`)
    const seckillGroup = seckillCart.groups[0]
    check(seckillGroup?.tenantId === tenantId, `seckill cart tenant ${seckillGroup?.tenantId}`)
    const seckillLine = seckillGroup?.items.find((item) => item.skuId === "demo-sku-002a")
    check(seckillLine?.unitPriceCents === 1990, `seckill cart unit price ${seckillLine?.unitPriceCents}`)
    check(seckillLine?.lineTotalCents === 3980, `seckill cart line total ${seckillLine?.lineTotalCents}`)
    check(seckillGroup?.subtotalCents === 3980, `seckill cart subtotal ${seckillGroup?.subtotalCents}`)
    const seckillCheckout = await checkout(customerBToken, customerBAddressId, `seckill-${suffix}`)
    check(seckillCheckout.orders.length === 1, `seckill orders ${seckillCheckout.orders.length}`)
    const seckillOrderView = seckillCheckout.orders[0]
    const seckillOrder = seckillOrderView?.order
    check(seckillOrder?.tenantId === tenantId, `seckill order tenant ${seckillOrder?.tenantId}`)
    check(seckillOrder?.status === "pending_payment", `seckill order status ${seckillOrder?.status}`)
    check(seckillOrder?.subtotalCents === 3980, `seckill order subtotal ${seckillOrder?.subtotalCents}`)
    check(seckillOrder?.discountCents === 0, `seckill order discount ${seckillOrder?.discountCents}`)
    check(seckillOrder?.payableCents === 3980, `seckill order payable ${seckillOrder?.payableCents}`)
    check(seckillOrder?.couponCode === null, `seckill order couponCode ${String(seckillOrder?.couponCode)}`)
    const seckillOrderItem = seckillOrderView?.items.find((item) => item.skuId === "demo-sku-002a")
    check(seckillOrderItem?.unitPriceCents === 1990, `seckill order item unit price ${seckillOrderItem?.unitPriceCents}`)
    check(seckillOrderItem?.qty === 2, `seckill order item qty ${seckillOrderItem?.qty}`)

    await addCartItem(customerBToken, "demo-sku-001a", 2)
    const fullreduceCheckout = await checkout(customerBToken, customerBAddressId, `fullreduce-${suffix}`)
    check(fullreduceCheckout.orders.length === 1, `fullreduce orders ${fullreduceCheckout.orders.length}`)
    const fullreduceOrder = fullreduceCheckout.orders[0]?.order
    check(fullreduceOrder?.subtotalCents === 25600, `fullreduce subtotal ${fullreduceOrder?.subtotalCents}`)
    check(fullreduceOrder?.discountCents === 3000, `fullreduce discount ${fullreduceOrder?.discountCents}`)
    check(fullreduceOrder?.payableCents === 22600, `fullreduce payable ${fullreduceOrder?.payableCents}`)
    check(fullreduceOrder?.couponCode === null, `fullreduce couponCode ${String(fullreduceOrder?.couponCode)}`)

    await addCartItem(customerToken, "demo-sku-003a", 2)
    const couponCheckout = await checkout(customerToken, customerAddressId, `coupon-${suffix}`)
    check(couponCheckout.orders.length === 1, `coupon orders ${couponCheckout.orders.length}`)
    const couponOrder = couponCheckout.orders[0]?.order
    check(couponOrder?.subtotalCents === 9800, `coupon subtotal ${couponOrder?.subtotalCents}`)
    check(couponOrder?.discountCents === 500, `coupon discount ${couponOrder?.discountCents}`)
    check(couponOrder?.payableCents === 9300, `coupon payable ${couponOrder?.payableCents}`)
    check(couponOrder?.couponCode !== null && couponOrder?.couponCode !== undefined, "coupon grant code applied")
    check(couponOrder?.couponCode?.startsWith("CP-") === true, `coupon code ${String(couponOrder?.couponCode)}`)

    await addCartItem(customerBToken, "demo-sku-003b", 1)
    const groupBuyCheckout = await checkout(customerBToken, customerBAddressId, `groupbuy-${suffix}`)
    check(groupBuyCheckout.orders.length === 1, `groupbuy price orders ${groupBuyCheckout.orders.length}`)
    const groupBuyOrderView = groupBuyCheckout.orders[0]
    const groupBuyOrder = groupBuyOrderView?.order
    check(groupBuyOrder?.subtotalCents === 8900, `groupbuy price subtotal ${groupBuyOrder?.subtotalCents}`)
    check(groupBuyOrder?.discountCents === 0, `groupbuy price discount ${groupBuyOrder?.discountCents}`)
    check(groupBuyOrder?.payableCents === 8900, `groupbuy price payable ${groupBuyOrder?.payableCents}`)
    const groupBuyOrderItem = groupBuyOrderView?.items.find((item) => item.skuId === "demo-sku-003b")
    check(groupBuyOrderItem?.unitPriceCents === 8900, `groupbuy price item unit ${groupBuyOrderItem?.unitPriceCents}`)

    const result = {
      demoAccountsLogin: demoAccounts.length,
      disabledLoginStatus: disabledLogin.status,
      legacyAccountsLogin: {
        merchantAdmin: legacyMerchant.actor.roles[0] ?? null,
        customer: legacyCustomer.actor.roles[0] ?? null,
        platformAdmin: legacyAdmin.actor.roles[0] ?? null
      },
      rbacDenied: {
        orderCreateSubaccount: orderDenied.status,
        goodsCreateContract: goodsDenied.status,
        supportApproveRefund: supportDenied.status,
        financeCreateCampaign: financeDenied.status
      },
      adminDomainGets: adminDomainPaths.length,
      dashboardMetrics: dashboard.metrics.map((metric) => ({ label: metric.label, value: metric.value })),
      dashboardTrend: dashboard.trend.length,
      dashboardTodos: dashboard.todos.length,
      dashboardHotProducts: dashboard.hotProducts.length,
      todoToggled: persistedTodo?.done === true,
      myProfileUpdated: myAfterProfile.body.profile.phone === updatedPhone,
      myRequestWithdrawn: withdrawn?.status === "已撤回",
      myExpenseCreated: createdExpense !== undefined,
      completenessReminded: remindedPersisted?.lastRemindedAtMs !== null,
      crmFollowupCreated: followupResult.body.followups.length >= 3,
      crmCouponSent: couponSendResult.body.followups.some((followup) => followup.kind === "发券"),
      reviewReplied: repliedPersisted?.status === "replied",
      reviewSettingsUpdated: reviewsAfter.body.settings.autoReply === true,
      campaignSummaryGmvCents: campaigns.summaryGmvCents,
      campaignActiveCounts: campaigns.activeCounts,
      campaignLifecycle: endedPersisted?.status === "ended",
      purchaseCreated: createdPurchase !== undefined,
      purchaseWithoutContractStatus: rejectedPurchase.status,
      purchaseStatusFlow: completedPurchase?.status === "已完成",
      contractQuotaInitial: contractsResult.body.quota,
      contractQuotaReleased: rejectAction.body.quota,
      contractQuotaActive: signContract.body.quota,
      contractRemindWorked: remindedContract?.events.some((event) => event.action === "催办") === true,
      contractIllegalTransitionRejected: illegalSignActive.status === 422,
      ledgerDocCreated: createdDoc !== undefined,
      ledgerDocStatusUpdated: updatedDoc?.status === "已完成",
      ledgerPeriodAdvanced: archivedPeriod?.status === "已归档",
      templateLifecycle: {
        version: updateTemplate.body.version,
        toggled: toggleTemplate.body.enabled,
        duplicated: duplicateTemplate.body.id !== templateId,
        versions: versionsResult.body.versions.length
      },
      collabAdvanced: persistedCollab?.status === "已闭环",
      chatMessageSent: messagesResult.body.messages.some((message) => message.content === chatContent),
      offlineApproved: approvedRecord?.status === "已通过",
      offlineRejected: rejectedRecord?.status === "已驳回",
      offlineIllegalReviewStatus: illegalReview.status,
      subaccountsSeeded: subaccountsResult.body.subaccounts.length,
      subaccountLifecycle: resetSubLogin.actor.userId === newSub?.userId,
      disabledSubaccountLoginStatus: disabledSubLogin.status,
      primaryAdminImmutable: primaryToggle.status === 422 && primaryReset.status === 422,
      adminSubaccountCreateStatus: createAdminSubaccount.status,
      exportKinds: exportKinds.length,
      exportChecked,
      financeExportRows,
      importCreatedCount: importValid.body.createdCount,
      importErrorCount: importInvalid.body.errors.length,
      promoBadges: publicPromos.body.badges.length,
      promoCoupons: publicPromos.body.coupons.length,
      promoGroupBuys: publicPromos.body.groupBuys.length,
      couponClaimed: claimCoupon6.body.status === "claimed",
      couponDuplicateStatus: duplicateClaim.status,
      groupBuyFormed: joinSecond.body.status === "formed",
      groupBuyDuplicateStatus: duplicateJoin.status,
      seckillOrder: {
        subtotalCents: seckillOrder?.subtotalCents ?? null,
        discountCents: seckillOrder?.discountCents ?? null,
        payableCents: seckillOrder?.payableCents ?? null,
        unitPriceCents: seckillOrderItem?.unitPriceCents ?? null
      },
      fullreduceOrder: {
        subtotalCents: fullreduceOrder?.subtotalCents ?? null,
        discountCents: fullreduceOrder?.discountCents ?? null,
        payableCents: fullreduceOrder?.payableCents ?? null
      },
      couponOrder: {
        subtotalCents: couponOrder?.subtotalCents ?? null,
        discountCents: couponOrder?.discountCents ?? null,
        payableCents: couponOrder?.payableCents ?? null,
        couponCode: couponOrder?.couponCode ?? null
      },
      groupBuyOrder: {
        subtotalCents: groupBuyOrder?.subtotalCents ?? null,
        discountCents: groupBuyOrder?.discountCents ?? null,
        payableCents: groupBuyOrder?.payableCents ?? null,
        unitPriceCents: groupBuyOrderItem?.unitPriceCents ?? null
      },
      checks
    }
    console.log(JSON.stringify(result, null, 2))
    await archiveResult("merchant-ui", result)
  } finally {
    await stack.stop()
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exitCode = 1
})
