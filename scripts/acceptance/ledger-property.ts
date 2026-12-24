import {
  balancesFromEntries,
  entriesBalanced,
  paymentEntries,
  refundReversal,
  type LedgerAccount,
  type LedgerEntryDraft
} from "../../packages/effect-ts/src/domain/ledger.ts"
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

interface AccountNets {
  userPayment: number
  platformCommission: number
  merchantReceivable: number
  refund: number
}

interface SimOrder {
  paidCents: number
  commissionCents: number
  refundedCents: number
  refundedCommissionCents: number
  refundedReceivableCents: number
  nets: AccountNets
}

const ledgerAccounts: ReadonlyArray<LedgerAccount> = [
  "user_payment",
  "platform_commission",
  "merchant_receivable",
  "refund"
]

const zeroNets = (): AccountNets => ({
  userPayment: 0,
  platformCommission: 0,
  merchantReceivable: 0,
  refund: 0
})

const applyEntry = (nets: AccountNets, entry: LedgerEntryDraft): void => {
  const signed = entry.direction === "debit" ? entry.amountCents : -entry.amountCents
  switch (entry.account) {
    case "user_payment":
      nets.userPayment += signed
      break
    case "platform_commission":
      nets.platformCommission += signed
      break
    case "merchant_receivable":
      nets.merchantReceivable += signed
      break
    case "refund":
      nets.refund += signed
      break
  }
}

const sumDebits = (entries: ReadonlyArray<LedgerEntryDraft>): number =>
  entries.reduce((total, entry) => total + (entry.direction === "debit" ? entry.amountCents : 0), 0)

const sumCredits = (entries: ReadonlyArray<LedgerEntryDraft>): number =>
  entries.reduce((total, entry) => total + (entry.direction === "credit" ? entry.amountCents : 0), 0)

const mulberry32 = (seed: number): (() => number) => {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const randomInt = (rng: () => number, minInclusive: number, maxInclusive: number): number =>
  minInclusive + Math.floor(rng() * (maxInclusive - minInclusive + 1))

interface PropertyOutcome {
  readonly randomOps: number
  readonly simulatedOrders: number
  readonly simulatedPayments: number
  readonly simulatedRefunds: number
  readonly conservationChecks: number
  readonly violations: number
}

const runLedgerProperty = (): PropertyOutcome => {
  const rng = mulberry32(0x5eed1234)
  const targetOps = 120_000
  const orders: Array<SimOrder> = []
  const active: Array<number> = []
  const globalNets = zeroNets()
  let ops = 0
  let payments = 0
  let refunds = 0
  let checks = 0
  let nextNewOrderAt = 1

  const check = (condition: boolean, message: string): void => {
    checks += 1
    if (!condition) throw new Error(`ledger property violation at op ${ops}: ${message}`)
  }

  const accountBalance = (nets: AccountNets, account: LedgerAccount): number => {
    switch (account) {
      case "user_payment":
        return nets.userPayment
      case "platform_commission":
        return nets.platformCommission
      case "merchant_receivable":
        return nets.merchantReceivable
      case "refund":
        return nets.refund
    }
  }

  const verifyGlobalAccount = (account: LedgerAccount): void => {
    let expected = 0
    for (const order of orders) expected += accountBalance(order.nets, account)
    const actual = accountBalance(globalNets, account)
    check(actual === expected, `global ${account} net ${actual} != aggregate ${expected}`)
    check(Number.isSafeInteger(actual), `global ${account} net not safe integer`)
  }

  const verifyOrder = (order: SimOrder, orderId: number): void => {
    const nets = order.nets
    for (const account of ledgerAccounts) {
      check(Number.isSafeInteger(accountBalance(nets, account)), `order ${orderId} ${account} not integer`)
    }
    check(nets.userPayment === order.paidCents, `order ${orderId} user_payment ${nets.userPayment} != paid ${order.paidCents}`)
    check(
      nets.platformCommission === -(order.commissionCents - order.refundedCommissionCents),
      `order ${orderId} platform_commission ${nets.platformCommission} != -(commission-refundedCommission)`
    )
    const receivableOriginal = order.paidCents - order.commissionCents
    const receivableRefunded = order.refundedCents - order.refundedCommissionCents
    check(
      nets.merchantReceivable === -(receivableOriginal - receivableRefunded),
      `order ${orderId} merchant_receivable ${nets.merchantReceivable} inconsistent`
    )
    check(
      nets.merchantReceivable === -((order.paidCents - order.commissionCents) - (order.refundedCents - order.refundedCommissionCents)),
      `order ${orderId} merchant_receivable explicit mismatch`
    )
    check(nets.refund === -order.refundedCents, `order ${orderId} refund ${nets.refund} != -${order.refundedCents}`)
    check(
      nets.userPayment + nets.platformCommission + nets.merchantReceivable + nets.refund === 0,
      `order ${orderId} nets do not sum to zero`
    )
    check(order.refundedCents <= order.paidCents, `order ${orderId} refunded > paid`)
    check(order.refundedCommissionCents <= order.commissionCents, `order ${orderId} refundedCommission > commission`)
    check(
      order.refundedReceivableCents <= order.paidCents - order.commissionCents,
      `order ${orderId} refundedReceivable > receivable`
    )
    check(
      order.refundedCommissionCents + order.refundedReceivableCents === order.refundedCents,
      `order ${orderId} refund split sum mismatch`
    )
  }

  const openOrder = (): void => {
    const amountCents = randomInt(rng, 1, 1_000_000)
    const commissionBps = randomInt(rng, 0, 10000)
    const split = paymentEntries(amountCents, commissionBps)
    check(split !== undefined, `paymentEntries returned undefined for amount=${amountCents} bps=${commissionBps}`)
    if (split === undefined) return
    const expectedCommission = Number((BigInt(amountCents) * BigInt(commissionBps)) / BigInt(10000))
    check(split.commissionCents === expectedCommission, `split commission ${split.commissionCents} != ${expectedCommission}`)
    check(split.receivableCents === amountCents - expectedCommission, `split receivable mismatch`)
    check(split.entries.length >= 2, `split entries too short`)
    check(entriesBalanced(split.entries), `payment entries not balanced for amount=${amountCents} bps=${commissionBps}`)
    const debit = sumDebits(split.entries)
    const credit = sumCredits(split.entries)
    check(debit === credit, `payment entries debit ${debit} != credit ${credit}`)
    check(debit === amountCents, `payment entries total ${debit} != amount ${amountCents}`)
    const balanceView = balancesFromEntries(split.entries)
    check(balanceView.userPayment === amountCents, `balancesFromEntries userPayment mismatch`)
    check(balanceView.platformCommission === -expectedCommission, `balancesFromEntries commission mismatch`)
    check(balanceView.merchantReceivable === -(amountCents - expectedCommission), `balancesFromEntries receivable mismatch`)
    for (const entry of split.entries) {
      check(Number.isSafeInteger(entry.amountCents) && entry.amountCents > 0, "payment entry amount not positive integer")
    }
    const order: SimOrder = {
      paidCents: amountCents,
      commissionCents: expectedCommission,
      refundedCents: 0,
      refundedCommissionCents: 0,
      refundedReceivableCents: 0,
      nets: zeroNets()
    }
    for (const entry of split.entries) {
      applyEntry(order.nets, entry)
      applyEntry(globalNets, entry)
    }
    orders.push(order)
    active.push(orders.length - 1)
    payments += 1
    verifyOrder(order, orders.length - 1)
    check(
      globalNets.userPayment + globalNets.platformCommission + globalNets.merchantReceivable + globalNets.refund === 0,
      "global debit-credit sum not zero after payment"
    )
  }

  const refundOrder = (): void => {
    const pick = randomInt(rng, 0, active.length - 1)
    const orderIndex = active[pick]
    if (orderIndex === undefined) throw new Error("active order index missing")
    const order = orders[orderIndex]
    if (order === undefined) throw new Error("active order missing")
    const remaining = order.paidCents - order.refundedCents
    check(remaining > 0, `active order ${orderIndex} has remaining ${remaining}`)
    const fullRefund = rng() < 0.15
    const refundAmountCents = fullRefund ? remaining : randomInt(rng, 1, remaining)
    const reversal = refundReversal({
      paidCents: order.paidCents,
      commissionCents: order.commissionCents,
      refundedCents: order.refundedCents,
      refundedCommissionCents: order.refundedCommissionCents,
      refundedReceivableCents: order.refundedReceivableCents,
      refundAmountCents
    })
    check(reversal !== undefined, `refundReversal returned undefined for order ${orderIndex}`)
    if (reversal === undefined) return
    check(reversal.refundCents === refundAmountCents, `reversal refundCents ${reversal.refundCents} != ${refundAmountCents}`)
    check(Number.isSafeInteger(reversal.commissionReversalCents), "commission reversal not integer")
    check(Number.isSafeInteger(reversal.receivableReversalCents), "receivable reversal not integer")
    check(reversal.commissionReversalCents >= 0, `negative commission reversal ${reversal.commissionReversalCents}`)
    check(reversal.receivableReversalCents >= 0, `negative receivable reversal ${reversal.receivableReversalCents}`)
    check(
      reversal.commissionReversalCents + reversal.receivableReversalCents === refundAmountCents,
      "reversal pieces do not sum to refund amount"
    )
    const cumulativeRefunded = order.refundedCents + refundAmountCents
    const targetCommission = Number((BigInt(order.commissionCents) * BigInt(cumulativeRefunded)) / BigInt(order.paidCents))
    const targetReceivable = cumulativeRefunded - targetCommission
    const nextCommission = order.refundedCommissionCents + reversal.commissionReversalCents
    const nextReceivable = order.refundedReceivableCents + reversal.receivableReversalCents
    check(nextCommission === targetCommission, `cumulative commission reversal ${nextCommission} != target ${targetCommission}`)
    check(nextReceivable === targetReceivable, `cumulative receivable reversal ${nextReceivable} != target ${targetReceivable}`)
    check(entriesBalanced(reversal.entries), `refund entries not balanced for order ${orderIndex}`)
    const debit = sumDebits(reversal.entries)
    const credit = sumCredits(reversal.entries)
    check(debit === credit, `refund entries debit ${debit} != credit ${credit}`)
    check(debit === refundAmountCents, `refund entries total ${debit} != amount ${refundAmountCents}`)
    for (const entry of reversal.entries) {
      check(Number.isSafeInteger(entry.amountCents) && entry.amountCents > 0, "refund entry amount not positive integer")
    }
    const refundEntry = reversal.entries.find((entry) => entry.account === "refund")
    check(refundEntry !== undefined && refundEntry.direction === "credit" && refundEntry.amountCents === refundAmountCents, "refund credit leg mismatch")
    for (const entry of reversal.entries) {
      applyEntry(order.nets, entry)
      applyEntry(globalNets, entry)
    }
    order.refundedCents = cumulativeRefunded
    order.refundedCommissionCents = nextCommission
    order.refundedReceivableCents = nextReceivable
    refunds += 1
    verifyOrder(order, orderIndex)
    check(
      globalNets.userPayment + globalNets.platformCommission + globalNets.merchantReceivable + globalNets.refund === 0,
      "global debit-credit sum not zero after refund"
    )
    if (order.refundedCents === order.paidCents) {
      const last = active.pop()
      if (last !== undefined && pick < active.length) active[pick] = last
    }
  }

  while (ops < targetOps) {
    ops += 1
    if (ops === 1 || ops >= nextNewOrderAt || active.length === 0) {
      openOrder()
      nextNewOrderAt = ops + randomInt(rng, 2, 20)
    } else {
      refundOrder()
    }
    for (const account of ledgerAccounts) {
      verifyGlobalAccount(account)
    }
  }

  for (const [index, order] of orders.entries()) verifyOrder(order, index)
  check(
    globalNets.userPayment + globalNets.platformCommission + globalNets.merchantReceivable + globalNets.refund === 0,
    "final global debit-credit sum not zero"
  )

  return {
    randomOps: ops,
    simulatedOrders: orders.length,
    simulatedPayments: payments,
    simulatedRefunds: refunds,
    conservationChecks: checks,
    violations: 0
  }
}

interface ProvisionResult {
  readonly tenant: { readonly id: string; readonly slug: string }
}

interface LoginShape {
  readonly token: string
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
  readonly onHand: number
  readonly reserved: number
  readonly available: number
}

interface ActorShape {
  readonly userId: string
  readonly tenantId: string
  readonly roles: ReadonlyArray<string>
}

interface CartViewShape {
  readonly cart: { readonly id: string }
  readonly subtotalCents: number
}

interface OrderShape {
  readonly id: string
  readonly status: string
  readonly createdAtMs: number
  readonly paidCents: number
  readonly commissionCents: number
  readonly refundedCents: number
  readonly refundedCommissionCents: number
  readonly refundedReceivableCents: number
}

interface PaymentShape {
  readonly id: string
  readonly orderId: string
  readonly status: string
  readonly amountCents: number
  readonly capturedAtMs: number | null
}

interface RefundShape {
  readonly id: string
  readonly orderId: string
  readonly amountCents: number
  readonly status: string
  readonly reason: string
  readonly createdAtMs: number
}

interface OrderViewShape {
  readonly order: OrderShape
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
  readonly amountCents: number
  readonly createdAtMs: number
}

interface LedgerEntryShape {
  readonly transactionId: string
  readonly account: string
  readonly direction: string
  readonly amountCents: number
}

interface ChannelTransactionShape {
  readonly orderId: string
  readonly kind: string
  readonly amountCents: number
  readonly createdAtMs: number
}

interface ExportBundleShape {
  readonly tenantId: string
  readonly orders: ReadonlyArray<OrderShape>
  readonly payments: ReadonlyArray<PaymentShape>
  readonly refunds: ReadonlyArray<RefundShape>
  readonly ledgerTransactions: ReadonlyArray<LedgerTransactionShape>
  readonly ledgerEntries: ReadonlyArray<LedgerEntryShape>
  readonly channelTransactions: ReadonlyArray<ChannelTransactionShape>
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
  readonly exceptions: ReadonlyArray<{ readonly id: string; readonly kind: string; readonly orderId: string }>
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

const placeAndCapture = async (
  stack: Stack,
  customerToken: string,
  skuId: string,
  suffix: string,
  sequence: number
): Promise<{ readonly order: OrderShape; readonly payment: PaymentShape }> => {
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
    body: { idempotencyKey: `chk-${suffix}-${sequence}`, couponCode: null }
  })
  expectStatus(checkoutResult, 200, "checkout")
  const order = checkoutResult.body
  assertCondition(order.refundedCents === 0, "fresh order has no refunds")
  const payResult = await api<PaymentShape>(stack, "POST", `/orders/${order.id}/pay`, {
    token: customerToken,
    body: { idempotencyKey: `pay-${suffix}-${sequence}` }
  })
  expectStatus(payResult, 200, "pay order")
  const payment = payResult.body
  const confirmResult = await api<{ readonly payment: PaymentShape }>(
    stack,
    "POST",
    `/mock-payments/${payment.id}/confirm`,
    { token: customerToken }
  )
  expectStatus(confirmResult, 200, "confirm mock payment")
  assertCondition(confirmResult.body.payment.status === "captured", "mock payment captured")
  const view = await pollUntil(
    async () => {
      const result = await api<OrderViewShape>(stack, "GET", `/orders/${order.id}`, { token: customerToken })
      if (result.status !== 200) return undefined
      return result.body
    },
    (value) => value.order.status === "fulfilling" && value.shipment !== null,
    { timeoutMs: 15_000, intervalMs: 100, label: `order ${order.id} captured and fulfilling` }
  )
  assertCondition(view.payment !== null && view.payment.status === "captured", "order view shows captured payment")
  return { order: view.order, payment }
}

const runReconciliationAcceptance = async (): Promise<Record<string, unknown>> => {
  const stack = await startStack()
  try {
    const platformLogin = await login(stack, SEED_ADMIN.username, SEED_ADMIN.password)
    const platformToken = platformLogin.token
    const suffix = uniqueSuffix()
    const slug = `ledger-${suffix}`
    const adminEmail = `admin-${suffix}@ledger.test`
    const adminPassword = "ledger-admin-pass"
    const provisionResult = await api<ProvisionResult>(stack, "POST", "/platform/tenants", {
      token: platformToken,
      body: {
        slug,
        name: `Ledger Merchant ${suffix}`,
        adminEmail,
        adminName: "Ledger Admin",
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
      body: { code: `WH-${suffix}`, name: "Main Warehouse" }
    })
    expectOk(warehouseResult, "create warehouse")
    const warehouseId = warehouseResult.body.id

    const productResult = await api<ProductWithSkusShape>(stack, "POST", "/merchant/products", {
      token: merchantToken,
      body: {
        title: "Reconciliation Widget",
        description: "widget for ledger check",
        categoryId: "cat-general-default",
        idempotencyKey: `prod-${suffix}`
      }
    })
    expectOk(productResult, "create product")
    const productId = productResult.body.id

    const skuResult = await api<ProductWithSkusShape>(stack, "POST", `/merchant/products/${productId}/skus`, {
      token: merchantToken,
      body: { code: `SKU-${suffix}`, name: "Widget", priceCents: 5000, currency: "CNY" }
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
    assertCondition(receiveResult.body.onHand === 10, "received onHand is 10")

    const customerEmail = `cust-${suffix}@ledger.test`
    const customerPassword = "customer-pass"
    const registerResult = await api<ActorShape>(stack, "POST", "/auth/register-customer", {
      headers: { "x-tenant": slug },
      body: { email: customerEmail, name: "Ledger Customer", password: customerPassword }
    })
    expectOk(registerResult, "register customer")
    const customerLogin = await api<LoginShape>(stack, "POST", "/auth/login", {
      body: { username: customerEmail, password: customerPassword }
    })
    expectStatus(customerLogin, 200, "customer login")
    const customerToken = customerLogin.body.token

    const first = await placeAndCapture(stack, customerToken, skuId, suffix, 1)
    const second = await placeAndCapture(stack, customerToken, skuId, suffix, 2)
    const partialRefundResult = await api<RefundResultShape>(stack, "POST", `/merchant/orders/${second.order.id}/refund`, {
      token: merchantToken,
      body: { reason: "partial", amountCents: 1000, idempotencyKey: `ref-${suffix}-2` }
    })
    expectStatus(partialRefundResult, 200, "partial refund order2")
    assertCondition(partialRefundResult.body.refund.status === "succeeded", "partial refund succeeded")
    assertCondition(partialRefundResult.body.refund.amountCents === 1000, "partial refund amount 1000")
    const secondRefund = partialRefundResult.body.refund

    const third = await placeAndCapture(stack, customerToken, skuId, suffix, 3)
    const fullRefundResult = await api<RefundResultShape>(stack, "POST", `/merchant/orders/${third.order.id}/refund`, {
      token: merchantToken,
      body: { reason: "full", amountCents: null, idempotencyKey: `ref-${suffix}-3` }
    })
    expectStatus(fullRefundResult, 200, "full refund order3")
    assertCondition(fullRefundResult.body.refund.status === "succeeded", "full refund succeeded")
    assertCondition(fullRefundResult.body.refund.amountCents === 5000, "full refund amount 5000")
    const thirdRefund = fullRefundResult.body.refund
    assertCondition(fullRefundResult.body.order.status === "refunded", "order3 status refunded")

    const dates = [
      utcDate(first.order.createdAtMs),
      utcDate(second.order.createdAtMs),
      utcDate(third.order.createdAtMs),
      utcDate(secondRefund.createdAtMs),
      utcDate(thirdRefund.createdAtMs),
      utcDate(first.payment.capturedAtMs ?? first.order.createdAtMs),
      utcDate(second.payment.capturedAtMs ?? second.order.createdAtMs),
      utcDate(third.payment.capturedAtMs ?? third.order.createdAtMs)
    ]
    const businessDate = dates[0]
    if (businessDate === undefined || dates.some((date) => date !== businessDate)) {
      throw new Error(`events crossed UTC day boundary: dates=${JSON.stringify(dates)}`)
    }

    const toMs = Date.now() + 86_400_000
    const exportResult = await api<ExportBundleShape>(stack, "GET", `/merchant/export?from=0&to=${toMs}`, {
      token: merchantToken
    })
    expectStatus(exportResult, 200, "merchant export")
    const bundle = exportResult.body
    assertCondition(bundle.tenantId === tenant.id, "export tenant matches")
    assertCondition(bundle.orders.length === 3, `export has 3 orders, got ${bundle.orders.length}`)
    assertCondition(bundle.payments.length === 3, `export has 3 payments, got ${bundle.payments.length}`)
    assertCondition(bundle.refunds.length === 2, `export has 2 refunds, got ${bundle.refunds.length}`)

    const channelNetByOrder = (orderId: string): number =>
      bundle.channelTransactions
        .filter((transaction) => transaction.orderId === orderId)
        .reduce((total, transaction) => total + transaction.amountCents, 0)

    const ledgerNetByOrder = (orderId: string): number =>
      bundle.ledgerTransactions
        .filter((transaction) => transaction.orderId === orderId)
        .reduce((total, transaction) => total + (transaction.kind === "payment" ? transaction.amountCents : -transaction.amountCents), 0)

    const ordersNetByOrder = (orderId: string): number => {
      const captured = bundle.payments
        .filter((payment) => payment.orderId === orderId && payment.capturedAtMs !== null)
        .reduce((total, payment) => total + payment.amountCents, 0)
      const refunded = bundle.refunds
        .filter((refund) => refund.orderId === orderId)
        .reduce((total, refund) => total + refund.amountCents, 0)
      return captured - refunded
    }

    const expectedNets = new Map<string, number>([
      [first.order.id, 5000],
      [second.order.id, 4000],
      [third.order.id, 0]
    ])
    for (const order of bundle.orders) {
      const expected = expectedNets.get(order.id)
      assertCondition(expected !== undefined, `unexpected exported order ${order.id}`)
      const channelNet = channelNetByOrder(order.id)
      const ledgerNet = ledgerNetByOrder(order.id)
      const ordersNet = ordersNetByOrder(order.id)
      assertCondition(channelNet === expected, `channel net for order ${order.id} is ${channelNet}, expected ${expected}`)
      assertCondition(ledgerNet === expected, `ledger net for order ${order.id} is ${ledgerNet}, expected ${expected}`)
      assertCondition(ordersNet === expected, `orders net for order ${order.id} is ${ordersNet}, expected ${expected}`)
    }

    const runResult = await api<{ readonly runs: ReadonlyArray<ReconciliationRunShape> }>(
      stack,
      "POST",
      "/platform/reconciliation/run",
      { token: platformToken, body: { date: businessDate } }
    )
    expectStatus(runResult, 200, "run reconciliation")
    const run = runResult.body.runs.find((candidate) => candidate.tenantId === tenant.id)
    assertCondition(run !== undefined, "reconciliation run for merchant exists")
    assertCondition(run.status === "matched", `reconciliation status ${run.status} expected matched`)
    assertCondition(run.exceptionCount === 0, `reconciliation exceptionCount ${run.exceptionCount}`)
    assertCondition(run.channelNetCents === 9000, `channelNetCents ${run.channelNetCents} expected 9000`)
    assertCondition(run.ledgerNetCents === 9000, `ledgerNetCents ${run.ledgerNetCents} expected 9000`)
    assertCondition(run.ordersNetCents === 9000, `ordersNetCents ${run.ordersNetCents} expected 9000`)

    const detailResult = await api<ReconciliationDetailShape>(
      stack,
      "GET",
      `/platform/reconciliation/runs/${run.id}`,
      { token: platformToken }
    )
    expectStatus(detailResult, 200, "get reconciliation run detail")
    const detail = detailResult.body
    assertCondition(detail.exceptions.length === 0, `detail has ${detail.exceptions.length} exceptions`)
    assertCondition(detail.settlement.commissionCents === 450, `settlement commission ${detail.settlement.commissionCents} expected 450`)
    assertCondition(detail.settlement.refundCents === 6000, `settlement refunds ${detail.settlement.refundCents} expected 6000`)
    assertCondition(detail.settlement.merchantNetCents === 8550, `settlement merchantNet ${detail.settlement.merchantNetCents} expected 8550`)
    assertCondition(detail.settlement.settlementCycle === "T+1", `settlement cycle ${detail.settlement.settlementCycle} expected T+1`)
    assertCondition(detail.settlement.businessDate === businessDate, "settlement businessDate matches")
    assertCondition(
      detail.settlement.merchantNetCents === run.ordersNetCents - detail.settlement.commissionCents,
      "settlement merchantNet == ordersNet - commission"
    )

    return {
      reconciliation: {
        status: run.status,
        exceptions: detail.exceptions.length,
        channelNetCents: run.channelNetCents,
        ledgerNetCents: run.ledgerNetCents,
        ordersNetCents: run.ordersNetCents,
        settlement: {
          settlementCycle: detail.settlement.settlementCycle,
          businessDate: detail.settlement.businessDate,
          nextSettlementDate: detail.settlement.nextSettlementDate,
          merchantNetCents: detail.settlement.merchantNetCents,
          commissionCents: detail.settlement.commissionCents,
          refundCents: detail.settlement.refundCents
        }
      }
    }
  } finally {
    await stack.stop()
  }
}

const main = async (): Promise<void> => {
  console.log("=== ledger-property: pure conversation property over randomized operations ===")
  const property = runLedgerProperty()
  console.log(
    `pure property complete: ops=${property.randomOps} orders=${property.simulatedOrders} payments=${property.simulatedPayments} refunds=${property.simulatedRefunds} checks=${property.conservationChecks}`
  )
  console.log("=== ledger-property: real-stack payment/refund reconciliation parity ===")
  const reconciliation = await runReconciliationAcceptance()
  console.log("real-stack reconciliation parity complete")
  const result: Record<string, unknown> = {
    randomOps: property.randomOps,
    simulatedOrders: property.simulatedOrders,
    simulatedPayments: property.simulatedPayments,
    simulatedRefunds: property.simulatedRefunds,
    conservationChecks: property.conservationChecks,
    violations: property.violations,
    ...reconciliation
  }
  await archiveResult("ledger-property", result)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exit(1)
})
