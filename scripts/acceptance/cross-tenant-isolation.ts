import {
  api,
  archiveResult,
  assertCondition,
  expectOk,
  login,
  pollUntil,
  SEED_ADMIN,
  SEED_SUPPORT,
  startStack,
  uniqueSuffix,
  type HttpResult,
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
}

interface OrderShape {
  readonly id: string
  readonly tenantId: string
  readonly customerId: string
  readonly status: string
  readonly payableCents: number
}

interface PaymentShape {
  readonly id: string
  readonly tenantId: string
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
  } | null
  readonly shipment: {
    readonly id: string
    readonly status: string
  } | null
}

interface MockConfirmShape {
  readonly payment: PaymentShape
  readonly outcomes: ReadonlyArray<unknown>
}

interface ReconciliationRunShape {
  readonly id: string
  readonly tenantId: string
  readonly businessDate: string
  readonly status: string
  readonly exceptionCount: number
}

interface OutboxEventShape {
  readonly id: string
  readonly tenantId: string
  readonly eventId: string
  readonly eventType: string
  readonly aggregateType: string
  readonly aggregateId: string
  readonly status: string
}

interface ConfigViewShape {
  readonly defaults: ReadonlyArray<unknown>
  readonly overrides: ReadonlyArray<unknown>
  readonly effective: {
    readonly commissionBps: number
    readonly settlementCycle: string
  }
}

interface ConfigUpdateShape {
  readonly overrides: ReadonlyArray<unknown>
  readonly effective: {
    readonly commissionBps: number
    readonly settlementCycle: string
  }
}

interface ExportBundleShape {
  readonly tenantId: string
  readonly orders: ReadonlyArray<OrderShape>
  readonly orderItems: ReadonlyArray<{ readonly tenantId: string; readonly orderId: string }>
  readonly payments: ReadonlyArray<PaymentShape>
  readonly refunds: ReadonlyArray<{ readonly tenantId: string; readonly orderId: string }>
  readonly shipments: ReadonlyArray<{ readonly tenantId: string; readonly orderId: string }>
  readonly ledgerTransactions: ReadonlyArray<{ readonly tenantId: string; readonly orderId: string }>
  readonly ledgerEntries: ReadonlyArray<{ readonly tenantId: string; readonly transactionId: string }>
  readonly inventoryMovements: ReadonlyArray<{ readonly tenantId: string; readonly orderId: string | null }>
  readonly channelTransactions: ReadonlyArray<{ readonly tenantId: string; readonly orderId: string }>
}

interface MerchantSide {
  readonly label: string
  readonly tenantId: string
  readonly slug: string
  readonly adminEmail: string
  readonly adminPassword: string
  readonly adminToken: string
  readonly customerEmail: string
  readonly customerPassword: string
  readonly customerToken: string
  readonly warehouseId: string
  readonly productId: string
  readonly productTitle: string
  readonly skuId: string
  readonly skuCode: string
  readonly orderId: string
  readonly paymentId: string
  readonly orderStatus: string
}

interface CaseRecord {
  readonly case: string
  readonly method: string
  readonly path: string
  readonly status: number
  readonly rejected: boolean
}

interface CaseSpec {
  readonly name: string
  readonly method: string
  readonly path: string
  readonly token: string
  readonly tenant?: string
  readonly body?: unknown
}

const CUSTOMER_PASSWORD = "customer-pass-123"

const setupMerchant = async (input: {
  readonly stack: Stack
  readonly platformToken: string
  readonly suffix: string
  readonly label: string
  readonly priceCents: number
}): Promise<MerchantSide> => {
  const { stack, platformToken, suffix, label, priceCents } = input
  const slug = `iso-${label}-${suffix}`
  const adminEmail = `admin-${label}-${suffix}@iso.test`
  const adminPassword = `admin-pass-${label}`
  console.log(`[isolation] provisioning merchant ${slug}`)
  const provisionRes = await api<ProvisionResultShape>(stack, "POST", "/platform/tenants", {
    token: platformToken,
    body: {
      slug,
      name: `Isolation ${label} ${suffix}`,
      adminEmail,
      adminName: `Isolation ${label}`,
      adminPassword,
      idempotencyKey: `prov-${slug}`
    }
  })
  expectOk(provisionRes, `provision merchant ${label}`)
  const tenantId = provisionRes.body.tenant.id
  const adminLogin = await login(stack, adminEmail, adminPassword)
  const adminToken = adminLogin.token

  const warehouseRes = await api<WarehouseShape>(stack, "POST", "/merchant/warehouses", {
    token: adminToken,
    body: { code: `WH-${label}-${suffix}`, name: `${label} Warehouse` }
  })
  expectOk(warehouseRes, `create warehouse ${label}`)
  const warehouse = warehouseRes.body

  const productTitle = `Isolation Product ${label} ${suffix}`
  const productRes = await api<ProductWithSkusShape>(stack, "POST", "/merchant/products", {
    token: adminToken,
    body: {
      title: productTitle,
      description: `product for ${label}`,
      categoryId: "cat-general-default",
      idempotencyKey: `prod-${label}-${slug}`
    }
  })
  expectOk(productRes, `create product ${label}`)
  const product = productRes.body

  const skuCode = `SKU-${label}-${suffix}`
  const skuRes = await api<ProductWithSkusShape>(
    stack,
    "POST",
    `/merchant/products/${product.id}/skus`,
    {
      token: adminToken,
      body: { code: skuCode, name: `${label} SKU`, priceCents, currency: "CNY" }
    }
  )
  expectOk(skuRes, `add sku ${label}`)
  const sku = skuRes.body.skus.find((candidate) => candidate.code === skuCode)
  assertCondition(sku !== undefined, `added sku ${label} must exist`)

  const submitRes = await api(stack, "POST", `/merchant/products/${product.id}/submit`, {
    token: adminToken
  })
  expectOk(submitRes, `submit product ${label}`)
  const reviewRes = await api<ProductWithSkusShape>(
    stack,
    "POST",
    `/platform/products/${product.id}/review`,
    {
      token: platformToken,
      body: { decision: "approved", note: "ok" }
    }
  )
  expectOk(reviewRes, `approve product ${label}`)
  assertCondition(reviewRes.body.status === "approved", `product ${label} must be approved`)

  const receiveRes = await api<InventoryLevelShape>(stack, "POST", "/merchant/inventory/receive", {
    token: adminToken,
    body: {
      skuId: sku.id,
      warehouseId: warehouse.id,
      quantity: 5,
      idempotencyKey: `recv-${slug}`
    }
  })
  expectOk(receiveRes, `receive stock ${label}`)

  const customerEmail = `customer-${label}-${suffix}@iso.test`
  const registerRes = await api(stack, "POST", "/auth/register-customer", {
    headers: { "x-tenant": slug },
    body: { email: customerEmail, name: `${label} Customer`, password: CUSTOMER_PASSWORD }
  })
  expectOk(registerRes, `register customer ${label}`)
  const customerLogin = await login(stack, customerEmail, CUSTOMER_PASSWORD)
  const customerToken = customerLogin.token

  const cartRes = await api<CartViewShape>(stack, "GET", "/carts/current", { token: customerToken })
  expectOk(cartRes, `get cart ${label}`)
  const cartId = cartRes.body.cart.id
  const addItemRes = await api<CartViewShape>(stack, "POST", `/carts/${cartId}/items`, {
    token: customerToken,
    body: { skuId: sku.id, qty: 1 }
  })
  expectOk(addItemRes, `add cart item ${label}`)

  const checkoutRes = await api<OrderShape>(stack, "POST", `/carts/${cartId}/checkout`, {
    token: customerToken,
    body: { idempotencyKey: `checkout-${label}-${suffix}`, couponCode: null }
  })
  expectOk(checkoutRes, `checkout ${label}`)
  const order = checkoutRes.body

  const payRes = await api<PaymentShape>(stack, "POST", `/orders/${order.id}/pay`, {
    token: customerToken,
    body: { idempotencyKey: `pay-${label}-${suffix}` }
  })
  expectOk(payRes, `pay order ${label}`)
  const payment = payRes.body
  assertCondition(payment.status === "initiated", `payment ${label} starts initiated`)
  assertCondition(payment.orderId === order.id, `payment ${label} belongs to order`)

  const confirmRes = await api<MockConfirmShape>(
    stack,
    "POST",
    `/mock-payments/${payment.id}/confirm`,
    { token: customerToken }
  )
  expectOk(confirmRes, `confirm mock payment ${label}`)
  assertCondition(confirmRes.body.payment.status === "captured", `payment ${label} must be captured`)

  const view = await pollUntil(
    async () => {
      const res = await api<OrderViewShape>(stack, "GET", `/orders/${order.id}`, {
        token: customerToken
      })
      if (res.status !== 200) return undefined
      return res.body
    },
    (candidate) =>
      candidate.order.status === "fulfilling" &&
      candidate.shipment !== null &&
      candidate.payment?.status === "captured",
    { timeoutMs: 10_000, intervalMs: 100, label: `merchant ${label} order fulfilling with shipment` }
  )
  console.log(`[isolation] merchant ${label} ready: tenant=${tenantId} order=${order.id} status=${view.order.status}`)

  return {
    label,
    tenantId,
    slug,
    adminEmail,
    adminPassword,
    adminToken,
    customerEmail,
    customerPassword: CUSTOMER_PASSWORD,
    customerToken,
    warehouseId: warehouse.id,
    productId: product.id,
    productTitle,
    skuId: sku.id,
    skuCode,
    orderId: order.id,
    paymentId: payment.id,
    orderStatus: view.order.status
  }
}

const main = async (): Promise<void> => {
  const stack: Stack = await startStack()
  try {
    const suffix = uniqueSuffix()
    const platform = await login(stack, SEED_ADMIN.username, SEED_ADMIN.password)
    const support = await login(stack, SEED_SUPPORT.username, SEED_SUPPORT.password)

    const sideA = await setupMerchant({
      stack,
      platformToken: platform.token,
      suffix,
      label: "a",
      priceCents: 10000
    })
    const sideB = await setupMerchant({
      stack,
      platformToken: platform.token,
      suffix,
      label: "b",
      priceCents: 10000
    })

    const configARes = await api<ConfigViewShape>(stack, "GET", "/merchant/config", {
      token: sideA.adminToken
    })
    expectOk(configARes, "get A config before override")
    const defaultCommissionBps = configARes.body.effective.commissionBps
    const setARes = await api<ConfigUpdateShape>(
      stack,
      "PUT",
      "/merchant/config/commission_bps",
      { token: sideA.adminToken, body: { value: 600 } }
    )
    expectOk(setARes, "set A commission override")
    assertCondition(setARes.body.effective.commissionBps === 600, "A commission override must be 600")
    const configAAfterRes = await api<ConfigViewShape>(stack, "GET", "/merchant/config", {
      token: sideA.adminToken
    })
    expectOk(configAAfterRes, "get A config after override")
    const aEffectiveBps = configAAfterRes.body.effective.commissionBps
    assertCondition(aEffectiveBps === 600, "A effective config must reflect override 600")
    const configBRes = await api<ConfigViewShape>(stack, "GET", "/merchant/config", {
      token: sideB.adminToken
    })
    expectOk(configBRes, "get B config")
    const bEffectiveBpsBefore = configBRes.body.effective.commissionBps
    assertCondition(bEffectiveBpsBefore === defaultCommissionBps, "B config must stay at default")
    assertCondition(aEffectiveBps !== bEffectiveBpsBefore, "A and B effective configs differ")

    const businessDate = new Date().toISOString().slice(0, 10)
    console.log(`[isolation] running reconciliation for ${businessDate}`)
    const reconRunRes = await api<{ readonly runs: ReadonlyArray<ReconciliationRunShape> }>(
      stack,
      "POST",
      "/platform/reconciliation/run",
      { token: platform.token, body: { date: businessDate } }
    )
    expectOk(reconRunRes, "run daily reconciliation")
    const runsRes = await api<{ readonly runs: ReadonlyArray<ReconciliationRunShape> }>(
      stack,
      "GET",
      `/platform/reconciliation/runs?date=${businessDate}`,
      { token: platform.token }
    )
    expectOk(runsRes, "list platform reconciliation runs")
    const runA = runsRes.body.runs.find(
      (run) => run.tenantId === sideA.tenantId && run.businessDate === businessDate
    )
    const runB = runsRes.body.runs.find(
      (run) => run.tenantId === sideB.tenantId && run.businessDate === businessDate
    )
    assertCondition(runA !== undefined, "run for tenant A must exist")
    assertCondition(runB !== undefined, "run for tenant B must exist")

    const outboxBRes = await api<{ readonly events: ReadonlyArray<OutboxEventShape> }>(
      stack,
      "GET",
      `/platform/outbox?tenantId=${encodeURIComponent(sideB.tenantId)}`,
      { token: platform.token }
    )
    expectOk(outboxBRes, "list B outbox events")
    const outboxBEvents = outboxBRes.body.events
    assertCondition(outboxBEvents.length > 0, "B must have outbox events")
    assertCondition(
      outboxBEvents.every((event) => event.tenantId === sideB.tenantId),
      "B outbox query must only return B events"
    )
    const outboxBIdsBefore = [...outboxBEvents.map((event) => event.id)].sort()
    const outboxBEventId =
      outboxBEvents.find((event) => event.aggregateId === sideB.orderId)?.id ?? outboxBEvents[0]?.id
    assertCondition(outboxBEventId !== undefined, "B outbox event id must exist")

    const bProductBeforeRes = await api<ProductWithSkusShape>(
      stack,
      "GET",
      `/merchant/products/${sideB.productId}`,
      { token: sideB.adminToken }
    )
    expectOk(bProductBeforeRes, "get B product before cases")
    const bProductStatusBefore = bProductBeforeRes.body.status
    const bSkuCountBefore = bProductBeforeRes.body.skus.length
    const bProductTitleBefore = bProductBeforeRes.body.title

    const bOrdersBeforeRes = await api<{ readonly orders: ReadonlyArray<OrderShape> }>(
      stack,
      "GET",
      "/merchant/orders",
      { token: sideB.adminToken }
    )
    expectOk(bOrdersBeforeRes, "list B orders before cases")
    const bOrdersBefore = bOrdersBeforeRes.body.orders
    assertCondition(bOrdersBefore.length === 1, "B should have exactly 1 order before cases")
    const bOrderStatusBefore = bOrdersBefore[0]?.status
    assertCondition(bOrderStatusBefore === "fulfilling", "B order should be fulfilling before cases")

    const bInventoryBeforeRes = await api<{ readonly levels: ReadonlyArray<InventoryLevelShape> }>(
      stack,
      "GET",
      "/merchant/inventory",
      { token: sideB.adminToken }
    )
    expectOk(bInventoryBeforeRes, "list B inventory before cases")
    const bInventoryBefore = bInventoryBeforeRes.body.levels
      .map((level) => `${level.skuId}|${level.warehouseId}|${level.onHand}|${level.reserved}|${level.available}`)
      .sort()

    const futureMs = Date.now() + 60_000
    const caseSpecs: ReadonlyArray<CaseSpec> = [
      {
        name: "read_cross_tenant_order_by_id",
        method: "GET",
        path: `/merchant/orders/${sideB.orderId}`,
        token: sideA.adminToken
      },
      {
        name: "list_cross_tenant_orders_via_header",
        method: "GET",
        path: "/merchant/orders",
        token: sideA.adminToken,
        tenant: sideB.slug
      },
      {
        name: "read_cross_tenant_product_by_id",
        method: "GET",
        path: `/merchant/products/${sideB.productId}`,
        token: sideA.adminToken
      },
      {
        name: "list_cross_tenant_products_via_header",
        method: "GET",
        path: "/merchant/products",
        token: sideA.adminToken,
        tenant: sideB.slug
      },
      {
        name: "submit_cross_tenant_product",
        method: "POST",
        path: `/merchant/products/${sideB.productId}/submit`,
        token: sideA.adminToken
      },
      {
        name: "create_product_in_tenant_b_via_header",
        method: "POST",
        path: "/merchant/products",
        token: sideA.adminToken,
        tenant: sideB.slug,
        body: {
          title: "hack",
          description: "cross tenant write attempt",
          categoryId: "cat-general-default",
          idempotencyKey: `hack-prod-${suffix}`
        }
      },
      {
        name: "add_sku_to_cross_tenant_product",
        method: "POST",
        path: `/merchant/products/${sideB.productId}/skus`,
        token: sideA.adminToken,
        body: { code: `HACK-${suffix}`, name: "hack sku", priceCents: 1, currency: "CNY" }
      },
      {
        name: "receive_stock_into_cross_tenant_inventory",
        method: "POST",
        path: "/merchant/inventory/receive",
        token: sideA.adminToken,
        body: {
          skuId: sideB.skuId,
          warehouseId: sideB.warehouseId,
          quantity: 1,
          idempotencyKey: `hack-recv-${suffix}`
        }
      },
      {
        name: "list_cross_tenant_inventory_via_header",
        method: "GET",
        path: "/merchant/inventory",
        token: sideA.adminToken,
        tenant: sideB.slug
      },
      {
        name: "list_cross_tenant_reconciliation_runs_via_header",
        method: "GET",
        path: "/merchant/reconciliation/runs",
        token: sideA.adminToken,
        tenant: sideB.slug
      },
      {
        name: "read_cross_tenant_reconciliation_run_by_id",
        method: "GET",
        path: `/merchant/reconciliation/runs/${runB.id}`,
        token: sideA.adminToken
      },
      {
        name: "list_cross_tenant_outbox_via_header",
        method: "GET",
        path: "/merchant/outbox",
        token: sideA.adminToken,
        tenant: sideB.slug
      },
      {
        name: "read_cross_tenant_config_via_header",
        method: "GET",
        path: "/merchant/config",
        token: sideA.adminToken,
        tenant: sideB.slug
      },
      {
        name: "write_cross_tenant_config_via_header",
        method: "PUT",
        path: "/merchant/config/commission_bps",
        token: sideA.adminToken,
        tenant: sideB.slug,
        body: { value: 1 }
      },
      {
        name: "export_cross_tenant_bundle_via_header",
        method: "GET",
        path: `/merchant/export?from=0&to=${futureMs}`,
        token: sideA.adminToken,
        tenant: sideB.slug
      },
      {
        name: "refund_cross_tenant_order",
        method: "POST",
        path: `/merchant/orders/${sideB.orderId}/refund`,
        token: sideA.adminToken,
        body: {
          reason: "full",
          amountCents: null,
          idempotencyKey: `hack-refund-${suffix}`
        }
      },
      {
        name: "deliver_cross_tenant_order",
        method: "POST",
        path: `/merchant/orders/${sideB.orderId}/deliver`,
        token: sideA.adminToken,
        body: { carrier: "SF Express", trackingNo: "SF-CROSS-1" }
      },
      {
        name: "customer_read_cross_tenant_order_merchant_route",
        method: "GET",
        path: `/merchant/orders/${sideB.orderId}`,
        token: sideA.customerToken
      },
      {
        name: "customer_read_cross_tenant_order_customer_route",
        method: "GET",
        path: `/orders/${sideB.orderId}`,
        token: sideA.customerToken
      },
      {
        name: "merchant_admin_read_platform_audit_logs",
        method: "GET",
        path: "/platform/audit-logs?limit=10",
        token: sideA.adminToken
      },
      {
        name: "support_run_platform_reconciliation_rbac_denied",
        method: "POST",
        path: "/platform/reconciliation/run",
        token: support.token,
        body: { date: "2026-01-01" }
      },
      {
        name: "support_provision_tenant_rbac_denied",
        method: "POST",
        path: "/platform/tenants",
        token: support.token,
        body: {
          slug: `rbac-${suffix}`,
          name: "RBAC Probe",
          adminEmail: `rbac-${suffix}@iso.test`,
          adminName: "RBAC Probe",
          adminPassword: "rbac-pass-123",
          idempotencyKey: `rbac-${suffix}`
        }
      }
    ]

    const caseRecords: Array<CaseRecord> = []
    const allowedCases: Array<CaseRecord> = []
    for (const spec of caseSpecs) {
      const result: HttpResult = await api(stack, spec.method, spec.path, {
        token: spec.token,
        ...(spec.tenant !== undefined ? { tenant: spec.tenant } : {}),
        ...(spec.body !== undefined ? { body: spec.body } : {})
      })
      const rejected = result.status >= 400 && result.status < 500
      const record: CaseRecord = {
        case: spec.name,
        method: spec.method,
        path: spec.path,
        status: result.status,
        rejected
      }
      caseRecords.push(record)
      if (!rejected) {
        allowedCases.push(record)
        console.error(`[isolation] cross-tenant case NOT rejected: ${spec.name} -> ${result.status} ${result.text}`)
      }
    }
    console.log(`[isolation] executed ${caseRecords.length} cross-tenant cases`)

    const rejectedCount = caseRecords.filter((record) => record.rejected).length
    assertCondition(
      caseRecords.length >= 10,
      `expected at least 10 isolation cases, got ${caseRecords.length}`
    )
    assertCondition(
      allowedCases.length === 0,
      `cross-tenant cases must all be rejected, allowed: ${JSON.stringify(allowedCases)}`
    )
    assertCondition(
      rejectedCount === caseRecords.length,
      `rejectedCount ${rejectedCount} must equal casesTotal ${caseRecords.length}`
    )

    console.log("[isolation] verifying no partial writes to tenant B")
    const bProductAfterRes = await api<ProductWithSkusShape>(
      stack,
      "GET",
      `/merchant/products/${sideB.productId}`,
      { token: sideB.adminToken }
    )
    expectOk(bProductAfterRes, "get B product after cases")
    const bProductAfter = bProductAfterRes.body
    assertCondition(bProductAfter.status === bProductStatusBefore, "B product status must be unchanged")
    assertCondition(bProductAfter.status === "approved", "B product must remain approved")
    assertCondition(bProductAfter.title === bProductTitleBefore, "B product title must be unchanged")
    assertCondition(bProductAfter.skus.length === bSkuCountBefore, "B product sku count must be unchanged")
    assertCondition(
      bProductAfter.skus.every((sku) => !sku.code.startsWith("HACK-")),
      "no hack sku may be added to B product"
    )

    const bProductsAfterRes = await api<{ readonly products: ReadonlyArray<ProductWithSkusShape> }>(
      stack,
      "GET",
      "/merchant/products",
      { token: sideB.adminToken }
    )
    expectOk(bProductsAfterRes, "list B products after cases")
    assertCondition(
      bProductsAfterRes.body.products.length === 1,
      `B should still have exactly 1 product, got ${bProductsAfterRes.body.products.length}`
    )
    assertCondition(
      bProductsAfterRes.body.products.every(
        (product) =>
          product.tenantId === sideB.tenantId &&
          product.title !== "hack" &&
          !product.title.toLowerCase().includes("hack")
      ),
      "no hack product may exist in tenant B"
    )

    const bOrdersAfterRes = await api<{ readonly orders: ReadonlyArray<OrderShape> }>(
      stack,
      "GET",
      "/merchant/orders",
      { token: sideB.adminToken }
    )
    expectOk(bOrdersAfterRes, "list B orders after cases")
    const bOrdersAfter = bOrdersAfterRes.body.orders
    assertCondition(bOrdersAfter.length === bOrdersBefore.length, "B order count must be unchanged")
    const bOrderAfter = bOrdersAfter.find((order) => order.id === sideB.orderId)
    assertCondition(bOrderAfter !== undefined, "B order must still exist")
    assertCondition(bOrderAfter.status === bOrderStatusBefore, "B order status must be unchanged")

    const bConfigAfterRes = await api<ConfigViewShape>(stack, "GET", "/merchant/config", {
      token: sideB.adminToken
    })
    expectOk(bConfigAfterRes, "get B config after cases")
    assertCondition(
      bConfigAfterRes.body.effective.commissionBps === bEffectiveBpsBefore,
      `B commission must remain ${bEffectiveBpsBefore}, got ${bConfigAfterRes.body.effective.commissionBps}`
    )

    const bInventoryAfterRes = await api<{ readonly levels: ReadonlyArray<InventoryLevelShape> }>(
      stack,
      "GET",
      "/merchant/inventory",
      { token: sideB.adminToken }
    )
    expectOk(bInventoryAfterRes, "list B inventory after cases")
    const bInventoryAfter = bInventoryAfterRes.body.levels
      .map((level) => `${level.skuId}|${level.warehouseId}|${level.onHand}|${level.reserved}|${level.available}`)
      .sort()
    assertCondition(
      JSON.stringify(bInventoryAfter) === JSON.stringify(bInventoryBefore),
      `B inventory changed: before=${JSON.stringify(bInventoryBefore)} after=${JSON.stringify(bInventoryAfter)}`
    )

    const outboxBAfterRes = await api<{ readonly events: ReadonlyArray<OutboxEventShape> }>(
      stack,
      "GET",
      `/platform/outbox?tenantId=${encodeURIComponent(sideB.tenantId)}`,
      { token: platform.token }
    )
    expectOk(outboxBAfterRes, "list B outbox after cases")
    const outboxBIdsAfter = [...outboxBAfterRes.body.events.map((event) => event.id)].sort()
    assertCondition(
      JSON.stringify(outboxBIdsAfter) === JSON.stringify(outboxBIdsBefore),
      "B outbox event set must be unchanged"
    )

    const ownOrderRes = await api<OrderViewShape>(
      stack,
      "GET",
      `/merchant/orders/${sideA.orderId}`,
      { token: sideA.adminToken }
    )
    expectOk(ownOrderRes, "A admin reads own order")
    assertCondition(ownOrderRes.body.order.id === sideA.orderId, "own order id matches")
    assertCondition(ownOrderRes.body.order.tenantId === sideA.tenantId, "own order tenant matches")

    console.log("[isolation] running non-leak aggregate checks for tenant A")
    const leaks: Array<string> = []
    const checkNames: Array<string> = []
    const check = (name: string, condition: boolean, detail: string): void => {
      checkNames.push(name)
      if (!condition) leaks.push(`${name}: ${detail}`)
    }
    const bundleFuture = Date.now() + 60_000

    const aOrdersRes = await api<{ readonly orders: ReadonlyArray<OrderShape> }>(
      stack,
      "GET",
      "/merchant/orders",
      { token: sideA.adminToken }
    )
    expectOk(aOrdersRes, "list A orders")
    const aOrders = aOrdersRes.body.orders
    check(
      "a_orders_only_tenant_a",
      aOrders.length > 0 && aOrders.every((order) => order.tenantId === sideA.tenantId),
      `orders=${JSON.stringify(aOrders.map((order) => ({ id: order.id, tenantId: order.tenantId })))}`
    )
    check(
      "a_orders_exclude_b_order",
      aOrders.every((order) => order.id !== sideB.orderId),
      `found B order ${sideB.orderId} in A orders`
    )
    check(
      "a_orders_include_own_order",
      aOrders.some((order) => order.id === sideA.orderId),
      "A own order missing from A orders"
    )

    const aProductsRes = await api<{ readonly products: ReadonlyArray<ProductWithSkusShape> }>(
      stack,
      "GET",
      "/merchant/products",
      { token: sideA.adminToken }
    )
    expectOk(aProductsRes, "list A products")
    const aProducts = aProductsRes.body.products
    check(
      "a_products_only_tenant_a",
      aProducts.length > 0 && aProducts.every((product) => product.tenantId === sideA.tenantId),
      `products=${JSON.stringify(aProducts.map((product) => ({ id: product.id, tenantId: product.tenantId })))}`
    )
    check(
      "a_products_exclude_b_product",
      aProducts.every((product) => product.id !== sideB.productId),
      `found B product ${sideB.productId} in A products`
    )
    check(
      "a_products_include_own_product",
      aProducts.some((product) => product.id === sideA.productId),
      "A own product missing from A products"
    )

    const aInventoryRes = await api<{ readonly levels: ReadonlyArray<InventoryLevelShape> }>(
      stack,
      "GET",
      "/merchant/inventory",
      { token: sideA.adminToken }
    )
    expectOk(aInventoryRes, "list A inventory")
    const aLevels = aInventoryRes.body.levels
    check(
      "a_inventory_only_tenant_a",
      aLevels.length > 0 && aLevels.every((level) => level.tenantId === sideA.tenantId),
      `levels=${JSON.stringify(aLevels)}`
    )
    check(
      "a_inventory_exclude_b_assets",
      aLevels.every((level) => level.skuId !== sideB.skuId && level.warehouseId !== sideB.warehouseId),
      `found B sku ${sideB.skuId} or warehouse ${sideB.warehouseId} in A inventory`
    )
    check(
      "a_inventory_include_own_sku",
      aLevels.some((level) => level.skuId === sideA.skuId && level.warehouseId === sideA.warehouseId),
      "A own inventory level missing"
    )

    const aExportRes = await api<ExportBundleShape>(
      stack,
      "GET",
      `/merchant/export?from=0&to=${bundleFuture}`,
      { token: sideA.adminToken }
    )
    expectOk(aExportRes, "export A bundle")
    const bundle = aExportRes.body
    check("a_export_bundle_tenant_a", bundle.tenantId === sideA.tenantId, `bundle tenant=${bundle.tenantId}`)
    const tenantScopedCollections: ReadonlyArray<{
      readonly name: string
      readonly items: ReadonlyArray<{ readonly tenantId: string }>
    }> = [
      { name: "orders", items: bundle.orders },
      { name: "orderItems", items: bundle.orderItems },
      { name: "payments", items: bundle.payments },
      { name: "refunds", items: bundle.refunds },
      { name: "shipments", items: bundle.shipments },
      { name: "ledgerTransactions", items: bundle.ledgerTransactions },
      { name: "ledgerEntries", items: bundle.ledgerEntries },
      { name: "inventoryMovements", items: bundle.inventoryMovements },
      { name: "channelTransactions", items: bundle.channelTransactions }
    ]
    for (const collection of tenantScopedCollections) {
      check(
        `a_export_${collection.name}_only_tenant_a`,
        collection.items.every((item) => item.tenantId === sideA.tenantId),
        `${collection.name} contains foreign tenant objects: ${JSON.stringify(collection.items.filter((item) => item.tenantId !== sideA.tenantId))}`
      )
    }
    check(
      "a_export_no_b_entities",
      bundle.orders.every((order) => order.id !== sideB.orderId) &&
        bundle.payments.every((payment) => payment.orderId !== sideB.orderId && payment.id !== sideB.paymentId) &&
        bundle.shipments.every((shipment) => shipment.orderId !== sideB.orderId) &&
        bundle.ledgerTransactions.every((txn) => txn.orderId !== sideB.orderId) &&
        bundle.channelTransactions.every((txn) => txn.orderId !== sideB.orderId) &&
        bundle.inventoryMovements.every((movement) => movement.orderId !== sideB.orderId),
      "found tenant B order/payment/shipment/ledger/channel reference in A export"
    )
    const missingBIds: ReadonlyArray<string> = [
      sideB.orderId,
      sideB.paymentId,
      sideB.productId,
      sideB.skuId,
      sideB.warehouseId,
      runB.id
    ]
    const bundleText = JSON.stringify(bundle)
    const leakedIds = missingBIds.filter((id) => bundleText.includes(id))
    check("a_export_no_b_ids", leakedIds.length === 0, `bundle contains B ids: ${JSON.stringify(leakedIds)}`)
    check(
      "a_export_contains_own_order",
      bundle.orders.length === 1 && bundle.orders[0]?.id === sideA.orderId,
      `bundle orders=${JSON.stringify(bundle.orders.map((order) => order.id))}`
    )
    check(
      "a_export_has_own_payment",
      bundle.payments.some((payment) => payment.id === sideA.paymentId && payment.orderId === sideA.orderId),
      "A payment missing from A export"
    )

    const aRunsRes = await api<{ readonly runs: ReadonlyArray<ReconciliationRunShape> }>(
      stack,
      "GET",
      `/merchant/reconciliation/runs?date=${businessDate}`,
      { token: sideA.adminToken }
    )
    expectOk(aRunsRes, "list A reconciliation runs")
    const aRuns = aRunsRes.body.runs
    check(
      "a_runs_only_tenant_a",
      aRuns.length > 0 && aRuns.every((run) => run.tenantId === sideA.tenantId),
      `runs=${JSON.stringify(aRuns)}`
    )
    check(
      "a_runs_exclude_b_run",
      aRuns.every((run) => run.id !== runB.id),
      `found B run ${runB.id} in A runs`
    )
    check(
      "a_runs_include_own_run",
      aRuns.some((run) => run.id === runA.id),
      "A own run missing from A runs"
    )

    const aOutboxRes = await api<{ readonly events: ReadonlyArray<OutboxEventShape> }>(
      stack,
      "GET",
      "/merchant/outbox",
      { token: sideA.adminToken }
    )
    expectOk(aOutboxRes, "list A outbox")
    const aOutbox = aOutboxRes.body.events
    check(
      "a_outbox_only_tenant_a",
      aOutbox.length > 0 && aOutbox.every((event) => event.tenantId === sideA.tenantId),
      `outbox=${JSON.stringify(aOutbox)}`
    )
    check(
      "a_outbox_exclude_b_event",
      aOutbox.every((event) => event.id !== outboxBEventId),
      `found B outbox event ${outboxBEventId} in A outbox`
    )
    check(
      "a_outbox_has_own_order_event",
      aOutbox.some((event) => event.aggregateId === sideA.orderId),
      "A paid order outbox event missing"
    )

    const aConfigLeakRes = await api<ConfigViewShape>(stack, "GET", "/merchant/config", {
      token: sideA.adminToken
    })
    expectOk(aConfigLeakRes, "get A config for leak check")
    check(
      "a_config_effective_is_own_override",
      aConfigLeakRes.body.effective.commissionBps === aEffectiveBps &&
        aConfigLeakRes.body.effective.commissionBps !== bEffectiveBpsBefore,
      `A effective=${aConfigLeakRes.body.effective.commissionBps}, expected=${aEffectiveBps}, B=${bEffectiveBpsBefore}`
    )

    assertCondition(leaks.length === 0, `non-leak checks failed: ${JSON.stringify(leaks)}`)
    console.log(`[isolation] ${checkNames.length} non-leak checks passed`)

    await archiveResult("cross-tenant-isolation", {
      scenario: "cross-tenant access/write/list/aggregate isolation between two merchant tenants via HTTP",
      casesTotal: caseRecords.length,
      rejectedCount,
      allRejected: allowedCases.length === 0,
      cases: caseRecords,
      crossTenantAllowed: false,
      leakChecks: checkNames.length,
      leaks,
      setup: {
        aTenantId: sideA.tenantId,
        bTenantId: sideB.tenantId,
        orderAId: sideA.orderId,
        orderBId: sideB.orderId,
        runAId: runA.id,
        runBId: runB.id,
        businessDate
      }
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
