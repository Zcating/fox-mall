import {
  api,
  archiveResult,
  assertCondition,
  expectOk,
  login,
  mockCallbackPayloads,
  pollUntil,
  SEED_ADMIN,
  signWebhook,
  startStack,
  uniqueSuffix,
  type CallbackPayloadShape,
  type Stack
} from "./support/harness.ts"

interface TenantShape {
  readonly id: string
  readonly slug: string
}

interface ProvisionResultShape {
  readonly tenant: TenantShape
  readonly adminUserId: string
  readonly created: boolean
}

interface WarehouseShape {
  readonly id: string
}

interface SkuShape {
  readonly id: string
  readonly code: string
  readonly priceCents: number
}

interface ProductWithSkusShape {
  readonly id: string
  readonly status: string
  readonly skus: ReadonlyArray<SkuShape>
}

interface CartViewShape {
  readonly cart: {
    readonly id: string
  }
}

interface OrderShape {
  readonly id: string
  readonly tenantId: string
  readonly status: string
  readonly payableCents: number
  readonly paidCents: number
  readonly commissionCents: number
}

interface PaymentShape {
  readonly id: string
  readonly orderId: string
  readonly providerPaymentId: string
  readonly amountCents: number
  readonly status: string
}

interface OrderViewShape {
  readonly order: OrderShape
  readonly payment: {
    readonly id: string
    readonly status: string
    readonly amountCents: number
  } | null
  readonly shipment: {
    readonly id: string
    readonly status: string
  } | null
}

interface CallbackResultShape {
  readonly outcome: string
  readonly paymentStatus: string
  readonly appliedEventIds: ReadonlyArray<string>
}

interface LedgerTransactionShape {
  readonly id: string
  readonly tenantId: string
  readonly kind: string
  readonly orderId: string
  readonly paymentId: string
  readonly amountCents: number
}

interface LedgerEntryShape {
  readonly id: string
  readonly tenantId: string
  readonly transactionId: string
  readonly account: string
  readonly direction: string
  readonly amountCents: number
}

interface ChannelTransactionShape {
  readonly id: string
  readonly tenantId: string
  readonly kind: string
  readonly orderId: string
  readonly paymentId: string
  readonly amountCents: number
}

interface ShipmentShape {
  readonly id: string
  readonly tenantId: string
  readonly orderId: string
  readonly paymentId: string
  readonly status: string
}

interface PaymentExportShape {
  readonly id: string
  readonly tenantId: string
  readonly orderId: string
  readonly status: string
  readonly amountCents: number
}

interface ExportBundleShape {
  readonly tenantId: string
  readonly orders: ReadonlyArray<OrderShape>
  readonly payments: ReadonlyArray<PaymentExportShape>
  readonly shipments: ReadonlyArray<ShipmentShape>
  readonly ledgerTransactions: ReadonlyArray<LedgerTransactionShape>
  readonly ledgerEntries: ReadonlyArray<LedgerEntryShape>
  readonly channelTransactions: ReadonlyArray<ChannelTransactionShape>
}

interface DeliveryResult {
  readonly status: number
  readonly body: unknown
  readonly text: string
}

const PRICE_CENTS = 10000
const EXPECTED_COMMISSION_BPS = 500
const expectedCommissionCents = Math.floor((PRICE_CENTS * EXPECTED_COMMISSION_BPS) / 10000)
const expectedReceivableCents = PRICE_CENTS - expectedCommissionCents

const isAcceptedCallback = (status: number): boolean => status >= 200 && status < 300

const isCallbackResultShape = (value: unknown): value is CallbackResultShape => {
  if (typeof value !== "object" || value === null) return false
  if (!("outcome" in value) || typeof value.outcome !== "string") return false
  if (!("appliedEventIds" in value) || !Array.isArray(value.appliedEventIds)) return false
  return value.appliedEventIds.every((eventId) => typeof eventId === "string")
}

const main = async (): Promise<void> => {
  const stack: Stack = await startStack()
  try {
    const suffix = uniqueSuffix()
    const platform = await login(stack, SEED_ADMIN.username, SEED_ADMIN.password)

    const slug = `paycb-${suffix}`
    const adminEmail = `admin-${suffix}@paycb.test`
    const adminPassword = "paycb-admin-pass"
    console.log(`[payment-callback] provisioning merchant ${slug}`)
    const provisionRes = await api<ProvisionResultShape>(stack, "POST", "/platform/tenants", {
      token: platform.token,
      body: {
        slug,
        name: `Payment Callback ${suffix}`,
        adminEmail,
        adminName: "Payment Callback Admin",
        adminPassword,
        idempotencyKey: `prov-${slug}`
      }
    })
    expectOk(provisionRes, "provision merchant")
    const merchantTenantId = provisionRes.body.tenant.id
    const merchantAdmin = await login(stack, adminEmail, adminPassword)

    const warehouseRes = await api<WarehouseShape>(stack, "POST", "/merchant/warehouses", {
      token: merchantAdmin.token,
      body: { code: `WH-${suffix}`, name: "Payment Callback Warehouse" }
    })
    expectOk(warehouseRes, "create warehouse")

    const productRes = await api<ProductWithSkusShape>(stack, "POST", "/merchant/products", {
      token: merchantAdmin.token,
      body: {
        title: `Payment Callback Product ${suffix}`,
        description: "callback test product",
        categoryId: "cat-general-default",
        idempotencyKey: `prod-${suffix}`
      }
    })
    expectOk(productRes, "create product")
    const product = productRes.body

    const skuCode = `SKU-CB-${suffix}`
    const addSkuRes = await api<ProductWithSkusShape>(
      stack,
      "POST",
      `/merchant/products/${product.id}/skus`,
      {
        token: merchantAdmin.token,
        body: { code: skuCode, name: "Callback SKU", priceCents: PRICE_CENTS, currency: "CNY" }
      }
    )
    expectOk(addSkuRes, "add sku")
    const sku = addSkuRes.body.skus.find((candidate) => candidate.code === skuCode)
    assertCondition(sku !== undefined, "added sku must exist")
    const skuId = sku.id
    assertCondition(sku.priceCents === PRICE_CENTS, `sku price must be ${PRICE_CENTS}`)

    const submitRes = await api(stack, "POST", `/merchant/products/${product.id}/submit`, {
      token: merchantAdmin.token
    })
    expectOk(submitRes, "submit product")
    const reviewRes = await api(stack, "POST", `/platform/products/${product.id}/review`, {
      token: platform.token,
      body: { decision: "approved", note: "ok" }
    })
    expectOk(reviewRes, "approve product")

    const receiveRes = await api(stack, "POST", "/merchant/inventory/receive", {
      token: merchantAdmin.token,
      body: {
        skuId,
        warehouseId: warehouseRes.body.id,
        quantity: 5,
        idempotencyKey: `recv-${suffix}`
      }
    })
    expectOk(receiveRes, "receive stock")

    const customerEmail = `customer-${suffix}@paycb.test`
    const customerPassword = "customer-pass-123"
    const registerRes = await api(stack, "POST", "/auth/register-customer", {
      headers: { "x-tenant": slug },
      body: { email: customerEmail, name: "Callback Customer", password: customerPassword }
    })
    expectOk(registerRes, "register customer")
    const customer = await login(stack, customerEmail, customerPassword)

    const cartRes = await api<CartViewShape>(stack, "GET", "/carts/current", {
      token: customer.token
    })
    expectOk(cartRes, "get cart")
    const cartId = cartRes.body.cart.id
    const addItemRes = await api<CartViewShape>(stack, "POST", `/carts/${cartId}/items`, {
      token: customer.token,
      body: { skuId, qty: 1 }
    })
    expectOk(addItemRes, "add cart item")

    const checkoutRes = await api<OrderShape>(stack, "POST", `/carts/${cartId}/checkout`, {
      token: customer.token,
      body: { idempotencyKey: `checkout-${suffix}`, couponCode: null }
    })
    expectOk(checkoutRes, "checkout order")
    const order = checkoutRes.body
    assertCondition(order.payableCents === PRICE_CENTS, `payable must be ${PRICE_CENTS}, got ${order.payableCents}`)
    assertCondition(order.status === "pending_payment", `order must be pending_payment, got ${order.status}`)

    const payRes = await api<PaymentShape>(stack, "POST", `/orders/${order.id}/pay`, {
      token: customer.token,
      body: { idempotencyKey: `pay-${suffix}` }
    })
    expectOk(payRes, "initiate payment")
    const initiatedPayment = payRes.body
    assertCondition(initiatedPayment.status === "initiated", "payment starts initiated")
    assertCondition(initiatedPayment.amountCents === PRICE_CENTS, "payment amount equals payable")
    assertCondition(
      initiatedPayment.providerPaymentId === `mockpay_${initiatedPayment.id}`,
      "mock provider payment id format"
    )
    const paymentId = initiatedPayment.id
    const providerPaymentId = initiatedPayment.providerPaymentId
    const amountCents = initiatedPayment.amountCents
    console.log(`[payment-callback] order=${order.id} payment=${paymentId} amount=${amountCents}`)

    const occurredAtMs = Date.now()
    const basePayloads = mockCallbackPayloads({
      tenantId: merchantTenantId,
      paymentId,
      providerPaymentId,
      amountCents,
      occurredAtMs
    })
    const createdPayload = basePayloads.find((payload) => payload.type === "payment.created")
    const paidPayload = basePayloads.find((payload) => payload.type === "payment.paid")
    const capturedPayload = basePayloads.find((payload) => payload.type === "payment.captured")
    assertCondition(createdPayload !== undefined, "created payload must exist")
    assertCondition(paidPayload !== undefined, "paid payload must exist")
    assertCondition(capturedPayload !== undefined, "captured payload must exist")

    console.log("[payment-callback] sending bad-signature and missing-signature callbacks")
    const badSignatureRes = await api(stack, "POST", "/payments/callback/mock", {
      body: createdPayload,
      headers: { "x-signature": "deadbeef" }
    })
    const badSignatureRejected = badSignatureRes.status >= 400 && badSignatureRes.status < 500
    assertCondition(
      badSignatureRejected,
      `bad signature must be rejected 4xx, got ${badSignatureRes.status}: ${badSignatureRes.text}`
    )
    const missingSignatureRes = await api(stack, "POST", "/payments/callback/mock", {
      body: createdPayload
    })
    const missingSignatureRejected =
      missingSignatureRes.status >= 400 && missingSignatureRes.status < 500
    assertCondition(
      missingSignatureRejected,
      `missing signature must be rejected 4xx, got ${missingSignatureRes.status}: ${missingSignatureRes.text}`
    )

    const preViewRes = await api<OrderViewShape>(stack, "GET", `/orders/${order.id}`, {
      token: customer.token
    })
    expectOk(preViewRes, "get order after rejected signatures")
    assertCondition(
      preViewRes.body.order.status === "pending_payment",
      `order must remain pending_payment, got ${preViewRes.body.order.status}`
    )
    assertCondition(
      preViewRes.body.payment !== null && preViewRes.body.payment.status === "initiated",
      `payment must remain initiated, got ${JSON.stringify(preViewRes.body.payment)}`
    )
    const preExportRes = await api<ExportBundleShape>(
      stack,
      "GET",
      `/merchant/export?from=0&to=${Date.now() + 60_000}`,
      { token: merchantAdmin.token }
    )
    expectOk(preExportRes, "export after rejected signatures")
    const preBundle = preExportRes.body
    assertCondition(
      preBundle.payments.filter((payment) => payment.orderId === order.id).length === 1 &&
        preBundle.payments.find((payment) => payment.orderId === order.id)?.status === "initiated",
      "payment must still be initiated in export"
    )
    assertCondition(preBundle.ledgerTransactions.length === 0, "no ledger transaction after rejected callbacks")
    assertCondition(preBundle.ledgerEntries.length === 0, "no ledger entries after rejected callbacks")
    assertCondition(preBundle.shipments.length === 0, "no shipment after rejected callbacks")
    assertCondition(preBundle.channelTransactions.length === 0, "no channel txn after rejected callbacks")

    console.log("[payment-callback] building 100 shuffled duplicate/out-of-order callback deliveries")
    const deck: Array<CallbackPayloadShape> = []
    for (let index = 0; index < 34; index += 1) deck.push(createdPayload)
    for (let index = 0; index < 33; index += 1) deck.push(paidPayload)
    for (let index = 0; index < 33; index += 1) deck.push(capturedPayload)
    assertCondition(deck.length === 100, "callback deck must have 100 entries")
    let seed = 0x1a2b3c4d
    const nextRandom = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 0x1_0000_0000
    }
    for (let index = deck.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(nextRandom() * (index + 1))
      const current = deck[index]
      const other = deck[swapIndex]
      if (current === undefined || other === undefined) continue
      deck[index] = other
      deck[swapIndex] = current
    }
    const deliveries = deck.map((payload) => ({
      payload,
      signature: signWebhook(stack.webhookSecret, payload)
    }))

    let releaseGate: () => void = () => {}
    const gate = new Promise<void>((resolveGate) => {
      releaseGate = resolveGate
    })
    const tasks = deliveries.map(async (delivery): Promise<DeliveryResult> => {
      await gate
      const result = await api<unknown>(
        stack,
        "POST",
        "/payments/callback/mock",
        {
          body: delivery.payload,
          headers: { "x-signature": delivery.signature }
        }
      )
      return { status: result.status, body: result.body, text: result.text }
    })
    releaseGate()
    const results = await Promise.all(tasks)

    const statusCounts: Record<string, number> = {}
    for (const result of results) {
      const key = String(result.status)
      statusCounts[key] = (statusCounts[key] ?? 0) + 1
    }
    const failedDeliveries = results.filter((result) => !isAcceptedCallback(result.status))
    assertCondition(
      failedDeliveries.length === 0,
      `all 100 callback deliveries must be 2xx, failed=${failedDeliveries.length}: ${failedDeliveries.slice(0, 5).map((item) => `${item.status} ${item.text}`).join(" | ")}`
    )
    console.log(`[payment-callback] delivery status counts: ${JSON.stringify(statusCounts)}`)

    const outcomeCounts: Record<string, number> = {}
    const appliedEventIds: Array<string> = []
    for (const result of results) {
      assertCondition(
        isCallbackResultShape(result.body),
        `callback response body must be a CallbackResult, got ${result.text}`
      )
      const body = result.body
      outcomeCounts[body.outcome] = (outcomeCounts[body.outcome] ?? 0) + 1
      for (const eventId of body.appliedEventIds) appliedEventIds.push(eventId)
    }
    const distinctApplied = [...new Set(appliedEventIds)].sort()
    const expectedEventIds = [
      createdPayload.eventId,
      paidPayload.eventId,
      capturedPayload.eventId
    ].sort()
    assertCondition(
      appliedEventIds.length === 3,
      `exactly 3 applied event ids expected across responses, got ${appliedEventIds.length}`
    )
    assertCondition(
      JSON.stringify(distinctApplied) === JSON.stringify(expectedEventIds),
      `applied event ids must be exactly the 3 callbacks, got ${JSON.stringify(distinctApplied)}`
    )
    const appliedResponses = outcomeCounts["applied"] ?? 0
    const bufferedResponses = outcomeCounts["buffered"] ?? 0
    const duplicateResponses = outcomeCounts["duplicate"] ?? 0
    const staleResponses = outcomeCounts["stale"] ?? 0
    assertCondition(appliedResponses + bufferedResponses === 3, `applied+buffered must be 3, got ${JSON.stringify(outcomeCounts)}`)
    assertCondition(duplicateResponses === 97, `duplicate outcomes must be 97, got ${duplicateResponses}`)
    assertCondition(staleResponses === 0, `stale outcomes must be 0, got ${staleResponses}`)
    console.log(`[payment-callback] outcomes: ${JSON.stringify(outcomeCounts)}`)

    const finalView = await pollUntil(
      async () => {
        const res = await api<OrderViewShape>(stack, "GET", `/orders/${order.id}`, {
          token: customer.token
        })
        if (res.status !== 200) return undefined
        return res.body
      },
      (view) =>
        view.order.status === "fulfilling" &&
        view.payment?.status === "captured" &&
        view.shipment !== null,
      { timeoutMs: 10_000, intervalMs: 100, label: "order fulfilling with shipment and captured payment" }
    )
    assertCondition(finalView.order.id === order.id, "order view id matches")
    assertCondition(finalView.payment !== null, "order view payment exists")
    assertCondition(finalView.payment.status === "captured", "order view payment captured")
    assertCondition(finalView.shipment !== null, "order view shipment exists")

    const exportRes = await api<ExportBundleShape>(
      stack,
      "GET",
      `/merchant/export?from=0&to=${Date.now() + 60_000}`,
      { token: merchantAdmin.token }
    )
    expectOk(exportRes, "export bundle after callbacks")
    const bundle = exportRes.body

    const orderPayments = bundle.payments.filter((payment) => payment.orderId === order.id)
    assertCondition(orderPayments.length === 1, `exactly 1 payment expected, got ${orderPayments.length}`)
    const exportedPayment = orderPayments[0]
    assertCondition(exportedPayment !== undefined, "exported payment exists")
    assertCondition(exportedPayment.status === "captured", `payment must be captured, got ${exportedPayment.status}`)
    assertCondition(exportedPayment.amountCents === amountCents, "exported payment amount matches")

    const orderShipments = bundle.shipments.filter((shipment) => shipment.orderId === order.id)
    assertCondition(orderShipments.length === 1, `exactly 1 shipment expected, got ${orderShipments.length}`)

    const paymentTxns = bundle.ledgerTransactions.filter(
      (txn) => txn.orderId === order.id && txn.kind === "payment"
    )
    assertCondition(paymentTxns.length === 1, `exactly 1 payment ledger transaction expected, got ${paymentTxns.length}`)
    const ledgerTxn = paymentTxns[0]
    assertCondition(ledgerTxn !== undefined, "ledger transaction exists")
    assertCondition(ledgerTxn.amountCents === amountCents, "ledger transaction amount matches")
    assertCondition(ledgerTxn.paymentId === paymentId, "ledger transaction references payment")

    const entries = bundle.ledgerEntries.filter((entry) => entry.transactionId === ledgerTxn.id)
    assertCondition(entries.length >= 2, `ledger entries expected at least 2, got ${entries.length}`)
    let debitTotal = 0
    let creditTotal = 0
    for (const entry of entries) {
      assertCondition(entry.amountCents > 0, "ledger entry amount must be positive")
      if (entry.direction === "debit") debitTotal += entry.amountCents
      else if (entry.direction === "credit") creditTotal += entry.amountCents
      else assertCondition(false, `unexpected ledger direction ${entry.direction}`)
    }
    const ledgerBalanced = debitTotal === creditTotal && debitTotal === amountCents
    assertCondition(
      ledgerBalanced,
      `ledger must balance to ${amountCents}, debit=${debitTotal}, credit=${creditTotal}`
    )
    const userEntry = entries.find((entry) => entry.account === "user_payment")
    assertCondition(userEntry !== undefined, "user_payment entry must exist")
    assertCondition(userEntry.direction === "debit" && userEntry.amountCents === amountCents, "user_payment debit amount")
    const commissionEntry = entries.find((entry) => entry.account === "platform_commission")
    assertCondition(commissionEntry !== undefined, "platform_commission entry must exist")
    assertCondition(
      commissionEntry.direction === "credit" && commissionEntry.amountCents === expectedCommissionCents,
      `platform_commission must credit ${expectedCommissionCents}, got ${commissionEntry.direction} ${commissionEntry.amountCents}`
    )
    const receivableEntry = entries.find((entry) => entry.account === "merchant_receivable")
    assertCondition(receivableEntry !== undefined, "merchant_receivable entry must exist")
    assertCondition(
      receivableEntry.direction === "credit" && receivableEntry.amountCents === expectedReceivableCents,
      `merchant_receivable must credit ${expectedReceivableCents}, got ${receivableEntry.direction} ${receivableEntry.amountCents}`
    )
    assertCondition(entries.length === 3, `expected 3 ledger entries, got ${entries.length}`)

    const paymentChannelTxns = bundle.channelTransactions.filter(
      (txn) => txn.orderId === order.id && txn.kind === "payment"
    )
    assertCondition(
      paymentChannelTxns.length === 1,
      `exactly 1 payment channel transaction expected, got ${paymentChannelTxns.length}`
    )
    const channelTxn = paymentChannelTxns[0]
    assertCondition(channelTxn !== undefined, "channel transaction exists")
    assertCondition(channelTxn.amountCents === amountCents, "channel transaction amount matches")

    const exportedOrder = bundle.orders.find((candidate) => candidate.id === order.id)
    assertCondition(exportedOrder !== undefined, "exported order must exist")
    assertCondition(exportedOrder.status === "fulfilling", `exported order status must be fulfilling, got ${exportedOrder.status}`)
    assertCondition(exportedOrder.commissionCents === expectedCommissionCents, "order commission matches split")

    await archiveResult("payment-callback", {
      scenario: "100 concurrent duplicate/out-of-order/signed callback deliveries for one payment via HTTP",
      callbackDeliveries: 100,
      badSignatureRejected: true,
      missingSignatureRejected: true,
      badSignatureStatus: badSignatureRes.status,
      missingSignatureStatus: missingSignatureRes.status,
      allAccepted: true,
      deliveryStatusCounts: statusCounts,
      outcomes: outcomeCounts,
      appliedEvents: distinctApplied.length,
      ledgerPostings: paymentTxns.length,
      ledgerBalanced,
      amountCents,
      commissionCents: expectedCommissionCents,
      receivableCents: expectedReceivableCents,
      shipmentCount: orderShipments.length,
      channelPaymentTxns: paymentChannelTxns.length,
      orderStatus: exportedOrder.status,
      paymentStatus: exportedPayment.status
    })
  } finally {
    await stack.stop()
  }
}

main().then(
  () => {
    process.exit(0)
  },
  (error: unknown) => {
    console.error(error)
    process.exit(1)
  }
)
