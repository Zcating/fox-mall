import { DEFAULT_CONFIG, nextSettlementDate } from "../../packages/effect-ts/src/domain/config.ts"
import {
  SEED_ADMIN,
  api,
  archiveResult,
  assertCondition,
  expectOk,
  expectStatus,
  login,
  pollUntil,
  startStack,
  uniqueSuffix,
  type Stack
} from "./support/harness.ts"

interface ProvisionResult {
  readonly tenant: { readonly id: string; readonly slug: string }
}

interface WarehouseShape {
  readonly id: string
}

interface SkuShape {
  readonly id: string
  readonly code: string
}

interface ProductWithSkusShape {
  readonly id: string
  readonly skus: ReadonlyArray<SkuShape>
}

interface InventoryLevelShape {
  readonly skuId: string
  readonly warehouseId: string
  readonly onHand: number
  readonly reserved: number
  readonly available: number
}

interface InventoryLevelsShape {
  readonly levels: ReadonlyArray<InventoryLevelShape>
}

interface ActorShape {
  readonly userId: string
}

interface CartViewShape {
  readonly cart: { readonly id: string }
  readonly subtotalCents: number
}

interface OrderShape {
  readonly id: string
  readonly status: string
  readonly subtotalCents: number
  readonly discountCents: number
  readonly payableCents: number
  readonly paidCents: number
  readonly commissionCents: number
  readonly refundedCents: number
  readonly refundedCommissionCents: number
  readonly couponCode: string | null
  readonly createdAtMs: number
  readonly paidAtMs: number | null
}

interface PaymentShape {
  readonly id: string
  readonly status: string
  readonly amountCents: number
}

interface OrderViewShape {
  readonly order: OrderShape
  readonly payment: { readonly id: string; readonly status: string } | null
  readonly shipment: { readonly id: string; readonly status: string } | null
  readonly refunds: ReadonlyArray<{ readonly id: string; readonly amountCents: number; readonly status: string }>
}

interface RefundPolicyShape {
  readonly allowPartialRefund: boolean
  readonly restockOnFullRefund: boolean
  readonly restockOnPartialRefund: boolean
  readonly fulfillmentTimeoutSeconds: number
  readonly paymentTimeoutSeconds: number
}

interface CouponRuleShape {
  readonly code: string
  readonly minSubtotalCents: number
  readonly discountCents: number
  readonly validUntilMs: number
}

interface CouponRulesShape {
  readonly enabled: boolean
  readonly coupons: ReadonlyArray<CouponRuleShape>
}

interface EffectiveConfigShape {
  readonly commissionBps: number
  readonly settlementCycle: string
  readonly refundPolicy: RefundPolicyShape
  readonly couponRules: CouponRulesShape
}

interface ConfigViewShape {
  readonly defaults: ReadonlyArray<{ readonly key: string; readonly value: unknown }>
  readonly overrides: ReadonlyArray<{ readonly key: string; readonly value: unknown }>
  readonly effective: EffectiveConfigShape
}

interface ConfigUpdateShape {
  readonly overrides: ReadonlyArray<{ readonly key: string; readonly value: unknown }>
  readonly effective: EffectiveConfigShape
}

interface SettingEntryShape {
  readonly key: string
  readonly value: unknown
}

interface RefundResultShape {
  readonly refund: { readonly id: string; readonly amountCents: number; readonly status: string }
  readonly order: OrderShape
}

interface LedgerTransactionShape {
  readonly id: string
  readonly kind: string
  readonly orderId: string
  readonly refundId: string | null
  readonly amountCents: number
}

interface LedgerEntryShape {
  readonly transactionId: string
  readonly account: string
  readonly direction: string
  readonly amountCents: number
}

interface ExportBundleShape {
  readonly tenantId: string
  readonly orders: ReadonlyArray<OrderShape>
  readonly payments: ReadonlyArray<PaymentShape>
  readonly ledgerTransactions: ReadonlyArray<LedgerTransactionShape>
  readonly ledgerEntries: ReadonlyArray<LedgerEntryShape>
}

interface ReconciliationRunShape {
  readonly id: string
  readonly tenantId: string
  readonly businessDate: string
  readonly channelNetCents: number
  readonly ledgerNetCents: number
  readonly ordersNetCents: number
  readonly exceptionCount: number
  readonly status: string
}

interface ReconciliationDetailShape {
  readonly run: ReconciliationRunShape
  readonly exceptions: ReadonlyArray<{ readonly id: string }>
  readonly settlement: {
    readonly settlementCycle: string
    readonly businessDate: string
    readonly nextSettlementDate: string
    readonly merchantNetCents: number
    readonly commissionCents: number
    readonly refundCents: number
  }
}

const utcDate = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

const expectClientError = (
  result: { readonly status: number; readonly text: string },
  label: string,
  expectedFragment: string
): number => {
  if (!result.text.includes(expectedFragment)) {
    throw new Error(`${label}: rejection body missing "${expectedFragment}": ${result.status}: ${result.text}`)
  }
  if (result.status >= 400 && result.status < 500) return result.status
  throw new Error(`${label}: expected HTTP 4xx got ${result.status}: ${result.text}`)
}

const main = async (): Promise<void> => {
  const stack: Stack = await startStack()
  try {
    const platformLogin = await login(stack, SEED_ADMIN.username, SEED_ADMIN.password)
    const platformToken = platformLogin.token
    const suffix = uniqueSuffix()
    const slug = `config-${suffix}`
    const adminEmail = `admin-${suffix}@config.test`
    const adminPassword = "config-admin-pass"

    const provisionResult = await api<ProvisionResult>(stack, "POST", "/platform/tenants", {
      token: platformToken,
      body: {
        slug,
        name: `Config Merchant ${suffix}`,
        adminEmail,
        adminName: "Config Admin",
        adminPassword,
        idempotencyKey: `prov-${suffix}`
      }
    })
    expectOk(provisionResult, "provision merchant")
    const tenant = provisionResult.body.tenant
    const merchantLogin = await login(stack, adminEmail, adminPassword)
    const merchantToken = merchantLogin.token

    const warehouseResult = await api<WarehouseShape>(stack, "POST", "/merchant/warehouses", {
      token: merchantToken,
      body: { code: `WH-${suffix}`, name: "Config Warehouse" }
    })
    expectOk(warehouseResult, "create warehouse")
    const warehouseId = warehouseResult.body.id

    const productResult = await api<ProductWithSkusShape>(stack, "POST", "/merchant/products", {
      token: merchantToken,
      body: {
        title: "Config Widget",
        description: "widget",
        categoryId: "cat-general-default",
        idempotencyKey: `prod-${suffix}`
      }
    })
    expectOk(productResult, "create product")
    const productId = productResult.body.id
    const skuResult = await api<ProductWithSkusShape>(stack, "POST", `/merchant/products/${productId}/skus`, {
      token: merchantToken,
      body: { code: `SKU-${suffix}`, name: "Config Widget", priceCents: 10000, currency: "CNY" }
    })
    expectOk(skuResult, "add sku")
    const sku = skuResult.body.skus.find((candidate) => candidate.code === `SKU-${suffix}`)
    assertCondition(sku !== undefined, "sku returned after add")
    const skuId = sku.id
    const submitResult = await api<ProductWithSkusShape>(stack, "POST", `/merchant/products/${productId}/submit`, {
      token: merchantToken
    })
    expectOk(submitResult, "submit product")
    const reviewResult = await api<ProductWithSkusShape>(stack, "POST", `/platform/products/${productId}/review`, {
      token: platformToken,
      body: { decision: "approved", note: "ok" }
    })
    expectOk(reviewResult, "approve product")
    const receiveResult = await api<InventoryLevelShape>(stack, "POST", "/merchant/inventory/receive", {
      token: merchantToken,
      body: { skuId, warehouseId, quantity: 20, idempotencyKey: `recv-${suffix}` }
    })
    expectOk(receiveResult, "receive stock")
    assertCondition(receiveResult.body.onHand === 20, "initial onHand 20")

    const customerEmail = `cust-${suffix}@config.test`
    const customerPassword = "customer-pass"
    const registerResult = await api<ActorShape>(stack, "POST", "/auth/register-customer", {
      headers: { "x-tenant": slug },
      body: { email: customerEmail, name: "Config Customer", password: customerPassword }
    })
    expectOk(registerResult, "register customer")
    const customerLogin = await login(stack, customerEmail, customerPassword)
    const customerToken = customerLogin.token

    const merchantConfig = async (): Promise<ConfigViewShape> => {
      const result = await api<ConfigViewShape>(stack, "GET", "/merchant/config", { token: merchantToken })
      expectStatus(result, 200, "get merchant config")
      return result.body
    }

    const platformConfig = async (): Promise<ConfigViewShape> => {
      const result = await api<ConfigViewShape>(
        stack,
        "GET",
        `/platform/config?tenantId=${encodeURIComponent(tenant.id)}`,
        { token: platformToken }
      )
      expectStatus(result, 200, "get platform config view")
      return result.body
    }

    const getLevel = async (): Promise<InventoryLevelShape> => {
      const result = await api<InventoryLevelsShape>(stack, "GET", "/merchant/inventory", { token: merchantToken })
      expectStatus(result, 200, "list inventory")
      const level = result.body.levels.find(
        (candidate) => candidate.skuId === skuId && candidate.warehouseId === warehouseId
      )
      assertCondition(level !== undefined, "inventory level exists")
      return level
    }

    let sequence = 0

    const checkoutOrder = async (couponCode: string | null): Promise<OrderShape> => {
      sequence += 1
      const cartResult = await api<CartViewShape>(stack, "GET", "/carts/current", { token: customerToken })
      expectStatus(cartResult, 200, "get current cart")
      const cartId = cartResult.body.cart.id
      const addResult = await api<CartViewShape>(stack, "POST", `/carts/${cartId}/items`, {
        token: customerToken,
        body: { skuId, qty: 1 }
      })
      expectStatus(addResult, 200, "add cart item")
      const checkoutResult = await api<OrderShape>(stack, "POST", `/carts/${cartId}/checkout`, {
        token: customerToken,
        body: { idempotencyKey: `chk-${suffix}-${sequence}`, couponCode }
      })
      expectStatus(checkoutResult, 200, `checkout coupon=${couponCode ?? "none"}`)
      return checkoutResult.body
    }

    const placeOrderAndCapture = async (): Promise<OrderViewShape> => {
      const order = await checkoutOrder(null)
      const payResult = await api<PaymentShape>(stack, "POST", `/orders/${order.id}/pay`, {
        token: customerToken,
        body: { idempotencyKey: `pay-${suffix}-${order.id}` }
      })
      expectStatus(payResult, 200, "pay order")
      const confirmResult = await api<{ readonly payment: PaymentShape }>(
        stack,
        "POST",
        `/mock-payments/${payResult.body.id}/confirm`,
        { token: customerToken }
      )
      expectStatus(confirmResult, 200, "confirm mock payment")
      assertCondition(confirmResult.body.payment.status === "captured", "payment captured")
      return pollUntil(
        async () => {
          const viewResult = await api<OrderViewShape>(stack, "GET", `/orders/${order.id}`, {
            token: customerToken
          })
          if (viewResult.status !== 200) return undefined
          return viewResult.body
        },
        (view) => view.order.status === "fulfilling" && view.shipment !== null && view.payment?.status === "captured",
        { timeoutMs: 15_000, intervalMs: 100, label: `order ${order.id} captured fulfilling` }
      )
    }

    const fetchExport = async (): Promise<ExportBundleShape> => {
      const toMs = Date.now() + 86_400_000
      const result = await api<ExportBundleShape>(stack, "GET", `/merchant/export?from=0&to=${toMs}`, {
        token: merchantToken
      })
      expectStatus(result, 200, "merchant export")
      return result.body
    }

    console.log("=== config-behavior: commission precedence and validation ===")
    const baseline = await merchantConfig()
    assertCondition(baseline.effective.commissionBps === 500, `default commissionBps ${baseline.effective.commissionBps} expected 500`)
    const defaultCommissionBps = baseline.effective.commissionBps

    const platformSetCommission = await api<SettingEntryShape>(stack, "PUT", "/platform/config/commission_bps", {
      token: platformToken,
      body: { value: 800 }
    })
    expectStatus(platformSetCommission, 200, "platform set commission_bps 800")
    const platformView800 = await platformConfig()
    assertCondition(platformView800.effective.commissionBps === 800, `platform effective commissionBps ${platformView800.effective.commissionBps} expected 800`)

    const order1View = await placeOrderAndCapture()
    const order1 = order1View.order
    assertCondition(order1.commissionCents === 800, `order1 commissionCents ${order1.commissionCents} expected 800`)
    assertCondition(order1.paidCents === 10000, `order1 paidCents ${order1.paidCents} expected 10000`)
    assertCondition(order1.payableCents === 10000, `order1 payableCents ${order1.payableCents} expected 10000`)

    const merchantSetCommission = await api<ConfigUpdateShape>(stack, "PUT", "/merchant/config/commission_bps", {
      token: merchantToken,
      body: { value: 1200 }
    })
    expectStatus(merchantSetCommission, 200, "merchant set commission_bps 1200")
    assertCondition(merchantSetCommission.body.effective.commissionBps === 1200, `merchant override commissionBps ${merchantSetCommission.body.effective.commissionBps} expected 1200`)
    const afterMerchantOverride = await merchantConfig()
    assertCondition(afterMerchantOverride.effective.commissionBps === 1200, "merchant config reflects override 1200")

    const order2View = await placeOrderAndCapture()
    const order2 = order2View.order
    assertCondition(order2.commissionCents === 1200, `order2 commissionCents ${order2.commissionCents} expected 1200`)
    assertCondition(order2.paidCents === 10000, `order2 paidCents ${order2.paidCents} expected 10000`)

    const deleteCommission = await api<ConfigUpdateShape>(stack, "DELETE", "/merchant/config/commission_bps", {
      token: merchantToken
    })
    expectStatus(deleteCommission, 200, "delete merchant commission override")
    assertCondition(deleteCommission.body.effective.commissionBps === 800, `effective commissionBps after clear ${deleteCommission.body.effective.commissionBps} expected 800`)

    const order3View = await placeOrderAndCapture()
    const order3 = order3View.order
    assertCondition(order3.commissionCents === 800, `order3 commissionCents ${order3.commissionCents} expected 800`)

    const invalidCommission = await api<unknown>(stack, "PUT", "/merchant/config/commission_bps", {
      token: merchantToken,
      body: { value: 20000 }
    })
    const invalidCommissionStatus = expectClientError(invalidCommission, "invalid commission_bps rejected", "invalid setting commission_bps")
    const afterInvalid = await merchantConfig()
    assertCondition(afterInvalid.effective.commissionBps === 800, "effective commission unchanged after invalid value")

    console.log("=== config-behavior: refund policy toggles partial refunds and restocking ===")
    const policyBefore = (await merchantConfig()).effective.refundPolicy
    assertCondition(policyBefore.allowPartialRefund, "default partial refund allowed")
    assertCondition(policyBefore.restockOnFullRefund, "default restock on full refund true")
    const restrictedPolicy: RefundPolicyShape = {
      allowPartialRefund: false,
      restockOnFullRefund: false,
      restockOnPartialRefund: false,
      fulfillmentTimeoutSeconds: 86400,
      paymentTimeoutSeconds: 1800
    }
    const setPolicy = await api<ConfigUpdateShape>(stack, "PUT", "/merchant/config/refund_policy", {
      token: merchantToken,
      body: { value: restrictedPolicy }
    })
    expectStatus(setPolicy, 200, "set restricted refund policy")
    const afterPolicy = await merchantConfig()
    assertCondition(afterPolicy.effective.refundPolicy.allowPartialRefund === false, "effective allowPartialRefund false")
    assertCondition(afterPolicy.effective.refundPolicy.restockOnFullRefund === false, "effective restockOnFullRefund false")

    const levelBeforeRefund = await getLevel()
    const partialRejected = await api<unknown>(stack, "POST", `/merchant/orders/${order1.id}/refund`, {
      token: merchantToken,
      body: { reason: "partial", amountCents: 1000, idempotencyKey: `partial-${suffix}` }
    })
    const partialRejectedStatus = expectClientError(partialRejected, "partial refund rejected when disabled", "partial_refund_disabled")
    const viewAfterRejected = await api<OrderViewShape>(stack, "GET", `/orders/${order1.id}`, {
      token: customerToken
    })
    expectStatus(viewAfterRejected, 200, "get order1 after rejected partial")
    assertCondition(viewAfterRejected.body.refunds.length === 0, "no refund persisted for rejected partial")
    assertCondition(viewAfterRejected.body.order.refundedCents === 0, "order1 refundedCents stays 0 after rejected partial")

    const fullRefund = await api<RefundResultShape>(stack, "POST", `/merchant/orders/${order1.id}/refund`, {
      token: merchantToken,
      body: { reason: "full", amountCents: null, idempotencyKey: `full-${suffix}` }
    })
    expectStatus(fullRefund, 200, "full refund order1")
    assertCondition(fullRefund.body.refund.status === "succeeded", "full refund succeeded")
    assertCondition(fullRefund.body.refund.amountCents === 10000, `full refund amount ${fullRefund.body.refund.amountCents} expected 10000`)
    assertCondition(fullRefund.body.order.status === "refunded", `order1 status ${fullRefund.body.order.status} expected refunded`)
    assertCondition(fullRefund.body.order.refundedCents === 10000, "order1 refundedCents 10000")
    const levelAfterRefund = await getLevel()
    assertCondition(levelAfterRefund.onHand === levelBeforeRefund.onHand, `restock disabled: onHand ${levelAfterRefund.onHand} != ${levelBeforeRefund.onHand}`)
    assertCondition(levelAfterRefund.available === levelBeforeRefund.available, `restock disabled: available ${levelAfterRefund.available} != ${levelBeforeRefund.available}`)
    const restockDisabled = levelAfterRefund.onHand === levelBeforeRefund.onHand

    console.log("=== config-behavior: settlement cycle changes preview dates ===")
    const datesToCheck = [
      utcDate(order1.createdAtMs),
      utcDate(order2.createdAtMs),
      utcDate(order3.createdAtMs),
      utcDate(order1.paidAtMs ?? order1.createdAtMs),
      utcDate(order2.paidAtMs ?? order2.createdAtMs),
      utcDate(order3.paidAtMs ?? order3.createdAtMs),
      utcDate(Date.now())
    ]
    const businessDate = utcDate(order2.createdAtMs)
    if (datesToCheck.some((date) => date !== businessDate)) {
      throw new Error(`config scenario crossed UTC day boundary: ${JSON.stringify(datesToCheck)}`)
    }

    const exportBeforeSettlement = await fetchExport()
    assertCondition(exportBeforeSettlement.orders.length === 3, `export orders ${exportBeforeSettlement.orders.length} expected 3`)
    assertCondition(exportBeforeSettlement.payments.length === 3, `export payments ${exportBeforeSettlement.payments.length} expected 3`)
    const orderCommissionExpectations = [
      { orderId: order1.id, commissionCents: 800, receivableCents: 9200, ledgerNetCents: 0 },
      { orderId: order2.id, commissionCents: 1200, receivableCents: 8800, ledgerNetCents: 10000 },
      { orderId: order3.id, commissionCents: 800, receivableCents: 9200, ledgerNetCents: 10000 }
    ]
    for (const expectation of orderCommissionExpectations) {
      const paymentTxn = exportBeforeSettlement.ledgerTransactions.find(
        (transaction) => transaction.orderId === expectation.orderId && transaction.kind === "payment"
      )
      assertCondition(paymentTxn !== undefined, `payment ledger transaction for order ${expectation.orderId}`)
      if (paymentTxn === undefined) continue
      const entries = exportBeforeSettlement.ledgerEntries.filter((entry) => entry.transactionId === paymentTxn.id)
      const debitTotal = entries
        .filter((entry) => entry.direction === "debit")
        .reduce((total, entry) => total + entry.amountCents, 0)
      const creditTotal = entries
        .filter((entry) => entry.direction === "credit")
        .reduce((total, entry) => total + entry.amountCents, 0)
      assertCondition(debitTotal === 10000 && creditTotal === 10000, `payment txn for ${expectation.orderId} balanced 10000`)
      const commissionCredit = entries
        .filter((entry) => entry.account === "platform_commission" && entry.direction === "credit")
        .reduce((total, entry) => total + entry.amountCents, 0)
      const receivableCredit = entries
        .filter((entry) => entry.account === "merchant_receivable" && entry.direction === "credit")
        .reduce((total, entry) => total + entry.amountCents, 0)
      assertCondition(commissionCredit === expectation.commissionCents, `order ${expectation.orderId} commission credit ${commissionCredit} expected ${expectation.commissionCents}`)
      assertCondition(receivableCredit === expectation.receivableCents, `order ${expectation.orderId} receivable credit ${receivableCredit} expected ${expectation.receivableCents}`)
      const ledgerNet = exportBeforeSettlement.ledgerTransactions
        .filter((transaction) => transaction.orderId === expectation.orderId)
        .reduce((total, transaction) => total + (transaction.kind === "payment" ? transaction.amountCents : -transaction.amountCents), 0)
      assertCondition(ledgerNet === expectation.ledgerNetCents, `order ${expectation.orderId} ledger net ${ledgerNet} expected ${expectation.ledgerNetCents}`)
    }
    const exportedOrder1 = exportBeforeSettlement.orders.find((order) => order.id === order1.id)
    assertCondition(exportedOrder1 !== undefined, "order1 in export")
    if (exportedOrder1 !== undefined) {
      assertCondition(exportedOrder1.commissionCents === 800, `exported order1 commissionCents ${exportedOrder1.commissionCents}`)
      assertCondition(exportedOrder1.refundedCommissionCents === 800, `exported order1 refundedCommissionCents ${exportedOrder1.refundedCommissionCents}`)
    }

    const runResult = await api<{ readonly runs: ReadonlyArray<ReconciliationRunShape> }>(
      stack,
      "POST",
      "/platform/reconciliation/run",
      { token: platformToken, body: { date: businessDate } }
    )
    expectStatus(runResult, 200, "run reconciliation")
    const run = runResult.body.runs.find((candidate) => candidate.tenantId === tenant.id)
    assertCondition(run !== undefined, "reconciliation run for merchant")
    assertCondition(run.status === "matched", `reconciliation status ${run.status} expected matched`)
    assertCondition(run.exceptionCount === 0, `reconciliation exceptions ${run.exceptionCount}`)
    const runId = run.id

    const getRunDetail = async (): Promise<ReconciliationDetailShape> => {
      const result = await api<ReconciliationDetailShape>(
        stack,
        "GET",
        `/platform/reconciliation/runs/${runId}`,
        { token: platformToken }
      )
      expectStatus(result, 200, "get reconciliation detail")
      return result.body
    }

    const defaultDetail = await getRunDetail()
    const expectedT1 = nextSettlementDate("T+1", businessDate)
    assertCondition(defaultDetail.settlement.settlementCycle === "T+1", `default cycle ${defaultDetail.settlement.settlementCycle}`)
    assertCondition(defaultDetail.settlement.businessDate === businessDate, "settlement businessDate matches")
    assertCondition(
      defaultDetail.settlement.nextSettlementDate === expectedT1,
      `default nextSettlementDate ${defaultDetail.settlement.nextSettlementDate} expected ${expectedT1}`
    )
    const settlementDefault = {
      cycle: defaultDetail.settlement.settlementCycle,
      businessDate: defaultDetail.settlement.businessDate,
      nextSettlementDate: defaultDetail.settlement.nextSettlementDate,
      merchantNetCents: defaultDetail.settlement.merchantNetCents,
      commissionCents: defaultDetail.settlement.commissionCents,
      refundCents: defaultDetail.settlement.refundCents
    }

    const setT0 = await api<ConfigUpdateShape>(stack, "PUT", "/merchant/config/settlement_cycle", {
      token: merchantToken,
      body: { value: "T+0" }
    })
    expectStatus(setT0, 200, "set settlement_cycle T+0")
    assertCondition(setT0.body.effective.settlementCycle === "T+0", "effective settlementCycle T+0")
    const t0Detail = await getRunDetail()
    const expectedT0 = nextSettlementDate("T+0", businessDate)
    assertCondition(t0Detail.settlement.settlementCycle === "T+0", `T+0 cycle ${t0Detail.settlement.settlementCycle}`)
    assertCondition(t0Detail.settlement.nextSettlementDate === expectedT0, `T+0 nextSettlementDate ${t0Detail.settlement.nextSettlementDate} expected ${expectedT0}`)
    assertCondition(expectedT0 === businessDate, `T+0 next date ${expectedT0} expected businessDate ${businessDate}`)

    const setWeekly = await api<ConfigUpdateShape>(stack, "PUT", "/merchant/config/settlement_cycle", {
      token: merchantToken,
      body: { value: "weekly" }
    })
    expectStatus(setWeekly, 200, "set settlement_cycle weekly")
    assertCondition(setWeekly.body.effective.settlementCycle === "weekly", "effective settlementCycle weekly")
    const weeklyDetail = await getRunDetail()
    const expectedWeekly = nextSettlementDate("weekly", businessDate)
    assertCondition(weeklyDetail.settlement.settlementCycle === "weekly", `weekly cycle ${weeklyDetail.settlement.settlementCycle}`)
    assertCondition(weeklyDetail.settlement.nextSettlementDate === expectedWeekly, `weekly nextSettlementDate ${weeklyDetail.settlement.nextSettlementDate} expected ${expectedWeekly}`)
    const distinctDates = new Set([
      defaultDetail.settlement.nextSettlementDate,
      t0Detail.settlement.nextSettlementDate,
      weeklyDetail.settlement.nextSettlementDate
    ])
    if (new Set([expectedT0, expectedT1, expectedWeekly]).size === 3) {
      assertCondition(distinctDates.size === 3, `expected three distinct settlement dates, got ${JSON.stringify([...distinctDates])}`)
    }

    const clearCycle = await api<ConfigUpdateShape>(stack, "DELETE", "/merchant/config/settlement_cycle", {
      token: merchantToken
    })
    expectStatus(clearCycle, 200, "clear settlement_cycle override")
    assertCondition(clearCycle.body.effective.settlementCycle === "T+1", "effective cycle returns T+1")
    const clearedDetail = await getRunDetail()
    assertCondition(clearedDetail.settlement.nextSettlementDate === expectedT1, "cleared cycle returns default T+1 date")

    const settlement = {
      default: settlementDefault,
      afterT0: { cycle: t0Detail.settlement.settlementCycle, nextSettlementDate: t0Detail.settlement.nextSettlementDate },
      afterWeekly: { cycle: weeklyDetail.settlement.settlementCycle, nextSettlementDate: weeklyDetail.settlement.nextSettlementDate },
      afterClear: { cycle: clearedDetail.settlement.settlementCycle, nextSettlementDate: clearedDetail.settlement.nextSettlementDate }
    }

    console.log("=== config-behavior: coupon rules enable and disable discounts ===")
    const couponRule: CouponRuleShape = {
      code: "SAVE1000",
      minSubtotalCents: 2000,
      discountCents: 1000,
      validUntilMs: Date.now() + 86_400_000
    }
    const enabledCouponRules: CouponRulesShape = { enabled: true, coupons: [couponRule] }
    const setCoupons = await api<SettingEntryShape>(stack, "PUT", "/platform/config/coupon_rules", {
      token: platformToken,
      body: { value: enabledCouponRules }
    })
    expectStatus(setCoupons, 200, "enable SAVE1000 coupon")
    const couponOrder = await checkoutOrder("SAVE1000")
    assertCondition(couponOrder.discountCents === 1000, `coupon discountCents ${couponOrder.discountCents} expected 1000`)
    assertCondition(couponOrder.payableCents === 9000, `coupon payableCents ${couponOrder.payableCents} expected 9000`)
    assertCondition(couponOrder.subtotalCents === 10000, `coupon subtotalCents ${couponOrder.subtotalCents} expected 10000`)
    assertCondition(couponOrder.couponCode === "SAVE1000", `couponCode ${couponOrder.couponCode} expected SAVE1000`)

    const disabledCouponRules: CouponRulesShape = { enabled: false, coupons: [couponRule] }
    const disableCoupons = await api<SettingEntryShape>(stack, "PUT", "/platform/config/coupon_rules", {
      token: platformToken,
      body: { value: disabledCouponRules }
    })
    expectStatus(disableCoupons, 200, "disable coupon rules")

    const disabledCart = await api<CartViewShape>(stack, "GET", "/carts/current", { token: customerToken })
    expectStatus(disabledCart, 200, "get cart for disabled coupon checkout")
    const disabledCartId = disabledCart.body.cart.id
    const addDisabledItem = await api<CartViewShape>(stack, "POST", `/carts/${disabledCartId}/items`, {
      token: customerToken,
      body: { skuId, qty: 1 }
    })
    expectStatus(addDisabledItem, 200, "add item for disabled coupon checkout")
    const disabledCheckout = await api<unknown>(stack, "POST", `/carts/${disabledCartId}/checkout`, {
      token: customerToken,
      body: { idempotencyKey: `chk-${suffix}-disabled`, couponCode: "SAVE1000" }
    })
    const disabledCheckoutStatus = expectClientError(disabledCheckout, "disabled coupon checkout rejected", "coupon_disabled")
    const ordersAfterDisabled = await api<{ readonly orders: ReadonlyArray<OrderShape> }>(stack, "GET", "/orders", {
      token: customerToken
    })
    expectStatus(ordersAfterDisabled, 200, "list my orders")
    assertCondition(ordersAfterDisabled.body.orders.length === 4, `orders after disabled coupon checkout ${ordersAfterDisabled.body.orders.length} expected 4`)
    const couponMetrics = {
      appliedDiscountCents: couponOrder.discountCents,
      payableCents: couponOrder.payableCents,
      subtotalCents: couponOrder.subtotalCents,
      couponCode: couponOrder.couponCode,
      disabledCheckoutStatus: disabledCheckoutStatus,
      disabledOrderCreated: false
    }

    console.log("=== config-behavior: restoring platform defaults ===")
    const restoreCommission = await api<SettingEntryShape>(stack, "PUT", "/platform/config/commission_bps", {
      token: platformToken,
      body: { value: DEFAULT_CONFIG.commissionBps }
    })
    expectStatus(restoreCommission, 200, "restore platform commission default")
    const restoreCoupons = await api<SettingEntryShape>(stack, "PUT", "/platform/config/coupon_rules", {
      token: platformToken,
      body: { value: DEFAULT_CONFIG.couponRules }
    })
    expectStatus(restoreCoupons, 200, "restore platform coupon rules")
    const restoreSettlement = await api<SettingEntryShape>(stack, "PUT", "/platform/config/settlement_cycle", {
      token: platformToken,
      body: { value: DEFAULT_CONFIG.settlementCycle }
    })
    expectStatus(restoreSettlement, 200, "restore platform settlement cycle")
    const clearRefundPolicy = await api<ConfigUpdateShape>(stack, "DELETE", "/merchant/config/refund_policy", {
      token: merchantToken
    })
    expectStatus(clearRefundPolicy, 200, "clear merchant refund policy override")
    const finalView = await merchantConfig()
    assertCondition(finalView.effective.commissionBps === DEFAULT_CONFIG.commissionBps, "restored commission default 500")
    assertCondition(finalView.effective.settlementCycle === DEFAULT_CONFIG.settlementCycle, "restored settlement cycle T+1")
    assertCondition(finalView.effective.refundPolicy.allowPartialRefund === DEFAULT_CONFIG.refundPolicy.allowPartialRefund, "restored refund policy")

    const result: Record<string, unknown> = {
      commission: {
        defaultBps: defaultCommissionBps,
        platformChangedBps: platformView800.effective.commissionBps,
        merchantOverrideBps: afterMerchantOverride.effective.commissionBps,
        clearedBps: deleteCommission.body.effective.commissionBps,
        orderCommissions: [order1.commissionCents, order2.commissionCents, order3.commissionCents],
        ledgerCommissionCredits: [800, 1200, 800],
        ledgerReceivableCredits: [9200, 8800, 9200],
        invalidValueStatus: invalidCommissionStatus,
        invalidValueRejected: true
      },
      refundPolicy: {
        partialAllowedBefore: policyBefore.allowPartialRefund,
        effectivePartialAllowedAfter: afterPolicy.effective.refundPolicy.allowPartialRefund,
        effectiveRestockOnFullAfter: afterPolicy.effective.refundPolicy.restockOnFullRefund,
        partialRejectedAfter: true,
        partialRejectedStatus: partialRejectedStatus,
        fullRefundSucceeded: true,
        fullRefundAmountCents: fullRefund.body.refund.amountCents,
        restockSkippedAfterDisable: restockDisabled,
        inventoryBefore: {
          onHand: levelBeforeRefund.onHand,
          reserved: levelBeforeRefund.reserved,
          available: levelBeforeRefund.available
        },
        inventoryAfter: {
          onHand: levelAfterRefund.onHand,
          reserved: levelAfterRefund.reserved,
          available: levelAfterRefund.available
        }
      },
      settlement: settlement,
      coupon: couponMetrics,
      violations: 0
    }
    await archiveResult("config-behavior", result)
  } finally {
    await stack.stop()
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exit(1)
})
