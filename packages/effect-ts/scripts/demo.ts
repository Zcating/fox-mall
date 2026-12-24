import { randomBytes } from "node:crypto"
import { fileURLToPath } from "node:url"
import { Schema } from "effect"
import { InventoryLevel, ProductWithSkus, Warehouse } from "../src/domain/catalog.ts"
import { DEFAULT_LEAF_CATEGORY_ID } from "../src/domain/commerce.ts"
import { Actor, LoginResponse } from "../src/domain/identity.ts"
import { MerchantApplication, ReviewApplicationResult } from "../src/domain/onboarding.ts"
import { CartView, Order, OrderView, RefundResult } from "../src/domain/orders.ts"
import { MockConfirmResult, Payment } from "../src/domain/payments.ts"
import { ReconciliationDetail, ReconciliationRun } from "../src/domain/reconciliation.ts"

const packageDir = fileURLToPath(new URL("..", import.meta.url))

interface ApiResult {
  readonly status: number
  readonly text: string
  readonly json: unknown
}

interface ApiOptions {
  readonly token?: string
  readonly tenant?: string
  readonly body?: unknown
}

const api = async (
  baseUrl: string,
  method: string,
  path: string,
  options: ApiOptions = {}
): Promise<ApiResult> => {
  const headers: Record<string, string> = { accept: "application/json" }
  if (options.body !== undefined) headers["content-type"] = "application/json"
  if (options.token !== undefined) headers["authorization"] = `Bearer ${options.token}`
  if (options.tenant !== undefined) headers["x-tenant"] = options.tenant
  const init: RequestInit = { method, headers }
  if (options.body !== undefined) init.body = JSON.stringify(options.body)
  const response = await fetch(`${baseUrl}${path}`, init)
  const text = await response.text()
  let json: unknown
  try {
    json = text.length > 0 ? JSON.parse(text) : undefined
  } catch {
    json = undefined
  }
  return { status: response.status, text, json }
}

const expectOk = (result: ApiResult, label: string): ApiResult => {
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`${label}: expected 2xx, got ${result.status}: ${result.text}`)
  }
  return result
}

const decode = <S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  value: unknown,
  label: string
): S["Type"] => {
  try {
    return Schema.decodeUnknownSync(schema)(value)
  } catch (error) {
    throw new Error(
      `${label}: unexpected response shape: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

const ApplicationsResponse = Schema.Struct({
  applications: Schema.Array(MerchantApplication)
})

const InventoryLevelsResponse = Schema.Struct({
  levels: Schema.Array(InventoryLevel)
})

const RunsResponse = Schema.Struct({
  runs: Schema.Array(ReconciliationRun)
})

const readEnv = (key: string): string | undefined => {
  const value = process.env[key]
  if (value === undefined) return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

const buildEnv = (overrides: Record<string, string>): Record<string, string> => {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") env[key] = value
  }
  for (const [key, value] of Object.entries(overrides)) {
    env[key] = value
  }
  return env
}

interface CommandResult {
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

const runCommand = async (args: ReadonlyArray<string>): Promise<CommandResult> => {
  const proc = Bun.spawn([...args], { stdout: "pipe", stderr: "pipe" })
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited
  ])
  return { code, stdout, stderr }
}

const findFreePort = (): number => {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response("")
  })
  const port = server.port
  server.stop(true)
  if (port === undefined) throw new Error("could not determine a free local port")
  return port
}

const capturedServerLogs: string[] = []
let activeServerProc: Bun.Subprocess<"ignore", "pipe", "pipe"> | undefined
let activeContainerName: string | undefined
let currentStep = "setup"

const drainStream = async (stream: ReadableStream<Uint8Array>, sink: string[]): Promise<void> => {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      sink.push(decoder.decode(value, { stream: true }))
    }
  } catch {
    return
  }
}

const stopServer = async (): Promise<void> => {
  const proc = activeServerProc
  if (proc === undefined) return
  activeServerProc = undefined
  if (proc.exitCode === null) {
    proc.kill()
    await Promise.race([proc.exited, Bun.sleep(3000)])
    if (proc.exitCode === null) {
      proc.kill("SIGKILL")
      await Promise.race([proc.exited, Bun.sleep(1000)])
    }
  }
}

const removeContainer = (): void => {
  const name = activeContainerName
  activeContainerName = undefined
  if (name === undefined) return
  try {
    Bun.spawnSync(["docker", "rm", "-f", name], { stdout: "ignore", stderr: "ignore" })
  } catch {
    return
  }
}

const handleSignal = (exitCode: number): void => {
  if (activeServerProc !== undefined && activeServerProc.exitCode === null) {
    try {
      activeServerProc.kill()
    } catch {
      activeServerProc = undefined
    }
  }
  removeContainer()
  process.exit(exitCode)
}

process.on("SIGINT", () => handleSignal(130))
process.on("SIGTERM", () => handleSignal(143))

const serverLogTail = (): string => {
  const all = capturedServerLogs.join("")
  return all.length > 4000 ? all.slice(all.length - 4000) : all
}

const waitForHealthy = async (name: string): Promise<void> => {
  const deadline = Date.now() + 120_000
  for (;;) {
    const result = await runCommand(["docker", "inspect", "--format", "{{.State.Health.Status}}", name])
    if (result.code === 0 && result.stdout.trim() === "healthy") return
    if (Date.now() > deadline) {
      throw new Error(`postgres container ${name} did not become healthy: ${result.stderr.trim()}`)
    }
    await Bun.sleep(500)
  }
}

const waitForReady = async (
  baseUrl: string,
  proc: { readonly exitCode: number | null }
): Promise<void> => {
  const deadline = Date.now() + 60_000
  for (;;) {
    if (proc.exitCode !== null) {
      throw new Error(`server exited early with code ${proc.exitCode}`)
    }
    try {
      const response = await fetch(`${baseUrl}/health/ready`)
      await response.text()
      if (response.status === 200) return
    } catch {
      await Bun.sleep(50)
    }
    if (Date.now() > deadline) {
      throw new Error("server did not become ready within 60s")
    }
    await Bun.sleep(150)
  }
}

const waitForFulfilling = async (
  baseUrl: string,
  token: string,
  orderId: string
): Promise<OrderView> => {
  const deadline = Date.now() + 10_000
  for (;;) {
    const result = expectOk(
      await api(baseUrl, "GET", `/orders/${orderId}`, { token }),
      "get order"
    )
    const view = decode(OrderView, result.json, "get order")
    if (view.order.status === "fulfilling" && view.shipment !== null) return view
    if (Date.now() > deadline) {
      throw new Error(
        `order did not reach fulfilling with shipment within 10s (status=${view.order.status}, shipment=${view.shipment === null ? "null" : view.shipment.status})`
      )
    }
    await Bun.sleep(150)
  }
}

const step = async (index: number, title: string, body: () => Promise<void>): Promise<void> => {
  currentStep = `step ${index}: ${title}`
  console.log(`\n[${index}/12] ${title}`)
  await body()
}

const main = async (): Promise<void> => {
  const suffix = randomBytes(3).toString("hex")
  const slug = `demo-shop-${suffix}`
  const adminEmail = `merchant-admin-${suffix}@demo.test`
  const adminPassword = "demo-merchant-pass"
  const customerEmail = `customer-${suffix}@demo.test`
  const customerPassword = "demo-customer-pass"

  let databaseUrl: string
  let appDatabaseUrl: string
  const existingDatabaseUrl = readEnv("DATABASE_URL")

  if (existingDatabaseUrl !== undefined) {
    databaseUrl = existingDatabaseUrl
    appDatabaseUrl =
      readEnv("APP_DATABASE_URL") ??
      databaseUrl.replace(/\/\/[^@]+@/, "//app_user:app_user@")
    console.log("infra: using DATABASE_URL from environment")
  } else {
    activeContainerName = `fox-mall-demo-${process.pid}-${randomBytes(3).toString("hex")}`
    console.log(`infra: starting postgres container ${activeContainerName}`)
    const run = await runCommand([
      "docker",
      "run",
      "--rm",
      "-d",
      "--name",
      activeContainerName,
      "-p",
      "127.0.0.1::5432",
      "-e",
      "POSTGRES_PASSWORD=postgres",
      "-e",
      "POSTGRES_DB=fox_mall",
      "--health-cmd",
      "pg_isready -U postgres",
      "--health-interval",
      "1s",
      "--health-timeout",
      "3s",
      "--health-retries",
      "30",
      "postgres:16.13-alpine"
    ])
    if (run.code !== 0) {
      throw new Error(`docker run failed (exit ${run.code}): ${run.stderr.trim() || run.stdout.trim()}`)
    }
    await waitForHealthy(activeContainerName)
    const portResult = await runCommand(["docker", "port", activeContainerName, "5432/tcp"])
    if (portResult.code !== 0) {
      throw new Error(`docker port failed (exit ${portResult.code}): ${portResult.stderr.trim()}`)
    }
    const mapping =
      portResult.stdout
        .trim()
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line.length > 0) ?? ""
    const portText = mapping.slice(mapping.lastIndexOf(":") + 1)
    const pgPort = Number.parseInt(portText, 10)
    if (!Number.isInteger(pgPort) || pgPort <= 0) {
      throw new Error(`could not parse postgres port from "${mapping}"`)
    }
    databaseUrl = `postgres://postgres:postgres@127.0.0.1:${pgPort}/fox_mall`
    appDatabaseUrl = `postgres://app_user:app_user@127.0.0.1:${pgPort}/fox_mall`
    console.log(`infra: postgres ready on 127.0.0.1:${pgPort}`)
  }

  try {
    const seedProc = Bun.spawn([process.execPath, "run", "scripts/seed.ts"], {
      cwd: packageDir,
      env: buildEnv({ DATABASE_URL: databaseUrl, APP_DATABASE_URL: appDatabaseUrl }),
      stdout: "pipe",
      stderr: "pipe"
    })
    const [seedOut, seedErr, seedCode] = await Promise.all([
      new Response(seedProc.stdout).text(),
      new Response(seedProc.stderr).text(),
      seedProc.exited
    ])
    if (seedCode !== 0) {
      throw new Error(`seed failed (exit ${seedCode}): ${(seedOut + seedErr).trim()}`)
    }
    const seedLines = (seedOut + seedErr)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
    console.log(`infra: ${seedLines.at(-1) ?? "seed completed"}`)

    const port = findFreePort()
    const baseUrl = `http://127.0.0.1:${port}`
    const spawned = Bun.spawn([process.execPath, "run", "src/main.ts"], {
      cwd: packageDir,
      env: buildEnv({
        DATABASE_URL: databaseUrl,
        APP_DATABASE_URL: appDatabaseUrl,
        HOST: "127.0.0.1",
        PORT: String(port),
        PAYMENT_PROVIDER: "mock",
        PAYMENT_WEBHOOK_SECRET: "demo-webhook-secret",
        SESSION_SECRET: "demo-session-secret",
        SESSION_TTL_SECONDS: "86400",
        OUTBOX_POLL_MS: "25",
        LOG_FORMAT: "json",
        MERCHANT_OF_RECORD: "platform"
      }),
      stdout: "pipe",
      stderr: "pipe"
    })
    activeServerProc = spawned
    void drainStream(spawned.stdout, capturedServerLogs)
    void drainStream(spawned.stderr, capturedServerLogs)
    await waitForReady(baseUrl, spawned)
    console.log(`infra: server ready at ${baseUrl}`)

    let platformToken = ""
    let applicationId = ""
    let merchantToken = ""
    let merchantTenantId = ""
    let warehouseId = ""
    let productId = ""
    let skuId = ""
    let customerToken = ""
    let orderId = ""
    let orderCreatedAtMs = 0

    await step(1, "Platform admin login", async () => {
      const res = expectOk(
        await api(baseUrl, "POST", "/auth/login", {
          body: { username: "platform-admin@foxmall.test", password: "platform-admin-pass" }
        }),
        "platform login"
      )
      const login = decode(LoginResponse, res.json, "platform login")
      platformToken = login.token
      console.log(
        `platform admin -> actor=${login.actor.email} roles=${login.actor.roles.join(",")} tenant=${login.tenant.slug}`
      )
    })

    await step(2, "Merchant onboarding apply", async () => {
      const res = expectOk(
        await api(baseUrl, "POST", "/onboarding/applications", {
          body: {
            companyName: "Demo Shop",
            slug,
            adminEmail,
            adminName: "Demo Merchant",
            adminPassword,
            qualification: {
              licenseNo: "LIC-DEMO-001",
              licenseType: "business",
              expiresAtMs: null
            },
            idempotencyKey: `apply-${suffix}`
          }
        }),
        "onboarding apply"
      )
      const application = decode(MerchantApplication, res.json, "onboarding apply")
      applicationId = application.id
      console.log(`application ${application.id} status=${application.status} slug=${slug}`)
      if (application.status !== "pending") {
        throw new Error(`expected pending application, got ${application.status}`)
      }
    })

    await step(3, "Platform approves merchant application", async () => {
      const listRes = expectOk(
        await api(baseUrl, "GET", "/platform/onboarding/applications?status=pending", {
          token: platformToken
        }),
        "list pending applications"
      )
      const list = decode(ApplicationsResponse, listRes.json, "list pending applications")
      const found = list.applications.find((entry) => entry.id === applicationId)
      if (found === undefined) {
        throw new Error(`application ${applicationId} not found in pending list`)
      }
      console.log(
        `platform pending applications -> ${list.applications.length} (includes ${applicationId})`
      )
      const approveRes = expectOk(
        await api(baseUrl, "POST", `/platform/onboarding/applications/${applicationId}/approve`, {
          token: platformToken,
          body: { note: "demo approved" }
        }),
        "approve application"
      )
      const approved = decode(ReviewApplicationResult, approveRes.json, "approve application")
      console.log(
        `approved application ${approved.application.id} -> tenant ${approved.tenant.slug} status=${approved.tenant.status}`
      )
      if (approved.tenant.status !== "active") {
        throw new Error(`expected active tenant, got ${approved.tenant.status}`)
      }
    })

    await step(4, "Merchant admin login + warehouse", async () => {
      const res = expectOk(
        await api(baseUrl, "POST", "/auth/login", {
          body: { username: adminEmail, password: adminPassword }
        }),
        "merchant login"
      )
      const login = decode(LoginResponse, res.json, "merchant login")
      merchantToken = login.token
      merchantTenantId = login.tenant.id
      console.log(`merchant admin -> actor=${login.actor.email} tenant=${login.tenant.id}`)
      const whRes = expectOk(
        await api(baseUrl, "POST", "/merchant/warehouses", {
          token: merchantToken,
          body: { code: "WH-DEMO", name: "Main Warehouse" }
        }),
        "create warehouse"
      )
      const warehouse = decode(Warehouse, whRes.json, "create warehouse")
      warehouseId = warehouse.id
      console.log(`warehouse ${warehouse.id} code=${warehouse.code}`)
    })

    await step(5, "Product + SKU + submit + platform review", async () => {
      const prodRes = expectOk(
        await api(baseUrl, "POST", "/merchant/products", {
          token: merchantToken,
          body: {
            title: "Demo Widget",
            description: "Phase 1 demo product",
            categoryId: DEFAULT_LEAF_CATEGORY_ID,
            idempotencyKey: `product-${suffix}`
          }
        }),
        "create product"
      )
      const product = decode(ProductWithSkus, prodRes.json, "create product")
      productId = product.id
      const skuCode = `SKU-DEMO-${suffix}`
      const skuRes = expectOk(
        await api(baseUrl, "POST", `/merchant/products/${productId}/skus`, {
          token: merchantToken,
          body: { code: skuCode, name: "Standard", priceCents: 19900, currency: "CNY" }
        }),
        "add sku"
      )
      const withSku = decode(ProductWithSkus, skuRes.json, "add sku")
      const sku = withSku.skus.find((entry) => entry.code === skuCode)
      if (sku === undefined) {
        throw new Error(`sku ${skuCode} missing from add sku response`)
      }
      skuId = sku.id
      console.log(
        `product ${productId} sku ${sku.id} code=${sku.code} priceCents=${sku.priceCents}`
      )

      const submitRes = expectOk(
        await api(baseUrl, "POST", `/merchant/products/${productId}/submit`, {
          token: merchantToken
        }),
        "submit product"
      )
      const submitted = decode(ProductWithSkus, submitRes.json, "submit product")
      console.log(`product submitted -> status=${submitted.status}`)
      if (submitted.status !== "pending_review") {
        throw new Error(`expected pending_review, got ${submitted.status}`)
      }

      const reviewRes = expectOk(
        await api(baseUrl, "POST", `/platform/products/${productId}/review`, {
          token: platformToken,
          body: { decision: "approved", note: "demo review ok" }
        }),
        "review product"
      )
      const reviewed = decode(ProductWithSkus, reviewRes.json, "review product")
      console.log(`platform review -> status=${reviewed.status}`)
      if (reviewed.status !== "approved") {
        throw new Error(`expected approved, got ${reviewed.status}`)
      }
    })

    await step(6, "Merchant receives stock", async () => {
      const res = expectOk(
        await api(baseUrl, "POST", "/merchant/inventory/receive", {
          token: merchantToken,
          body: {
            skuId,
            warehouseId,
            quantity: 20,
            idempotencyKey: `receive-${suffix}`
          }
        }),
        "receive stock"
      )
      const level = decode(InventoryLevel, res.json, "receive stock")
      console.log(`inventory -> onHand=${level.onHand} available=${level.available}`)
      if (level.onHand !== 20 || level.available !== 20) {
        throw new Error(`expected onHand/available 20, got ${level.onHand}/${level.available}`)
      }
    })

    await step(7, "Customer register + login", async () => {
      const registerRes = expectOk(
        await api(baseUrl, "POST", "/auth/register-customer", {
          tenant: slug,
          body: { email: customerEmail, name: "Demo Customer", password: customerPassword }
        }),
        "register customer"
      )
      const actor = decode(Actor, registerRes.json, "register customer")
      console.log(`customer registered -> actor=${actor.email} roles=${actor.roles.join(",")}`)
      const loginRes = expectOk(
        await api(baseUrl, "POST", "/auth/login", {
          body: { username: customerEmail, password: customerPassword }
        }),
        "customer login"
      )
      const login = decode(LoginResponse, loginRes.json, "customer login")
      customerToken = login.token
      console.log(
        `customer login -> actor=${login.actor.email} roles=${login.actor.roles.join(",")} tenant=${login.tenant.slug}`
      )
    })

    await step(8, "Cart + checkout with WELCOME coupon", async () => {
      const cartRes = expectOk(
        await api(baseUrl, "GET", "/carts/current", { token: customerToken }),
        "get current cart"
      )
      const cartView = decode(CartView, cartRes.json, "get current cart")
      const cartId = cartView.cart.id
      const addRes = expectOk(
        await api(baseUrl, "POST", `/carts/${cartId}/items`, {
          token: customerToken,
          body: { skuId, qty: 2 }
        }),
        "add cart item"
      )
      const afterAdd = decode(CartView, addRes.json, "add cart item")
      console.log(`cart ${cartId} subtotalCents=${afterAdd.subtotalCents}`)
      const checkoutRes = expectOk(
        await api(baseUrl, "POST", `/carts/${cartId}/checkout`, {
          token: customerToken,
          body: { idempotencyKey: `checkout-${suffix}`, couponCode: "WELCOME" }
        }),
        "checkout"
      )
      const order = decode(Order, checkoutRes.json, "checkout")
      orderId = order.id
      orderCreatedAtMs = order.createdAtMs
      console.log(
        `order ${order.id} status=${order.status} subtotal=${order.subtotalCents} discount=${order.discountCents} payable=${order.payableCents}`
      )
      if (order.discountCents !== 500 || order.payableCents !== 39300) {
        throw new Error(
          `expected discount 500 and payable 39300, got ${order.discountCents}/${order.payableCents}`
        )
      }
    })

    await step(9, "Payment + mock confirm + shipment + commission split", async () => {
      const payRes = expectOk(
        await api(baseUrl, "POST", `/orders/${orderId}/pay`, {
          token: customerToken,
          body: { idempotencyKey: `pay-${suffix}` }
        }),
        "pay order"
      )
      const payment = decode(Payment, payRes.json, "pay order")
      console.log(
        `payment ${payment.id} status=${payment.status} amountCents=${payment.amountCents} providerPaymentId=${payment.providerPaymentId}`
      )
      const confirmRes = expectOk(
        await api(baseUrl, "POST", `/mock-payments/${payment.id}/confirm`, {
          token: customerToken
        }),
        "mock confirm"
      )
      const confirmed = decode(MockConfirmResult, confirmRes.json, "mock confirm")
      console.log(
        `mock confirm -> payment.status=${confirmed.payment.status} outcomes=${confirmed.outcomes.map((entry) => entry.outcome).join(",")}`
      )
      const view = await waitForFulfilling(baseUrl, customerToken, orderId)
      const shipment = view.shipment
      if (shipment === null) throw new Error("shipment missing after wait")
      const receivableCents = view.order.paidCents - view.order.commissionCents
      console.log(
        `order status=${view.order.status} paidCents=${view.order.paidCents} commissionCents=${view.order.commissionCents} receivableCents=${receivableCents} shipment=${shipment.status}`
      )
    })

    await step(10, "Merchant ships order", async () => {
      const res = expectOk(
        await api(baseUrl, "POST", `/merchant/orders/${orderId}/deliver`, {
          token: merchantToken,
          body: { carrier: "SF Express", trackingNo: "SF123456789" }
        }),
        "deliver order"
      )
      const view = decode(OrderView, res.json, "deliver order")
      const shipment = view.shipment
      console.log(
        `order ${view.order.id} status=${view.order.status} shipment=${shipment?.status ?? "none"} carrier=${shipment?.carrier ?? "none"} trackingNo=${shipment?.trackingNo ?? "none"}`
      )
      if (view.order.status !== "shipped") {
        throw new Error(`expected shipped, got ${view.order.status}`)
      }
      if (shipment === null || shipment.status !== "shipped") {
        throw new Error(`expected shipment shipped, got ${shipment?.status ?? "none"}`)
      }
      if (shipment.carrier !== "SF Express" || shipment.trackingNo !== "SF123456789") {
        throw new Error(
          `expected shipment carrier/trackingNo, got ${shipment.carrier ?? "none"}/${shipment.trackingNo ?? "none"}`
        )
      }
    })

    await step(11, "Full refund + inventory restock", async () => {
      const refundRes = expectOk(
        await api(baseUrl, "POST", `/merchant/orders/${orderId}/refund`, {
          token: merchantToken,
          body: {
            reason: "full",
            amountCents: null,
            idempotencyKey: `refund-${suffix}`
          }
        }),
        "refund order"
      )
      const refund = decode(RefundResult, refundRes.json, "refund order")
      console.log(
        `refund ${refund.refund.id} status=${refund.refund.status} amountCents=${refund.refund.amountCents} order.status=${refund.order.status}`
      )
      if (refund.refund.status !== "succeeded") {
        throw new Error(`expected refund succeeded, got ${refund.refund.status}`)
      }
      if (refund.order.status !== "refunded") {
        throw new Error(`expected order refunded, got ${refund.order.status}`)
      }
      const invRes = expectOk(
        await api(baseUrl, "GET", "/merchant/inventory", { token: merchantToken }),
        "list inventory"
      )
      const inventory = decode(InventoryLevelsResponse, invRes.json, "list inventory")
      const level = inventory.levels.find(
        (entry) => entry.skuId === skuId && entry.warehouseId === warehouseId
      )
      if (level === undefined) {
        throw new Error(`inventory level for sku ${skuId} warehouse ${warehouseId} not found`)
      }
      console.log(
        `inventory after refund -> onHand=${level.onHand} reserved=${level.reserved} available=${level.available}`
      )
      if (level.available !== 20) {
        throw new Error(`expected available 20 after refund, got ${level.available}`)
      }
    })

    await step(12, "Daily reconciliation + settlement preview", async () => {
      const businessDate = new Date(orderCreatedAtMs).toISOString().slice(0, 10)
      const runRes = expectOk(
        await api(baseUrl, "POST", "/platform/reconciliation/run", {
          token: platformToken,
          body: { date: businessDate }
        }),
        "run reconciliation"
      )
      const runs = decode(RunsResponse, runRes.json, "run reconciliation")
      const run = runs.runs.find((entry) => entry.tenantId === merchantTenantId)
      if (run === undefined) {
        throw new Error(`reconciliation run for tenant ${merchantTenantId} not found on ${businessDate}`)
      }
      console.log(
        `reconciliation run ${run.id} for ${businessDate} status=${run.status} exceptions=${run.exceptionCount}`
      )
      const detailRes = expectOk(
        await api(baseUrl, "GET", `/platform/reconciliation/runs/${run.id}`, {
          token: platformToken
        }),
        "get reconciliation detail"
      )
      const detail = decode(ReconciliationDetail, detailRes.json, "get reconciliation detail")
      const matched = detail.run
      console.log(
        `reconciliation detail -> status=${matched.status} exceptionCount=${matched.exceptionCount} channelNet=${matched.channelNetCents} ledgerNet=${matched.ledgerNetCents} ordersNet=${matched.ordersNetCents}`
      )
      console.log(
        `settlement preview -> cycle=${detail.settlement.settlementCycle} next=${detail.settlement.nextSettlementDate} merchantNetCents=${detail.settlement.merchantNetCents} commissionCents=${detail.settlement.commissionCents} refundCents=${detail.settlement.refundCents}`
      )
      if (matched.status !== "matched") {
        throw new Error(`expected reconciliation matched, got ${matched.status}`)
      }
      if (matched.exceptionCount !== 0 || detail.exceptions.length !== 0) {
        throw new Error(`expected 0 reconciliation exceptions, got ${matched.exceptionCount}`)
      }
      if (
        matched.channelNetCents !== 0 ||
        matched.ledgerNetCents !== 0 ||
        matched.ordersNetCents !== 0
      ) {
        throw new Error(
          `expected 0/0/0 nets, got ${matched.channelNetCents}/${matched.ledgerNetCents}/${matched.ordersNetCents}`
        )
      }
    })

    currentStep = "summary"
    console.log(
      "\ndemo ok: onboarding -> catalog -> cart/order -> payment -> commission split -> fulfillment -> shipment -> full refund -> reconciliation matched"
    )
  } finally {
    await stopServer()
    removeContainer()
  }
}

main().then(
  () => {
    process.exit(0)
  },
  (error: unknown) => {
    console.error(`\ndemo failed during ${currentStep}: ${error instanceof Error ? error.message : String(error)}`)
    const tail = serverLogTail()
    if (tail.length > 0) {
      console.error("\n--- server logs (tail) ---")
      console.error(tail)
    }
    removeContainer()
    process.exit(1)
  }
)
