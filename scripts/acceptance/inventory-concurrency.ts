import {
  api,
  archiveResult,
  assertCondition,
  expectOk,
  login,
  SEED_ADMIN,
  startStack,
  uniqueSuffix,
  type Stack
} from "./support/harness.ts"

interface TenantShape {
  readonly id: string
  readonly slug: string
  readonly name: string
  readonly kind: string
  readonly status: string
}

interface ProvisionResultShape {
  readonly tenant: TenantShape
  readonly adminUserId: string
  readonly created: boolean
}

interface WarehouseShape {
  readonly id: string
  readonly tenantId: string
  readonly code: string
  readonly name: string
}

interface SkuShape {
  readonly id: string
  readonly tenantId: string
  readonly productId: string
  readonly code: string
  readonly name: string
  readonly priceCents: number
  readonly currency: string
}

interface ProductWithSkusShape {
  readonly id: string
  readonly tenantId: string
  readonly title: string
  readonly status: string
  readonly skus: ReadonlyArray<SkuShape>
}

interface InventoryLevelShape {
  readonly tenantId: string
  readonly skuId: string
  readonly warehouseId: string
  readonly onHand: number
  readonly reserved: number
  readonly available: number
}

interface CartViewShape {
  readonly cart: {
    readonly id: string
  }
  readonly subtotalCents: number
}

interface OrderShape {
  readonly id: string
  readonly tenantId: string
  readonly customerId: string
  readonly status: string
  readonly payableCents: number
  readonly paidCents: number
}

interface InventoryMovementShape {
  readonly id: string
  readonly tenantId: string
  readonly skuId: string
  readonly warehouseId: string
  readonly orderId: string | null
  readonly type: string
  readonly qty: number
  readonly onHandAfter: number
  readonly reservedAfter: number
  readonly availableAfter: number
}

interface ExportBundleShape {
  readonly tenantId: string
  readonly orders: ReadonlyArray<OrderShape>
  readonly inventoryMovements: ReadonlyArray<InventoryMovementShape>
}

interface CustomerSession {
  readonly index: number
  readonly token: string
  readonly cartId: string
  readonly email: string
}

interface CheckoutAttempt {
  readonly index: number
  readonly status: number
  readonly body: unknown
  readonly text: string
}

const isOrderShape = (value: unknown): value is OrderShape => {
  if (typeof value !== "object" || value === null) return false
  return (
    "id" in value &&
    typeof value.id === "string" &&
    "status" in value &&
    typeof value.status === "string"
  )
}

const stockSnapshot = (level: InventoryLevelShape): Record<string, number> => ({
  onHand: level.onHand,
  reserved: level.reserved,
  available: level.available
})

const main = async (): Promise<void> => {
  const stack: Stack = await startStack()
  try {
    const suffix = uniqueSuffix()
    const platform = await login(stack, SEED_ADMIN.username, SEED_ADMIN.password)

    const slug = `race-${suffix}`
    const adminEmail = `admin-${suffix}@race.test`
    const adminPassword = "race-admin-pass"
    console.log(`[inventory] provisioning merchant ${slug}`)
    const provision = await api<ProvisionResultShape>(stack, "POST", "/platform/tenants", {
      token: platform.token,
      body: {
        slug,
        name: `Race Merchant ${suffix}`,
        adminEmail,
        adminName: "Race Admin",
        adminPassword,
        idempotencyKey: `prov-${slug}`
      }
    })
    expectOk(provision, "provision merchant")
    const merchantTenantId = provision.body.tenant.id
    const merchantAdmin = await login(stack, adminEmail, adminPassword)

    const warehouseRes = await api<WarehouseShape>(stack, "POST", "/merchant/warehouses", {
      token: merchantAdmin.token,
      body: { code: `WH-${suffix}`, name: "Race Warehouse" }
    })
    expectOk(warehouseRes, "create warehouse")
    const warehouse = warehouseRes.body

    const productRes = await api<ProductWithSkusShape>(stack, "POST", "/merchant/products", {
      token: merchantAdmin.token,
      body: {
        title: `Last Unit Product ${suffix}`,
        description: "inventory race product",
        categoryId: "cat-general-default",
        idempotencyKey: `prod-${suffix}`
      }
    })
    expectOk(productRes, "create product")
    const product = productRes.body

    const skuCode = `SKU-RACE-${suffix}`
    const addSkuRes = await api<ProductWithSkusShape>(
      stack,
      "POST",
      `/merchant/products/${product.id}/skus`,
      {
        token: merchantAdmin.token,
        body: { code: skuCode, name: "Last Unit SKU", priceCents: 10000, currency: "CNY" }
      }
    )
    expectOk(addSkuRes, "add sku")
    const sku = addSkuRes.body.skus.find((candidate) => candidate.code === skuCode)
    assertCondition(sku !== undefined, "added sku must exist in product response")
    const skuId = sku.id

    const submitRes = await api(stack, "POST", `/merchant/products/${product.id}/submit`, {
      token: merchantAdmin.token
    })
    expectOk(submitRes, "submit product")
    const reviewRes = await api(stack, "POST", `/platform/products/${product.id}/review`, {
      token: platform.token,
      body: { decision: "approved", note: "ok" }
    })
    expectOk(reviewRes, "approve product")

    const receiveRes = await api<InventoryLevelShape>(stack, "POST", "/merchant/inventory/receive", {
      token: merchantAdmin.token,
      body: {
        skuId,
        warehouseId: warehouse.id,
        quantity: 1,
        idempotencyKey: `recv-${suffix}`
      }
    })
    expectOk(receiveRes, "receive stock")
    const stockBefore = stockSnapshot(receiveRes.body)
    assertCondition(stockBefore["onHand"] === 1, "initial onHand must be 1")
    assertCondition(stockBefore["available"] === 1, "initial available must be 1")
    assertCondition(merchantTenantId === provision.body.tenant.id, "merchant tenant id stable")
    console.log(`[inventory] stock before race: ${JSON.stringify(stockBefore)}`)

    console.log("[inventory] registering 100 customers and preparing carts")
    const customers: Array<CustomerSession> = []
    for (let index = 0; index < 100; index += 1) {
      const email = `race-${index}-${suffix}@test.local`
      const registerRes = await api(stack, "POST", "/auth/register-customer", {
        headers: { "x-tenant": slug },
        body: { email, name: `Race Customer ${index}`, password: "customer-pass-123" }
      })
      expectOk(registerRes, `register customer ${index}`)
      const customerLogin = await login(stack, email, "customer-pass-123")
      const cartRes = await api<CartViewShape>(stack, "GET", "/carts/current", {
        token: customerLogin.token
      })
      expectOk(cartRes, `get cart ${index}`)
      const cartId = cartRes.body.cart.id
      const addItemRes = await api<CartViewShape>(
        stack,
        "POST",
        `/carts/${cartId}/items`,
        {
          token: customerLogin.token,
          body: { skuId, qty: 1 }
        }
      )
      expectOk(addItemRes, `add item ${index}`)
      customers.push({ index, token: customerLogin.token, cartId, email })
    }
    console.log(`[inventory] prepared ${customers.length} carts; firing concurrent checkouts`)

    let releaseGate: () => void = () => {}
    const gate = new Promise<void>((resolveGate) => {
      releaseGate = resolveGate
    })
    const tasks = customers.map(async (customer): Promise<CheckoutAttempt> => {
      await gate
      const result = await api<unknown>(
        stack,
        "POST",
        `/carts/${customer.cartId}/checkout`,
        {
          token: customer.token,
          body: {
            idempotencyKey: `race-${suffix}-${customer.index}`,
            couponCode: null
          }
        }
      )
      return { index: customer.index, status: result.status, body: result.body, text: result.text }
    })
    releaseGate()
    const attempts = await Promise.all(tasks)

    const statusCounts: Record<string, number> = {}
    for (const attempt of attempts) {
      const key = String(attempt.status)
      statusCounts[key] = (statusCounts[key] ?? 0) + 1
    }
    const successes = attempts.filter((attempt) => attempt.status >= 200 && attempt.status < 300)
    const rejected = attempts.filter((attempt) => attempt.status >= 400 && attempt.status < 500)
    const serverErrors = attempts.filter((attempt) => attempt.status >= 500)
    console.log(`[inventory] checkout status counts: ${JSON.stringify(statusCounts)}`)

    assertCondition(
      serverErrors.length === 0,
      `no 5xx responses expected, got ${serverErrors.length}: ${serverErrors.slice(0, 3).map((item) => `${item.status} ${item.text}`).join(" | ")}`
    )
    assertCondition(
      successes.length === 1,
      `exactly 1 checkout must succeed, got ${successes.length}`
    )
    assertCondition(rejected.length === 99, `exactly 99 checkouts must be rejected 4xx, got ${rejected.length}`)
    const successAttempt = successes[0]
    assertCondition(successAttempt !== undefined, "success attempt must exist")
    assertCondition(
      isOrderShape(successAttempt.body),
      "successful checkout body must be an order"
    )
    const createdOrder = successAttempt.body
    assertCondition(createdOrder.status === "pending_payment", `order must be pending_payment, got ${createdOrder.status}`)
    const orderId = createdOrder.id

    const inventoryRes = await api<{ readonly levels: ReadonlyArray<InventoryLevelShape> }>(
      stack,
      "GET",
      "/merchant/inventory",
      { token: merchantAdmin.token }
    )
    expectOk(inventoryRes, "get merchant inventory after race")
    const afterLevel = inventoryRes.body.levels.find(
      (level) => level.skuId === skuId && level.warehouseId === warehouse.id
    )
    assertCondition(afterLevel !== undefined, "inventory level must exist after race")
    const stockAfter = stockSnapshot(afterLevel)
    assertCondition(stockAfter["onHand"] === 1, `onHand must remain 1, got ${afterLevel.onHand}`)
    assertCondition(stockAfter["available"] === 0, `available must be 0, got ${afterLevel.available}`)
    assertCondition(afterLevel.available >= 0, "available stock must not be negative")

    const ordersRes = await api<{ readonly orders: ReadonlyArray<OrderShape> }>(
      stack,
      "GET",
      "/merchant/orders",
      { token: merchantAdmin.token }
    )
    expectOk(ordersRes, "get merchant orders")
    assertCondition(ordersRes.body.orders.length === 1, `merchant must have exactly 1 order, got ${ordersRes.body.orders.length}`)
    assertCondition(ordersRes.body.orders[0]?.id === orderId, "merchant order must be the race winner")
    assertCondition(
      ordersRes.body.orders.every((order) => order.status === "pending_payment"),
      "race order must stay pending_payment"
    )

    const futureMs = Date.now() + 60_000
    const exportRes = await api<ExportBundleShape>(
      stack,
      "GET",
      `/merchant/export?from=0&to=${futureMs}`,
      { token: merchantAdmin.token }
    )
    expectOk(exportRes, "get merchant export")
    const bundle = exportRes.body
    assertCondition(bundle.tenantId === merchantTenantId, "export bundle tenant matches merchant")
    assertCondition(bundle.orders.length === 1, `export must contain exactly 1 order, got ${bundle.orders.length}`)
    assertCondition(
      bundle.orders.every((order) => order.tenantId === merchantTenantId),
      "export orders belong to merchant"
    )
    const negativeMovement = bundle.inventoryMovements.find(
      (movement) =>
        movement.availableAfter < 0 ||
        movement.onHandAfter < 0 ||
        movement.reservedAfter < 0
    )
    assertCondition(negativeMovement === undefined, `negative inventory movement found: ${JSON.stringify(negativeMovement)}`)
    const reserveMovement = bundle.inventoryMovements.find(
      (movement) => movement.orderId === orderId && movement.type === "reserve"
    )
    assertCondition(reserveMovement !== undefined, "expected a reserve movement for winning order")
    assertCondition(reserveMovement.qty === 1, "reserve movement qty must be 1")

    await archiveResult("inventory-concurrency", {
      scenario: "100 concurrent checkouts for last unit via HTTP",
      concurrency: 100,
      successes: successes.length,
      rejected: rejected.length,
      statusCounts,
      stockBefore,
      stockAfter,
      negativeStock: false,
      ordersCreated: bundle.orders.length,
      movementsCount: bundle.inventoryMovements.length,
      invariantOk: true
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
