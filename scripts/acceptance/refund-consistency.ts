import {
  SEED_ADMIN,
  api,
  archiveResult,
  assertCondition,
  expectOk,
  expectStatus,
  login,
  pollUntil,
  sleep,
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

interface InventoryLevelsResponse {
  readonly levels: ReadonlyArray<InventoryLevelShape>
}

interface ActorShape {
  readonly userId: string
}

interface CartViewShape {
  readonly cart: { readonly id: string }
  readonly items: ReadonlyArray<{ readonly skuId: string; readonly qty: number }>
  readonly subtotalCents: number
}

interface OrderShape {
  readonly id: string
  readonly status: string
  readonly paidCents: number
  readonly commissionCents: number
  readonly refundedCents: number
  readonly refundedCommissionCents: number
  readonly refundedReceivableCents: number
  readonly createdAtMs: number
  readonly paidAtMs: number | null
}

interface PaymentShape {
  readonly id: string
  readonly status: string
  readonly amountCents: number
  readonly capturedAtMs: number | null
}

interface RefundShape {
  readonly id: string
  readonly orderId: string
  readonly amountCents: number
  readonly reason: string
  readonly status: string
  readonly commissionReversalCents: number
  readonly receivableReversalCents: number
  readonly createdAtMs: number
}

interface OrderItemShape {
  readonly id: string
  readonly orderId: string
  readonly skuId: string
  readonly qty: number
  readonly restocked: boolean
}

interface OrderViewShape {
  readonly order: OrderShape
  readonly items: ReadonlyArray<OrderItemShape>
  readonly payment: { readonly id: string; readonly status: string } | null
  readonly shipment: { readonly id: string; readonly status: string } | null
  readonly refunds: ReadonlyArray<RefundShape>
}

interface RefundResultShape {
  readonly refund: RefundShape
  readonly order: OrderShape
}

interface LedgerTransactionShape {
  readonly id: string
  readonly kind: string
  readonly orderId: string
  readonly refundId: string | null
  readonly amountCents: number
  readonly createdAtMs: number
}

interface LedgerEntryShape {
  readonly id: string
  readonly transactionId: string
  readonly account: string
  readonly direction: string
  readonly amountCents: number
}

interface ChannelTransactionShape {
  readonly orderId: string
  readonly kind: string
  readonly amountCents: number
}

interface InventoryMovementShape {
  readonly orderId: string | null
  readonly type: string
  readonly qty: number
}

interface ExportBundleShape {
  readonly tenantId: string
  readonly orders: ReadonlyArray<OrderShape>
  readonly orderItems: ReadonlyArray<OrderItemShape>
  readonly payments: ReadonlyArray<PaymentShape>
  readonly refunds: ReadonlyArray<RefundShape>
  readonly ledgerTransactions: ReadonlyArray<LedgerTransactionShape>
  readonly ledgerEntries: ReadonlyArray<LedgerEntryShape>
  readonly inventoryMovements: ReadonlyArray<InventoryMovementShape>
  readonly channelTransactions: ReadonlyArray<ChannelTransactionShape>
}

interface RefundPolicyShape {
  readonly allowPartialRefund: boolean
  readonly restockOnFullRefund: boolean
  readonly restockOnPartialRefund: boolean
  readonly fulfillmentTimeoutSeconds: number
  readonly paymentTimeoutSeconds: number
}

interface ConfigViewShape {
  readonly effective: {
    readonly commissionBps: number
    readonly settlementCycle: string
    readonly refundPolicy: RefundPolicyShape
  }
}

interface ConfigUpdateShape {
  readonly effective: {
    readonly refundPolicy: RefundPolicyShape
  }
}

interface TimelineEntry {
  readonly step: string
  readonly onHand: number
  readonly reserved: number
  readonly available: number
}

const channelNet = (bundle: ExportBundleShape, orderId: string): number =>
  bundle.channelTransactions
    .filter((transaction) => transaction.orderId === orderId)
    .reduce((total, transaction) => total + transaction.amountCents, 0)

const ledgerNet = (bundle: ExportBundleShape, orderId: string): number =>
  bundle.ledgerTransactions
    .filter((transaction) => transaction.orderId === orderId)
    .reduce((total, transaction) => total + (transaction.kind === "payment" ? transaction.amountCents : -transaction.amountCents), 0)

const entriesForTransaction = (bundle: ExportBundleShape, transactionId: string): ReadonlyArray<LedgerEntryShape> =>
  bundle.ledgerEntries.filter((entry) => entry.transactionId === transactionId)

const assertEntryBalanced = (entries: ReadonlyArray<LedgerEntryShape>, label: string): void => {
  assertCondition(entries.length >= 2, `${label}: expected at least two entries`)
  let debit = 0
  let credit = 0
  for (const entry of entries) {
    assertCondition(Number.isSafeInteger(entry.amountCents) && entry.amountCents > 0, `${label}: entry amount positive integer`)
    if (entry.direction === "debit") debit += entry.amountCents
    else if (entry.direction === "credit") credit += entry.amountCents
    else throw new Error(`${label}: invalid direction ${entry.direction}`)
  }
  assertCondition(debit === credit, `${label}: debit ${debit} != credit ${credit}`)
}

const assertReversalEntries = (
  bundle: ExportBundleShape,
  refund: RefundShape,
  expectedCommissionReversal: number,
  expectedReceivableReversal: number,
  label: string
): void => {
  const transaction = bundle.ledgerTransactions.find(
    (candidate) => candidate.kind === "refund" && candidate.refundId === refund.id
  )
  assertCondition(transaction !== undefined, `${label}: refund ledger transaction exists`)
  if (transaction === undefined) return
  assertCondition(transaction.orderId === refund.orderId, `${label}: refund transaction order matches`)
  assertCondition(transaction.amountCents === refund.amountCents, `${label}: refund transaction amount matches`)
  const entries = entriesForTransaction(bundle, transaction.id)
  assertEntryBalanced(entries, label)
  const accountTotal = (account: string, direction: string): number =>
    entries
      .filter((entry) => entry.account === account && entry.direction === direction)
      .reduce((total, entry) => total + entry.amountCents, 0)
  assertCondition(
    accountTotal("platform_commission", "debit") === expectedCommissionReversal,
    `${label}: commission debit ${accountTotal("platform_commission", "debit")} expected ${expectedCommissionReversal}`
  )
  assertCondition(
    accountTotal("merchant_receivable", "debit") === expectedReceivableReversal,
    `${label}: receivable debit ${accountTotal("merchant_receivable", "debit")} expected ${expectedReceivableReversal}`
  )
  assertCondition(
    accountTotal("refund", "credit") === refund.amountCents,
    `${label}: refund credit ${accountTotal("refund", "credit")} expected ${refund.amountCents}`
  )
  assertCondition(
    accountTotal("user_payment", "debit") === 0,
    `${label}: refund transaction must not touch user_payment`
  )
  assertCondition(
    expectedCommissionReversal + expectedReceivableReversal === refund.amountCents,
    `${label}: reversal legs sum to refund amount`
  )
  const debitTotal = entries
    .filter((entry) => entry.direction === "debit")
    .reduce((total, entry) => total + entry.amountCents, 0)
  assertCondition(debitTotal === refund.amountCents, `${label}: debit total ${debitTotal} expected ${refund.amountCents}`)
}

const expectRejected = (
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
    const slug = `refund-${suffix}`
    const adminEmail = `admin-${suffix}@refund.test`
    const adminPassword = "refund-admin-pass"

    const provisionResult = await api<ProvisionResult>(stack, "POST", "/platform/tenants", {
      token: platformToken,
      body: {
        slug,
        name: `Refund Merchant ${suffix}`,
        adminEmail,
        adminName: "Refund Admin",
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
      body: { code: `WH-${suffix}`, name: "Refund Warehouse" }
    })
    expectOk(warehouseResult, "create warehouse")
    const warehouseId = warehouseResult.body.id

    const productResult = await api<ProductWithSkusShape>(stack, "POST", "/merchant/products", {
      token: merchantToken,
      body: {
        title: "Refund Widget",
        description: "widget",
        categoryId: "cat-general-default",
        idempotencyKey: `prod-${suffix}`
      }
    })
    expectOk(productResult, "create product")
    const productId = productResult.body.id
    const skuResult = await api<ProductWithSkusShape>(stack, "POST", `/merchant/products/${productId}/skus`, {
      token: merchantToken,
      body: { code: `SKU-${suffix}`, name: "Refund Widget", priceCents: 5000, currency: "CNY" }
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
      body: { skuId, warehouseId, quantity: 10, idempotencyKey: `recv-${suffix}` }
    })
    expectOk(receiveResult, "receive stock")
    assertCondition(receiveResult.body.onHand === 10, "initial onHand 10")
    assertCondition(receiveResult.body.available === 10, "initial available 10")

    const customerEmail = `cust-${suffix}@refund.test`
    const customerPassword = "customer-pass"
    const registerResult = await api<ActorShape>(stack, "POST", "/auth/register-customer", {
      headers: { "x-tenant": slug },
      body: { email: customerEmail, name: "Refund Customer", password: customerPassword }
    })
    expectOk(registerResult, "register customer")
    const customerLogin = await login(stack, customerEmail, customerPassword)
    const customerToken = customerLogin.token

    const timeline: Array<TimelineEntry> = []
    let sequence = 0

    const getLevel = async (): Promise<InventoryLevelShape> => {
      const result = await api<InventoryLevelsResponse>(stack, "GET", "/merchant/inventory", {
        token: merchantToken
      })
      expectStatus(result, 200, "list inventory")
      const level = result.body.levels.find(
        (candidate) => candidate.skuId === skuId && candidate.warehouseId === warehouseId
      )
      assertCondition(level !== undefined, "inventory level for sku exists")
      return level
    }

    const recordLevel = async (step: string, expectedOnHand: number, expectedAvailable: number): Promise<void> => {
      const level = await getLevel()
      timeline.push({ step, onHand: level.onHand, reserved: level.reserved, available: level.available })
      assertCondition(
        level.onHand === expectedOnHand,
        `${step}: onHand ${level.onHand} expected ${expectedOnHand} (reserved=${level.reserved}, available=${level.available})`
      )
      assertCondition(
        level.available === expectedAvailable,
        `${step}: available ${level.available} expected ${expectedAvailable} (onHand=${level.onHand}, reserved=${level.reserved})`
      )
      assertCondition(
        level.onHand - level.reserved === level.available,
        `${step}: onHand - reserved ${level.onHand - level.reserved} != available ${level.available}`
      )
    }

    const placeOrderAndCapture = async (): Promise<OrderViewShape> => {
      sequence += 1
      const cartResult = await api<CartViewShape>(stack, "GET", "/carts/current", { token: customerToken })
      expectStatus(cartResult, 200, "get current cart")
      const cartId = cartResult.body.cart.id
      const addResult = await api<CartViewShape>(stack, "POST", `/carts/${cartId}/items`, {
        token: customerToken,
        body: { skuId, qty: 1 }
      })
      expectStatus(addResult, 200, "add item")
      assertCondition(addResult.body.subtotalCents === 5000, `cart subtotal ${addResult.body.subtotalCents} expected 5000`)
      const checkoutResult = await api<OrderShape>(stack, "POST", `/carts/${cartId}/checkout`, {
        token: customerToken,
        body: { idempotencyKey: `chk-${suffix}-${sequence}`, couponCode: null }
      })
      expectStatus(checkoutResult, 200, "checkout")
      const order = checkoutResult.body
      assertCondition(order.paidCents === 0, "new order not paid")
      const payResult = await api<PaymentShape>(stack, "POST", `/orders/${order.id}/pay`, {
        token: customerToken,
        body: { idempotencyKey: `pay-${suffix}-${sequence}` }
      })
      expectStatus(payResult, 200, "pay order")
      const confirmResult = await api<{ readonly payment: PaymentShape }>(
        stack,
        "POST",
        `/mock-payments/${payResult.body.id}/confirm`,
        { token: customerToken }
      )
      expectStatus(confirmResult, 200, "confirm mock payment")
      assertCondition(confirmResult.body.payment.status === "captured", "payment captured after confirm")
      const view = await pollUntil(
        async () => {
          const result = await api<OrderViewShape>(stack, "GET", `/orders/${order.id}`, { token: customerToken })
          if (result.status !== 200) return undefined
          return result.body
        },
        (value) => value.order.status === "fulfilling" && value.shipment !== null && value.payment?.status === "captured",
        { timeoutMs: 15_000, intervalMs: 100, label: `order ${order.id} captured fulfilling` }
      )
      return view
    }

    const fetchOrderView = async (orderId: string): Promise<OrderViewShape> => {
      const result = await api<OrderViewShape>(stack, "GET", `/orders/${orderId}`, { token: customerToken })
      expectStatus(result, 200, "get order view")
      return result.body
    }

    const fetchExport = async (): Promise<ExportBundleShape> => {
      const toMs = Date.now() + 86_400_000
      const result = await api<ExportBundleShape>(stack, "GET", `/merchant/export?from=0&to=${toMs}`, {
        token: merchantToken
      })
      expectStatus(result, 200, "merchant export")
      assertCondition(result.body.tenantId === tenant.id, "export tenant matches")
      return result.body
    }

    const configResult = await api<ConfigViewShape>(stack, "GET", "/merchant/config", { token: merchantToken })
    expectStatus(configResult, 200, "get merchant config")
    const basePolicy = configResult.body.effective.refundPolicy
    assertCondition(basePolicy.allowPartialRefund, "default allowPartialRefund is true")
    assertCondition(basePolicy.restockOnFullRefund, "default restockOnFullRefund is true")
    const timeoutPolicy: RefundPolicyShape = {
      allowPartialRefund: basePolicy.allowPartialRefund,
      restockOnFullRefund: basePolicy.restockOnFullRefund,
      restockOnPartialRefund: basePolicy.restockOnPartialRefund,
      fulfillmentTimeoutSeconds: 1,
      paymentTimeoutSeconds: basePolicy.paymentTimeoutSeconds
    }
    const setPolicyResult = await api<ConfigUpdateShape>(stack, "PUT", "/merchant/config/refund_policy", {
      token: merchantToken,
      body: { value: timeoutPolicy }
    })
    expectStatus(setPolicyResult, 200, "set refund policy timeout")
    assertCondition(
      setPolicyResult.body.effective.refundPolicy.fulfillmentTimeoutSeconds === 1,
      "effective fulfillmentTimeoutSeconds is 1"
    )

    const orderAView = await placeOrderAndCapture()
    const orderBView = await placeOrderAndCapture()
    const orderCView = await placeOrderAndCapture()
    const orderA = orderAView.order
    const orderB = orderBView.order
    const orderC = orderCView.order
    assertCondition(orderA.status === "fulfilling", `orderA status ${orderA.status} expected fulfilling`)
    assertCondition(orderB.status === "fulfilling", `orderB status ${orderB.status} expected fulfilling`)
    assertCondition(orderC.status === "fulfilling", `orderC status ${orderC.status} expected fulfilling`)

    console.log("=== refund-consistency: initial stock after 3 captured orders ===")
    await recordLevel("after 3 captured orders", 7, 7)

    console.log("=== refund-consistency: C timeout refund blocked before deadline ===")
    const timeoutBlocked = await api<unknown>(stack, "POST", `/merchant/orders/${orderC.id}/refund`, {
      token: merchantToken,
      body: { reason: "timeout", amountCents: null, idempotencyKey: `refund-${suffix}-C-early` }
    })
    const timeoutBlockedStatus = expectRejected(timeoutBlocked, "timeout refund before deadline rejected", "timeout_not_reached")
    const blockedView = await fetchOrderView(orderC.id)
    assertCondition(blockedView.refunds.length === 0, "no refund persisted before timeout deadline")
    assertCondition(blockedView.order.status === "fulfilling", `order C status ${blockedView.order.status} unchanged before deadline`)
    assertCondition(blockedView.order.refundedCents === 0, "order C refundedCents stays 0 before deadline")
    await recordLevel("after C timeout rejected", 7, 7)

    console.log("=== refund-consistency: A full refund restocks and reverses ledger ===")
    const fullRefundA = await api<RefundResultShape>(stack, "POST", `/merchant/orders/${orderA.id}/refund`, {
      token: merchantToken,
      body: { reason: "full", amountCents: null, idempotencyKey: `refund-${suffix}-A` }
    })
    expectStatus(fullRefundA, 200, "full refund A")
    assertCondition(fullRefundA.body.refund.status === "succeeded", "refund A succeeded")
    assertCondition(fullRefundA.body.refund.amountCents === 5000, "refund A amount 5000")
    assertCondition(fullRefundA.body.refund.commissionReversalCents === 250, `refund A commission reversal ${fullRefundA.body.refund.commissionReversalCents} expected 250`)
    assertCondition(fullRefundA.body.refund.receivableReversalCents === 4750, `refund A receivable reversal ${fullRefundA.body.refund.receivableReversalCents} expected 4750`)
    assertCondition(fullRefundA.body.order.status === "refunded", `order A status ${fullRefundA.body.order.status} expected refunded`)
    assertCondition(fullRefundA.body.order.refundedCents === 5000, "order A refundedCents 5000")
    assertCondition(fullRefundA.body.order.refundedCommissionCents === 250, "order A refundedCommissionCents 250")
    assertCondition(fullRefundA.body.order.refundedReceivableCents === 4750, "order A refundedReceivableCents 4750")
    const viewA = await fetchOrderView(orderA.id)
    assertCondition(viewA.payment !== null && viewA.payment.status === "refunded", "order A payment refunded")
    assertCondition(viewA.refunds.length === 1, "order A view has one refund")
    await recordLevel("after A full refund", 8, 8)

    console.log("=== refund-consistency: B partial refunds then full refund ===")
    const partialB1 = await api<RefundResultShape>(stack, "POST", `/merchant/orders/${orderB.id}/refund`, {
      token: merchantToken,
      body: { reason: "partial", amountCents: 1000, idempotencyKey: `refund-${suffix}-B1` }
    })
    expectStatus(partialB1, 200, "partial refund B1")
    assertCondition(partialB1.body.refund.status === "succeeded", "refund B1 succeeded")
    assertCondition(partialB1.body.refund.amountCents === 1000, "refund B1 amount 1000")
    assertCondition(partialB1.body.refund.commissionReversalCents === 50, `refund B1 commission reversal ${partialB1.body.refund.commissionReversalCents} expected 50`)
    assertCondition(partialB1.body.refund.receivableReversalCents === 950, `refund B1 receivable reversal ${partialB1.body.refund.receivableReversalCents} expected 950`)
    assertCondition(partialB1.body.order.status !== "refunded", `order B status ${partialB1.body.order.status} must not be refunded after partial`)
    assertCondition(partialB1.body.order.status === "fulfilling", `order B status ${partialB1.body.order.status} restored to fulfilling`)
    assertCondition(partialB1.body.order.refundedCents === 1000, "order B refundedCents 1000")
    assertCondition(partialB1.body.order.refundedCommissionCents === 50, "order B refundedCommissionCents 50")
    assertCondition(partialB1.body.order.refundedReceivableCents === 950, "order B refundedReceivableCents 950")
    await recordLevel("after B partial refund 1", 8, 8)

    const partialB2 = await api<RefundResultShape>(stack, "POST", `/merchant/orders/${orderB.id}/refund`, {
      token: merchantToken,
      body: { reason: "partial", amountCents: 1000, idempotencyKey: `refund-${suffix}-B2` }
    })
    expectStatus(partialB2, 200, "partial refund B2")
    assertCondition(partialB2.body.refund.status === "succeeded", "refund B2 succeeded")
    assertCondition(partialB2.body.refund.amountCents === 1000, "refund B2 amount 1000")
    assertCondition(partialB2.body.refund.commissionReversalCents === 50, `refund B2 commission reversal ${partialB2.body.refund.commissionReversalCents} expected 50`)
    assertCondition(partialB2.body.refund.receivableReversalCents === 950, `refund B2 receivable reversal ${partialB2.body.refund.receivableReversalCents} expected 950`)
    assertCondition(partialB2.body.order.status === "fulfilling", "order B still fulfilling after second partial")
    assertCondition(partialB2.body.order.refundedCents === 2000, "order B cumulative refunded 2000")
    assertCondition(partialB2.body.order.refundedCommissionCents === 100, "order B cumulative commission 100")
    assertCondition(partialB2.body.order.refundedReceivableCents === 1900, "order B cumulative receivable 1900")
    await recordLevel("after B partial refund 2", 8, 8)

    const fullRefundB = await api<RefundResultShape>(stack, "POST", `/merchant/orders/${orderB.id}/refund`, {
      token: merchantToken,
      body: { reason: "full", amountCents: null, idempotencyKey: `refund-${suffix}-B3` }
    })
    expectStatus(fullRefundB, 200, "full refund B")
    assertCondition(fullRefundB.body.refund.status === "succeeded", "refund B full succeeded")
    assertCondition(fullRefundB.body.refund.amountCents === 3000, `refund B full amount ${fullRefundB.body.refund.amountCents} expected 3000`)
    assertCondition(fullRefundB.body.refund.commissionReversalCents === 150, `refund B full commission reversal ${fullRefundB.body.refund.commissionReversalCents} expected 150`)
    assertCondition(fullRefundB.body.refund.receivableReversalCents === 2850, `refund B full receivable reversal ${fullRefundB.body.refund.receivableReversalCents} expected 2850`)
    assertCondition(fullRefundB.body.order.status === "refunded", "order B refunded")
    assertCondition(fullRefundB.body.order.refundedCents === 5000, "order B total refunded 5000")
    assertCondition(fullRefundB.body.order.refundedCommissionCents === 250, "order B total commission 250")
    assertCondition(fullRefundB.body.order.refundedReceivableCents === 4750, "order B total receivable 4750")
    const viewB = await fetchOrderView(orderB.id)
    assertCondition(viewB.payment !== null && viewB.payment.status === "refunded", "order B payment refunded")
    assertCondition(viewB.refunds.length === 3, `order B refunds ${viewB.refunds.length} expected 3`)
    await recordLevel("after B full refund", 9, 9)

    console.log("=== refund-consistency: C timeout refund succeeds after deadline ===")
    await sleep(1300)
    const timeoutRefund = await api<RefundResultShape>(stack, "POST", `/merchant/orders/${orderC.id}/refund`, {
      token: merchantToken,
      body: { reason: "timeout", amountCents: null, idempotencyKey: `refund-${suffix}-C-late` }
    })
    expectStatus(timeoutRefund, 200, "timeout refund after deadline")
    assertCondition(timeoutRefund.body.refund.status === "succeeded", "timeout refund succeeded")
    assertCondition(timeoutRefund.body.refund.amountCents === 5000, "timeout refund amount 5000")
    assertCondition(timeoutRefund.body.refund.commissionReversalCents === 250, "timeout refund commission 250")
    assertCondition(timeoutRefund.body.refund.receivableReversalCents === 4750, "timeout refund receivable 4750")
    assertCondition(timeoutRefund.body.order.status === "refunded", "order C refunded after timeout")
    assertCondition(timeoutRefund.body.order.refundedCents === 5000, "order C refundedCents 5000")
    const viewC = await fetchOrderView(orderC.id)
    assertCondition(viewC.payment !== null && viewC.payment.status === "refunded", "order C payment refunded")
    await recordLevel("after C timeout refund", 10, 10)

    console.log("=== refund-consistency: final aggregate ledger and channel checks ===")
    const bundle = await fetchExport()
    assertCondition(bundle.orders.length === 3, `export orders ${bundle.orders.length} expected 3`)
    assertCondition(bundle.refunds.length === 5, `export refunds ${bundle.refunds.length} expected 5`)
    assertCondition(bundle.payments.length === 3, `export payments ${bundle.payments.length} expected 3`)

    assertReversalEntries(bundle, fullRefundA.body.refund, 250, 4750, "refund A")
    assertReversalEntries(bundle, partialB1.body.refund, 50, 950, "refund B1")
    assertReversalEntries(bundle, partialB2.body.refund, 50, 950, "refund B2")
    assertReversalEntries(bundle, fullRefundB.body.refund, 150, 2850, "refund B3")
    assertReversalEntries(bundle, timeoutRefund.body.refund, 250, 4750, "refund C timeout")

    for (const order of bundle.orders) {
      assertCondition(channelNet(bundle, order.id) === 0, `channel net for refunded order ${order.id} is ${channelNet(bundle, order.id)} expected 0`)
      assertCondition(ledgerNet(bundle, order.id) === 0, `ledger net for refunded order ${order.id} is ${ledgerNet(bundle, order.id)} expected 0`)
      assertCondition(order.status === "refunded", `exported order ${order.id} status ${order.status} expected refunded`)
      assertCondition(order.refundedCents === 5000, `exported order ${order.id} refundedCents ${order.refundedCents} expected 5000`)
    }
    assertCondition(channelNet(bundle, orderA.id) === 0, "order A channel net 0")
    assertCondition(ledgerNet(bundle, orderB.id) === 0, "order B ledger net 0")

    for (const payment of bundle.payments) {
      assertCondition(payment.status === "refunded", `payment ${payment.id} status ${payment.status} expected refunded`)
      assertCondition(payment.amountCents === 5000, "payment amount 5000")
    }
    const totalRefunded = bundle.refunds.reduce((total, refund) => total + refund.amountCents, 0)
    assertCondition(totalRefunded === 15000, `total refunded ${totalRefunded} expected 15000`)

    for (const transaction of bundle.ledgerTransactions) {
      const entries = entriesForTransaction(bundle, transaction.id)
      assertEntryBalanced(entries, `ledger transaction ${transaction.id} (${transaction.kind})`)
      const debit = entries
        .filter((entry) => entry.direction === "debit")
        .reduce((total, entry) => total + entry.amountCents, 0)
      assertCondition(debit === transaction.amountCents, `transaction ${transaction.id} debit ${debit} != amount ${transaction.amountCents}`)
    }

    let platformCommissionNet = 0
    let merchantReceivableNet = 0
    let userPaymentNet = 0
    let refundBalanceSigned = 0
    let refundCredits = 0
    let totalDebit = 0
    let totalCredit = 0
    for (const entry of bundle.ledgerEntries) {
      const signed = entry.direction === "debit" ? entry.amountCents : -entry.amountCents
      if (entry.direction === "debit") totalDebit += entry.amountCents
      else totalCredit += entry.amountCents
      switch (entry.account) {
        case "platform_commission":
          platformCommissionNet += signed
          break
        case "merchant_receivable":
          merchantReceivableNet += signed
          break
        case "user_payment":
          userPaymentNet += signed
          break
        case "refund":
          refundBalanceSigned += signed
          if (entry.direction === "credit") refundCredits += entry.amountCents
          break
      }
    }
    assertCondition(totalDebit === totalCredit, `all ledger entries debit ${totalDebit} != credit ${totalCredit}`)
    assertCondition(platformCommissionNet === 0, `platform_commission net ${platformCommissionNet} expected 0`)
    assertCondition(merchantReceivableNet === 0, `merchant_receivable net ${merchantReceivableNet} expected 0`)
    assertCondition(userPaymentNet === 15000, `user_payment net ${userPaymentNet} expected 15000`)
    assertCondition(refundBalanceSigned === -15000, `refund signed net ${refundBalanceSigned} expected -15000`)
    assertCondition(refundCredits === 15000, `refund credits ${refundCredits} expected 15000`)

    for (const orderId of [orderA.id, orderB.id, orderC.id]) {
      const restockMovements = bundle.inventoryMovements.filter(
        (movement) => movement.orderId === orderId && movement.type === "restock"
      )
      assertCondition(restockMovements.length === 1, `order ${orderId} restock movements ${restockMovements.length} expected 1`)
      const restockedQty = restockMovements.reduce((total, movement) => total + movement.qty, 0)
      assertCondition(restockedQty === 1, `order ${orderId} restocked qty ${restockedQty} expected 1`)
      const items = bundle.orderItems.filter((item) => item.orderId === orderId)
      assertCondition(items.length === 1, `order ${orderId} items ${items.length} expected 1`)
      assertCondition(items.every((item) => item.restocked), `order ${orderId} all items marked restocked`)
    }

    const finalLevel = await getLevel()
    assertCondition(finalLevel.onHand === 10, `final onHand ${finalLevel.onHand} expected 10`)
    assertCondition(finalLevel.available === 10, `final available ${finalLevel.available} expected 10`)
    assertCondition(finalLevel.reserved === 0, `final reserved ${finalLevel.reserved} expected 0`)

    const result: Record<string, unknown> = {
      ordersTested: 3,
      fullRefund: {
        orderId: orderA.id,
        refundId: fullRefundA.body.refund.id,
        amountCents: fullRefundA.body.refund.amountCents,
        commissionReversalCents: fullRefundA.body.refund.commissionReversalCents,
        receivableReversalCents: fullRefundA.body.refund.receivableReversalCents,
        orderStatus: fullRefundA.body.order.status,
        restocked: true,
        channelNetCents: channelNet(bundle, orderA.id),
        ledgerNetCents: ledgerNet(bundle, orderA.id)
      },
      partialRefunds: {
        orderId: orderB.id,
        count: 2,
        amountsCents: [partialB1.body.refund.amountCents, partialB2.body.refund.amountCents],
        commissionReversalsCents: [
          partialB1.body.refund.commissionReversalCents,
          partialB2.body.refund.commissionReversalCents
        ],
        receivableReversalsCents: [
          partialB1.body.refund.receivableReversalCents,
          partialB2.body.refund.receivableReversalCents
        ],
        cumulativeRefundedCents: partialB2.body.order.refundedCents,
        cumulativeCommissionCents: partialB2.body.order.refundedCommissionCents,
        cumulativeReceivableCents: partialB2.body.order.refundedReceivableCents,
        noRestockOnPartial: true,
        finalFullRefundAmountCents: fullRefundB.body.refund.amountCents,
        finalOrderStatus: fullRefundB.body.order.status
      },
      timeoutRefund: {
        orderId: orderC.id,
        blockedBeforeDeadline: true,
        blockedStatus: timeoutBlockedStatus,
        succeededAfterDeadline: true,
        refundAmountCents: timeoutRefund.body.refund.amountCents,
        orderStatus: timeoutRefund.body.order.status
      },
      stockTimeline: timeline,
      ledgerBalanced: true,
      channelNetZeroForRefundedOrders: true,
      inventoryRestored: true,
      accountTotals: {
        platformCommissionNet: platformCommissionNet,
        merchantReceivableNet: merchantReceivableNet,
        userPaymentNet: userPaymentNet,
        refundBalanceSigned: refundBalanceSigned,
        refundCredits: refundCredits,
        totalDebit: totalDebit,
        totalCredit: totalCredit
      },
      totalRefundedCents: totalRefunded,
      violations: 0
    }
    await archiveResult("refund-consistency", result)
  } finally {
    await stack.stop()
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exit(1)
})
