import { mkdirSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { ledgerInvariantsHold } from "../../packages/effect-ts/src/domain/ledger.ts"
import {
  SEED_ADMIN,
  SEED_SUPPORT,
  api,
  archiveResult,
  assertCondition,
  expectOk,
  expectStatus,
  login,
  pollUntil,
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

interface LoginShape {
  readonly token: string
  readonly expiresAtMs: number
  readonly actor: ActorShape
  readonly tenant: {
    readonly id: string
    readonly slug: string
    readonly name: string
    readonly kind: string
    readonly status: string
  }
}

interface MerchantApplicationShape {
  readonly id: string
  readonly tenantId: string
  readonly status: string
}

interface ReviewApplicationResultShape {
  readonly application: MerchantApplicationShape
  readonly tenant: {
    readonly id: string
    readonly slug: string
    readonly name: string
    readonly kind: string
    readonly status: string
  }
}

interface MerchantAccount {
  readonly tenantId: string
  readonly slug: string
  readonly adminEmail: string
  readonly adminPassword: string
  readonly token: string
  readonly userId: string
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
  readonly title: string
  readonly status: string
  readonly skus: ReadonlyArray<SkuShape>
}

interface CategoryChildShape {
  readonly id: string
  readonly slug: string
  readonly name: string
  readonly active: boolean
}

interface CategoryNodeShape {
  readonly id: string
  readonly slug: string
  readonly name: string
  readonly sort: number
  readonly active: boolean
  readonly children: ReadonlyArray<CategoryChildShape>
}

interface CategoriesTreeShape {
  readonly categories: ReadonlyArray<CategoryNodeShape>
}

interface ShopShape {
  readonly tenantId: string
  readonly slug: string
  readonly name: string
  readonly displayName: string
  readonly logoUrl: string | null
  readonly announcement: string | null
}

interface ShopSummaryShape extends ShopShape {
  readonly productCount: number
}

interface ShopListShape {
  readonly shops: ReadonlyArray<ShopSummaryShape>
}

interface RatingShape {
  readonly average: number | null
  readonly count: number
}

interface ProductSummaryShape {
  readonly id: string
  readonly tenantId: string
  readonly title: string
  readonly description: string
  readonly categoryId: string | null
  readonly priceMinCents: number
  readonly priceMaxCents: number
  readonly currency: string
  readonly totalAvailable: number
  readonly inStock: boolean
  readonly rating: RatingShape
  readonly shop: ShopShape
}

interface ProductListShape {
  readonly items: ReadonlyArray<ProductSummaryShape>
  readonly total: number
  readonly page: number
  readonly pageSize: number
}

interface PublicReviewShape {
  readonly id: string
  readonly authorName: string
  readonly rating: number
  readonly content: string
  readonly createdAtMs: number
}

interface ProductDetailShape extends ProductSummaryShape {
  readonly skus: ReadonlyArray<{
    readonly id: string
    readonly name: string
    readonly priceCents: number
    readonly currency: string
    readonly available: number
  }>
  readonly reviews: {
    readonly items: ReadonlyArray<PublicReviewShape>
    readonly total: number
    readonly page: number
    readonly pageSize: number
  }
}

interface ShopDetailShape {
  readonly shop: ShopSummaryShape
  readonly products: ReadonlyArray<ProductSummaryShape>
}

interface BannerShape {
  readonly id: string
  readonly title: string
  readonly imageUrl: string
  readonly linkType: string
  readonly linkTarget: string | null
  readonly sort: number
  readonly active: boolean
}

interface ActivitySummaryShape {
  readonly id: string
  readonly title: string
  readonly tag: string
  readonly description: string
  readonly sort: number
}

interface HomeShape {
  readonly banners: ReadonlyArray<BannerShape>
  readonly categories: ReadonlyArray<CategoryNodeShape>
  readonly recommendations: ReadonlyArray<{
    readonly key: string
    readonly title: string
    readonly sort: number
    readonly products: ReadonlyArray<ProductSummaryShape>
  }>
  readonly activities: ReadonlyArray<ActivitySummaryShape>
}

interface ActivityListShape {
  readonly sections: ReadonlyArray<ActivitySummaryShape>
}

interface ActivityDetailShape {
  readonly section: ActivitySummaryShape
  readonly products: ReadonlyArray<ProductSummaryShape>
}

interface AddressShape {
  readonly id: string
  readonly tenantId: string
  readonly customerId: string
  readonly recipientName: string
  readonly phone: string
  readonly province: string
  readonly city: string
  readonly district: string
  readonly detail: string
  readonly isDefault: boolean
}

interface AddressesShape {
  readonly addresses: ReadonlyArray<AddressShape>
}

interface FavoriteShape {
  readonly id: string
  readonly tenantId: string
  readonly customerId: string
  readonly productId: string
}

interface FavoritesShape {
  readonly favorites: ReadonlyArray<ProductSummaryShape>
}

interface CouponViewShape {
  readonly code: string
  readonly minSubtotalCents: number
  readonly discountCents: number
  readonly validUntilMs: number
  readonly eligible: boolean
  readonly applicableDiscountCents: number
  readonly reason: string | null
}

interface CartLineShape {
  readonly tenantId: string
  readonly skuId: string
  readonly productId: string
  readonly productTitle: string
  readonly skuName: string
  readonly unitPriceCents: number
  readonly qty: number
  readonly lineTotalCents: number
  readonly available: number
  readonly inStock: boolean
}

interface CartGroupShape {
  readonly tenantId: string
  readonly shop: ShopShape
  readonly items: ReadonlyArray<CartLineShape>
  readonly subtotalCents: number
  readonly couponsEnabled: boolean
  readonly coupons: ReadonlyArray<CouponViewShape>
}

interface CartShape {
  readonly cartId: string
  readonly groups: ReadonlyArray<CartGroupShape>
  readonly totalSubtotalCents: number
  readonly totalItems: number
}

interface ShippingAddressShape {
  readonly recipientName: string
  readonly phone: string
  readonly province: string
  readonly city: string
  readonly district: string
  readonly detail: string
}

interface OrderShape {
  readonly id: string
  readonly tenantId: string
  readonly orderNo: string
  readonly customerId: string
  readonly status: string
  readonly currency: string
  readonly subtotalCents: number
  readonly discountCents: number
  readonly payableCents: number
  readonly paidCents: number
  readonly commissionCents: number
  readonly refundedCents: number
  readonly refundedCommissionCents: number
  readonly refundedReceivableCents: number
  readonly couponCode: string | null
  readonly idempotencyKey: string
  readonly createdAtMs: number
  readonly paidAtMs: number | null
  readonly shippingAddress: ShippingAddressShape | null
}

interface OrderItemShape {
  readonly id: string
  readonly tenantId: string
  readonly orderId: string
  readonly skuId: string
  readonly warehouseId: string
  readonly qty: number
  readonly unitPriceCents: number
  readonly productTitle: string
  readonly skuName: string
  readonly restocked: boolean
}

interface PaymentShape {
  readonly id: string
  readonly tenantId: string
  readonly orderId: string
  readonly status: string
  readonly amountCents: number
  readonly provider: string
  readonly providerPaymentId: string
  readonly capturedAtMs: number | null
}

interface ShipmentShape {
  readonly id: string
  readonly tenantId: string
  readonly orderId: string
  readonly status: string
  readonly carrier: string | null
  readonly trackingNo: string | null
}

interface RefundShape {
  readonly id: string
  readonly orderId: string
  readonly amountCents: number
  readonly status: string
  readonly commissionReversalCents: number
  readonly receivableReversalCents: number
}

interface RefundRequestShape {
  readonly id: string
  readonly tenantId: string
  readonly orderId: string
  readonly customerId: string
  readonly amountCents: number
  readonly reason: string
  readonly status: string
  readonly decisionNote: string | null
  readonly decidedBy: string | null
  readonly decidedAtMs: number | null
  readonly refundId: string | null
  readonly idempotencyKey: string
}

interface CustomerReviewShape {
  readonly id: string
  readonly tenantId: string
  readonly customerId: string
  readonly orderId: string
  readonly orderItemId: string
  readonly productId: string
  readonly merchantTenantId: string
  readonly rating: number
  readonly content: string
  readonly createdAtMs: number
}

interface OrderViewShape {
  readonly order: OrderShape
  readonly items: ReadonlyArray<OrderItemShape>
  readonly payment: PaymentShape | null
  readonly shipment: ShipmentShape | null
  readonly refunds: ReadonlyArray<RefundShape>
}

interface StorefrontOrderViewShape extends OrderViewShape {
  readonly refundRequests: ReadonlyArray<RefundRequestShape>
  readonly reviews: ReadonlyArray<CustomerReviewShape>
  readonly reviewableItemIds: ReadonlyArray<string>
}

interface CheckoutResultShape {
  readonly orders: ReadonlyArray<OrderViewShape>
}

interface StorefrontOrdersShape {
  readonly orders: ReadonlyArray<StorefrontOrderViewShape>
}

interface MerchantOrdersShape {
  readonly orders: ReadonlyArray<OrderShape>
}

interface PaymentConfirmShape {
  readonly payment: PaymentShape
  readonly outcomes: ReadonlyArray<unknown>
}

interface RefundRequestsShape {
  readonly refundRequests: ReadonlyArray<RefundRequestShape>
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

interface ReconciliationRunResultShape {
  readonly runs: ReadonlyArray<ReconciliationRunShape>
}

interface SettlementShape {
  readonly id: string
  readonly tenantId: string
  readonly reconciliationRunId: string
  readonly businessDate: string
  readonly amountCents: number
  readonly status: string
  readonly confirmedBy: string | null
  readonly confirmedAtMs: number | null
  readonly ledgerTransactionId: string | null
}

interface SettlementsShape {
  readonly settlements: ReadonlyArray<SettlementShape>
}

interface WithdrawalShape {
  readonly id: string
  readonly tenantId: string
  readonly amountCents: number
  readonly status: string
  readonly payoutRef: string | null
  readonly decisionNote: string | null
  readonly decidedBy: string | null
  readonly decidedAtMs: number | null
  readonly ledgerTransactionId: string | null
  readonly idempotencyKey: string
  readonly requestedBy: string
}

interface WithdrawalsShape {
  readonly withdrawals: ReadonlyArray<WithdrawalShape>
}

interface MerchantBalanceShape {
  readonly tenantId: string
  readonly receivableCents: number
  readonly balanceCents: number
  readonly pendingSettlementCents: number
  readonly pendingWithdrawalCents: number
  readonly availableCents: number
}

interface BannerListShape {
  readonly banners: ReadonlyArray<BannerShape>
}

interface RecommendationSlotViewShape {
  readonly slot: {
    readonly id: string
    readonly key: string
    readonly title: string
    readonly sort: number
    readonly active: boolean
  }
  readonly items: ReadonlyArray<{
    readonly slotId: string
    readonly productId: string
    readonly sort: number
  }>
}

interface ActivitySectionViewShape {
  readonly section: ActivitySummaryShape & { readonly active: boolean }
  readonly items: ReadonlyArray<{
    readonly sectionId: string
    readonly productId: string
    readonly sort: number
  }>
}

interface ShopProfileShape {
  readonly tenantId: string
  readonly displayName: string
  readonly logoUrl: string | null
  readonly announcement: string | null
  readonly updatedBy: string
  readonly updatedAtMs: number
}

type LedgerAccountName =
  | "user_payment"
  | "platform_commission"
  | "merchant_receivable"
  | "merchant_balance"
  | "merchant_payout"
  | "refund"

interface ExportLedgerEntryShape {
  readonly id: string
  readonly tenantId: string
  readonly transactionId: string
  readonly account: LedgerAccountName
  readonly direction: "debit" | "credit"
  readonly amountCents: number
}

interface ExportLedgerTransactionShape {
  readonly id: string
  readonly tenantId: string
  readonly kind: string
  readonly orderId: string
  readonly paymentId: string
  readonly refundId: string | null
  readonly amountCents: number
}

interface ExportBundleShape {
  readonly tenantId: string
  readonly orders: ReadonlyArray<OrderShape>
  readonly refunds: ReadonlyArray<RefundShape>
  readonly shipments: ReadonlyArray<ShipmentShape>
  readonly ledgerTransactions: ReadonlyArray<ExportLedgerTransactionShape>
  readonly ledgerEntries: ReadonlyArray<ExportLedgerEntryShape>
}

const utcDate = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

const expectRejected = (
  result: HttpResult,
  label: string,
  expected: ReadonlyArray<number>,
  fragment?: string
): number => {
  if (!expected.includes(result.status)) {
    throw new Error(
      `${label}: expected HTTP ${expected.join("|")} got ${result.status}: ${result.text}`
    )
  }
  if (fragment !== undefined && !result.text.includes(fragment)) {
    throw new Error(
      `${label}: rejection body missing "${fragment}": ${result.status}: ${result.text}`
    )
  }
  return result.status
}

const findCategoryLeaf = (
  nodes: ReadonlyArray<CategoryNodeShape>,
  id: string
): { readonly active: boolean; readonly found: boolean } => {
  for (const node of nodes) {
    if (node.id === id) return { active: node.active, found: true }
    for (const child of node.children) {
      if (child.id === id) return { active: child.active, found: true }
    }
  }
  return { active: false, found: false }
}

const findLevel = (
  levels: ReadonlyArray<InventoryLevelShape>,
  skuId: string,
  warehouseId: string
): InventoryLevelShape => {
  const level = levels.find(
    (candidate) => candidate.skuId === skuId && candidate.warehouseId === warehouseId
  )
  assertCondition(level !== undefined, `inventory level for sku ${skuId} exists`)
  return level
}

const assertLevel = (
  levels: ReadonlyArray<InventoryLevelShape>,
  skuId: string,
  warehouseId: string,
  expected: { readonly onHand: number; readonly reserved: number; readonly available: number },
  label: string
): void => {
  const level = findLevel(levels, skuId, warehouseId)
  assertCondition(
    level.onHand === expected.onHand &&
      level.reserved === expected.reserved &&
      level.available === expected.available,
    `${label}: level for ${skuId} is onHand=${level.onHand} reserved=${level.reserved} available=${level.available}, expected ${JSON.stringify(expected)}`
  )
}

const findCartGroup = (
  cart: CartShape,
  tenantId: string
): CartGroupShape => {
  const group = cart.groups.find((candidate) => candidate.tenantId === tenantId)
  assertCondition(group !== undefined, `cart group for tenant ${tenantId} exists`)
  return group
}

const findCoupon = (
  group: CartGroupShape,
  code: string
): CouponViewShape => {
  const coupon = group.coupons.find((candidate) => candidate.code === code)
  assertCondition(coupon !== undefined, `coupon ${code} in cart group ${group.tenantId}`)
  return coupon
}

const mapOrdersByTenant = (orders: ReadonlyArray<OrderViewShape>): Map<string, string> => {
  const map = new Map<string, string>()
  for (const view of orders) map.set(view.order.tenantId, view.order.id)
  return map
}

const sortedEntries = (map: Map<string, string>): ReadonlyArray<readonly [string, string]> =>
  [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))

const main = async (): Promise<void> => {
  const stack: Stack = await startStack()
  try {
    const platformLogin = await login(stack, SEED_ADMIN.username, SEED_ADMIN.password)
    const platformToken = platformLogin.token
    const supportLogin = await login(stack, SEED_SUPPORT.username, SEED_SUPPORT.password)
    const supportToken = supportLogin.token
    const suffix = uniqueSuffix()

    console.log("=== closed-loop: step 1 onboarding two merchants and catalog setup ===")

    const applyAndApproveMerchant = async (
      label: string
    ): Promise<MerchantAccount> => {
      const slug = `cl-${label}-${suffix}`
      const adminEmail = `merchant-${label}-${suffix}@closed-loop.test`
      const adminPassword = "closed-loop-admin-pass"
      const applyResult = await api<MerchantApplicationShape>(stack, "POST", "/onboarding/applications", {
        body: {
          companyName: `Closed Loop Merchant ${label.toUpperCase()} ${suffix}`,
          slug,
          adminEmail,
          adminName: `Merchant ${label.toUpperCase()} Admin`,
          adminPassword,
          qualification: {
            licenseNo: `LIC-${label.toUpperCase()}-${suffix}`,
            licenseType: "business",
            expiresAtMs: null
          },
          idempotencyKey: `apply-${label}-${suffix}`
        }
      })
      expectOk(applyResult, `apply merchant ${label}`)
      assertCondition(applyResult.body.status === "pending", `application ${label} pending`)
      const approveResult = await api<ReviewApplicationResultShape>(
        stack,
        "POST",
        `/platform/onboarding/applications/${applyResult.body.id}/approve`,
        { token: platformToken, body: { note: "approved" } }
      )
      expectStatus(approveResult, 200, `approve merchant ${label}`)
      assertCondition(approveResult.body.tenant.slug === slug, `approved tenant slug ${label}`)
      assertCondition(approveResult.body.tenant.status === "active", `approved tenant active ${label}`)
      const merchantLogin = await login(stack, adminEmail, adminPassword)
      return {
        tenantId: approveResult.body.tenant.id,
        slug,
        adminEmail,
        adminPassword,
        token: merchantLogin.token,
        userId: merchantLogin.actor.userId
      }
    }

    const merchantA = await applyAndApproveMerchant("a")
    const merchantB = await applyAndApproveMerchant("b")

    const categoriesResult = await api<CategoriesTreeShape>(stack, "GET", "/storefront/categories")
    expectStatus(categoriesResult, 200, "list categories")
    const leafCategoryId = "cat-general-default"
    const leafCheck = findCategoryLeaf(categoriesResult.body.categories, leafCategoryId)
    assertCondition(leafCheck.found, `default leaf category ${leafCategoryId} present in tree`)
    assertCondition(leafCheck.active, `default leaf category ${leafCategoryId} active`)

    const createWarehouse = async (merchant: MerchantAccount, label: string): Promise<string> => {
      const result = await api<WarehouseShape>(stack, "POST", "/merchant/warehouses", {
        token: merchant.token,
        body: { code: `WH-${label}-${suffix}`, name: `Warehouse ${label}` }
      })
      expectOk(result, `create warehouse ${label}`)
      return result.body.id
    }

    const warehouseAId = await createWarehouse(merchantA, "A")
    const warehouseBId = await createWarehouse(merchantB, "B")

    const createProduct = async (
      merchant: MerchantAccount,
      title: string,
      idempotencyKey: string
    ): Promise<ProductWithSkusShape> => {
      const result = await api<ProductWithSkusShape>(stack, "POST", "/merchant/products", {
        token: merchant.token,
        body: {
          title,
          description: `${title} description`,
          categoryId: leafCategoryId,
          idempotencyKey
        }
      })
      expectOk(result, `create product ${title}`)
      return result.body
    }

    const addSku = async (
      merchant: MerchantAccount,
      productId: string,
      code: string,
      name: string,
      priceCents: number
    ): Promise<SkuShape> => {
      const result = await api<ProductWithSkusShape>(
        stack,
        "POST",
        `/merchant/products/${productId}/skus`,
        {
          token: merchant.token,
          body: { code, name, priceCents, currency: "CNY" }
        }
      )
      expectOk(result, `add sku ${code}`)
      const sku = result.body.skus.find((candidate) => candidate.code === code)
      assertCondition(sku !== undefined, `sku ${code} returned`)
      return sku
    }

    const approveProduct = async (
      merchant: MerchantAccount,
      productId: string,
      label: string
    ): Promise<void> => {
      const submitResult = await api<ProductWithSkusShape>(
        stack,
        "POST",
        `/merchant/products/${productId}/submit`,
        { token: merchant.token }
      )
      expectOk(submitResult, `submit product ${label}`)
      const reviewResult = await api<ProductWithSkusShape>(
        stack,
        "POST",
        `/platform/products/${productId}/review`,
        { token: platformToken, body: { decision: "approved", note: "ok" } }
      )
      expectOk(reviewResult, `approve product ${label}`)
      assertCondition(reviewResult.body.status === "approved", `product ${label} approved`)
    }

    const productAResult = await createProduct(
      merchantA,
      `Closed Loop Product A ${suffix}`,
      `prod-a-${suffix}`
    )
    const productAId = productAResult.id
    const skuA1 = await addSku(merchantA, productAId, `SKU-A1-${suffix}`, "A One", 6000)
    const skuA2 = await addSku(merchantA, productAId, `SKU-A2-${suffix}`, "A Two", 2000)
    await approveProduct(merchantA, productAId, "A")

    const productBResult = await createProduct(
      merchantB,
      `Closed Loop Product B ${suffix}`,
      `prod-b-${suffix}`
    )
    const productBId = productBResult.id
    const skuB1 = await addSku(merchantB, productBId, `SKU-B1-${suffix}`, "B One", 3000)
    await approveProduct(merchantB, productBId, "B")

    const draftProductResult = await createProduct(
      merchantA,
      `Closed Loop Draft Product ${suffix}`,
      `prod-draft-${suffix}`
    )
    const draftProductId = draftProductResult.id
    const draftSku = await addSku(
      merchantA,
      draftProductId,
      `SKU-DRAFT-${suffix}`,
      "Draft One",
      1000
    )
    assertCondition(draftProductResult.status !== "approved", "draft product not approved")

    const receiveStock = async (
      merchant: MerchantAccount,
      sku: SkuShape,
      warehouseId: string,
      quantity: number
    ): Promise<void> => {
      const result = await api<InventoryLevelShape>(stack, "POST", "/merchant/inventory/receive", {
        token: merchant.token,
        body: {
          skuId: sku.id,
          warehouseId,
          quantity,
          idempotencyKey: `recv-${sku.code}`
        }
      })
      expectOk(result, `receive stock ${sku.code}`)
      assertCondition(result.body.onHand === quantity, `stock ${sku.code} onHand ${quantity}`)
      assertCondition(result.body.available === quantity, `stock ${sku.code} available ${quantity}`)
    }

    await receiveStock(merchantA, skuA1, warehouseAId, 10)
    await receiveStock(merchantA, skuA2, warehouseAId, 10)
    await receiveStock(merchantB, skuB1, warehouseBId, 10)

    const getInventory = async (merchant: MerchantAccount): Promise<InventoryLevelsShape> => {
      const result = await api<InventoryLevelsShape>(stack, "GET", "/merchant/inventory", {
        token: merchant.token
      })
      expectStatus(result, 200, `list inventory ${merchant.slug}`)
      return result.body
    }

    console.log("=== closed-loop: step 2 public storefront reads and visibility ===")

    const homeResult = await api<HomeShape>(stack, "GET", "/storefront/home")
    expectStatus(homeResult, 200, "storefront home")
    assertCondition(Array.isArray(homeResult.body.banners), "home banners array")
    assertCondition(Array.isArray(homeResult.body.categories), "home categories array")
    assertCondition(Array.isArray(homeResult.body.recommendations), "home recommendations array")
    assertCondition(Array.isArray(homeResult.body.activities), "home activities array")
    const homeLeaf = findCategoryLeaf(homeResult.body.categories, leafCategoryId)
    assertCondition(homeLeaf.found && homeLeaf.active, "home includes active default leaf category")

    const productsListResult = await api<ProductListShape>(
      stack,
      "GET",
      `/storefront/products?q=${encodeURIComponent(suffix)}&pageSize=50`
    )
    expectStatus(productsListResult, 200, "storefront product list")
    const listedIds = new Set(productsListResult.body.items.map((item) => item.id))
    assertCondition(listedIds.has(productAId), "product A visible in storefront list")
    assertCondition(listedIds.has(productBId), "product B visible in storefront list")
    assertCondition(!listedIds.has(draftProductId), "draft product hidden from storefront list")
    assertCondition(productsListResult.body.total >= 2, "storefront list total at least 2")

    const productDetailResult = await api<ProductDetailShape>(
      stack,
      "GET",
      `/storefront/products/${productAId}`
    )
    expectStatus(productDetailResult, 200, "storefront product A detail")
    assertCondition(productDetailResult.body.id === productAId, "product detail id matches")
    assertCondition(productDetailResult.body.shop.slug === merchantA.slug, "product detail shop slug")
    assertCondition(productDetailResult.body.skus.length === 2, "product A detail has 2 skus")
    assertCondition(productDetailResult.body.rating.count === 0, "product A initial rating count 0")
    assertCondition(productDetailResult.body.rating.average === null, "product A initial rating average null")
    assertCondition(productDetailResult.body.reviews.items.length === 0, "product A initial reviews empty")

    const draftDetailResult = await api<unknown>(stack, "GET", `/storefront/products/${draftProductId}`)
    expectRejected(draftDetailResult, "draft product detail hidden", [404])

    const shopsResult = await api<ShopListShape>(stack, "GET", "/storefront/shops")
    expectStatus(shopsResult, 200, "storefront shops")
    const shopSlugs = new Set(shopsResult.body.shops.map((shop) => shop.slug))
    assertCondition(shopSlugs.has(merchantA.slug), "shop list includes merchant A")
    assertCondition(shopSlugs.has(merchantB.slug), "shop list includes merchant B")

    const shopDetailResult = await api<ShopDetailShape>(
      stack,
      "GET",
      `/storefront/shops/${merchantA.slug}`
    )
    expectStatus(shopDetailResult, 200, "storefront shop A detail")
    assertCondition(shopDetailResult.body.shop.slug === merchantA.slug, "shop detail slug")
    const shopProductIds = new Set(shopDetailResult.body.products.map((product) => product.id))
    assertCondition(shopProductIds.has(productAId), "shop A detail lists product A")
    assertCondition(!shopProductIds.has(draftProductId), "shop A detail hides draft product")

    console.log("=== closed-loop: step 3 customer auth, profile, addresses, favorites ===")

    const registerCustomer = async (
      email: string,
      name: string
    ): Promise<{ readonly userId: string; readonly token: string }> => {
      const password = "customer-pass"
      const registerResult = await api<ActorShape>(stack, "POST", "/storefront/auth/register", {
        body: { email, name, password }
      })
      expectOk(registerResult, `register customer ${email}`)
      assertCondition(registerResult.body.tenantId === "platform", `customer ${email} tenant platform`)
      assertCondition(
        registerResult.body.roles.includes("customer"),
        `customer ${email} has customer role`
      )
      const storefrontLogin = await api<LoginShape>(stack, "POST", "/storefront/auth/login", {
        body: { username: email, password }
      })
      expectStatus(storefrontLogin, 200, `storefront login ${email}`)
      assertCondition(
        storefrontLogin.body.actor.userId === registerResult.body.userId,
        `storefront login actor matches ${email}`
      )
      assertCondition(storefrontLogin.body.tenant.kind === "platform", `storefront tenant platform ${email}`)
      return { userId: registerResult.body.userId, token: storefrontLogin.body.token }
    }

    const customerEmailA = `customer-a-${suffix}@closed-loop.test`
    const customerA = await registerCustomer(customerEmailA, "Alice Customer")
    const customerToken = customerA.token
    const customerId = customerA.userId

    const meResult = await api<ActorShape>(stack, "GET", "/auth/me", { token: customerToken })
    expectStatus(meResult, 200, "auth me")
    assertCondition(meResult.body.userId === customerId, "auth me userId matches")
    assertCondition(meResult.body.roles.includes("customer"), "auth me has customer role")

    const badLoginResult = await api<unknown>(stack, "POST", "/storefront/auth/login", {
      body: { username: customerEmailA, password: "wrong-password" }
    })
    expectRejected(badLoginResult, "invalid customer login rejected", [400, 401])

    const customerEmailB = `customer-b-${suffix}@closed-loop.test`
    const customerB = await registerCustomer(customerEmailB, "Bob Customer")
    const customerBToken = customerB.token

    const addressInput1 = {
      recipientName: "Alice One",
      phone: "13800000001",
      province: "Shanghai",
      city: "Shanghai",
      district: "Pudong",
      detail: "Road 1",
      isDefault: false
    }
    const addressInput2 = {
      recipientName: "Alice Two",
      phone: "13800000002",
      province: "Beijing",
      city: "Beijing",
      district: "Chaoyang",
      detail: "Road 2",
      isDefault: false
    }

    const createAddress1 = await api<AddressShape>(stack, "POST", "/storefront/addresses", {
      token: customerToken,
      body: addressInput1
    })
    expectOk(createAddress1, "create address 1")
    assertCondition(createAddress1.body.isDefault, "first address auto default")
    assertCondition(createAddress1.body.customerId === customerId, "address 1 owner")
    const address1Id = createAddress1.body.id

    const createAddress2 = await api<AddressShape>(stack, "POST", "/storefront/addresses", {
      token: customerToken,
      body: addressInput2
    })
    expectOk(createAddress2, "create address 2")
    assertCondition(!createAddress2.body.isDefault, "second address not default")
    const address2Id = createAddress2.body.id

    const setDefaultResult = await api<AddressShape>(
      stack,
      "POST",
      `/storefront/addresses/${address2Id}/default`,
      { token: customerToken }
    )
    expectStatus(setDefaultResult, 200, "set default address 2")
    assertCondition(setDefaultResult.body.isDefault, "address 2 is default")

    const updateAddress1Result = await api<AddressShape>(
      stack,
      "PUT",
      `/storefront/addresses/${address1Id}`,
      {
        token: customerToken,
        body: { ...addressInput1, detail: "Road 1 Updated", isDefault: false }
      }
    )
    expectStatus(updateAddress1Result, 200, "update address 1")
    assertCondition(updateAddress1Result.body.detail === "Road 1 Updated", "address 1 detail updated")

    const address2Updated = { ...addressInput2, detail: "Road 2 Updated", isDefault: true }
    const updateAddress2Result = await api<AddressShape>(
      stack,
      "PUT",
      `/storefront/addresses/${address2Id}`,
      { token: customerToken, body: address2Updated }
    )
    expectStatus(updateAddress2Result, 200, "update address 2")
    assertCondition(updateAddress2Result.body.detail === "Road 2 Updated", "address 2 detail updated")
    assertCondition(updateAddress2Result.body.isDefault, "address 2 still default")

    const addressesResult = await api<AddressesShape>(stack, "GET", "/storefront/addresses", {
      token: customerToken
    })
    expectStatus(addressesResult, 200, "list addresses")
    assertCondition(addressesResult.body.addresses.length === 2, "two addresses listed")
    assertCondition(addressesResult.body.addresses[0]?.id === address2Id, "default address listed first")
    assertCondition(addressesResult.body.addresses[0]?.isDefault === true, "first listed is default")
    const listedAddress1 = addressesResult.body.addresses.find((address) => address.id === address1Id)
    assertCondition(listedAddress1 !== undefined && !listedAddress1.isDefault, "address 1 not default")

    const idorAddressResult = await api<unknown>(
      stack,
      "PUT",
      `/storefront/addresses/${address1Id}`,
      { token: customerBToken, body: addressInput1 }
    )
    expectRejected(idorAddressResult, "other customer cannot update address", [403, 404])

    const addFavoriteResult = await api<FavoriteShape>(stack, "POST", "/storefront/favorites", {
      token: customerToken,
      body: { productId: productAId }
    })
    expectOk(addFavoriteResult, "add favorite product A")
    assertCondition(addFavoriteResult.body.productId === productAId, "favorite product A returned")
    assertCondition(addFavoriteResult.body.customerId === customerId, "favorite owner")

    const favoritesResult = await api<FavoritesShape>(stack, "GET", "/storefront/favorites", {
      token: customerToken
    })
    expectStatus(favoritesResult, 200, "list favorites")
    assertCondition(favoritesResult.body.favorites.length === 1, "one favorite listed")
    assertCondition(favoritesResult.body.favorites[0]?.id === productAId, "favorite summary product A")

    const removeFavoriteResult = await api<{ readonly ok: boolean }>(
      stack,
      "DELETE",
      `/storefront/favorites/${productAId}`,
      { token: customerToken }
    )
    expectStatus(removeFavoriteResult, 200, "remove favorite product A")
    assertCondition(removeFavoriteResult.body.ok, "remove favorite ok")

    const favoritesAfterRemove = await api<FavoritesShape>(stack, "GET", "/storefront/favorites", {
      token: customerToken
    })
    expectStatus(favoritesAfterRemove, 200, "list favorites after remove")
    assertCondition(favoritesAfterRemove.body.favorites.length === 0, "favorites empty after remove")

    const addDraftFavorite = await api<unknown>(stack, "POST", "/storefront/favorites", {
      token: customerToken,
      body: { productId: draftProductId }
    })
    expectRejected(addDraftFavorite, "cannot favorite hidden draft product", [403, 404])

    console.log("=== closed-loop: step 4 cross-merchant cart and coupon preview ===")

    const getCart = async (): Promise<CartShape> => {
      const result = await api<CartShape>(stack, "GET", "/storefront/cart", { token: customerToken })
      expectStatus(result, 200, "get storefront cart")
      return result.body
    }

    const addCartItem = async (skuId: string, qty: number): Promise<CartShape> => {
      const result = await api<CartShape>(stack, "POST", "/storefront/cart/items", {
        token: customerToken,
        body: { skuId, qty }
      })
      expectStatus(result, 200, `add cart item ${skuId}`)
      return result.body
    }

    const updateCartItem = async (skuId: string, qty: number): Promise<CartShape> => {
      const result = await api<CartShape>(stack, "PUT", `/storefront/cart/items/${skuId}`, {
        token: customerToken,
        body: { qty }
      })
      expectStatus(result, 200, `update cart item ${skuId}`)
      return result.body
    }

    const removeCartItem = async (skuId: string): Promise<CartShape> => {
      const result = await api<CartShape>(stack, "DELETE", `/storefront/cart/items/${skuId}`, {
        token: customerToken
      })
      expectStatus(result, 200, `remove cart item ${skuId}`)
      return result.body
    }

    await addCartItem(skuA1.id, 1)
    await addCartItem(skuA2.id, 1)
    const cartAfterB = await addCartItem(skuB1.id, 1)
    assertCondition(cartAfterB.groups.length === 2, "cart has two merchant groups")
    assertCondition(cartAfterB.totalItems === 3, "cart total items 3")
    assertCondition(cartAfterB.totalSubtotalCents === 11000, "cart total subtotal 11000")

    const groupA = findCartGroup(cartAfterB, merchantA.tenantId)
    assertCondition(groupA.subtotalCents === 8000, `group A subtotal ${groupA.subtotalCents} expected 8000`)
    assertCondition(groupA.items.length === 2, "group A has two lines")
    const welcomeA = findCoupon(groupA, "WELCOME")
    assertCondition(welcomeA.minSubtotalCents === 5000, "WELCOME min subtotal 5000")
    assertCondition(welcomeA.discountCents === 500, "WELCOME discount 500")
    assertCondition(welcomeA.eligible, "WELCOME eligible for merchant A subtotal 8000")
    assertCondition(welcomeA.applicableDiscountCents === 500, "WELCOME applicable discount 500")
    assertCondition(welcomeA.reason === null, "WELCOME no rejection reason for A")

    const groupB = findCartGroup(cartAfterB, merchantB.tenantId)
    assertCondition(groupB.subtotalCents === 3000, `group B subtotal ${groupB.subtotalCents} expected 3000`)
    assertCondition(groupB.items.length === 1, "group B has one line")
    const welcomeB = findCoupon(groupB, "WELCOME")
    assertCondition(!welcomeB.eligible, "WELCOME not eligible for merchant B subtotal 3000")
    assertCondition(welcomeB.applicableDiscountCents === 0, "WELCOME applicable discount 0 for B")
    assertCondition(
      welcomeB.reason === "coupon_threshold_not_met",
      `WELCOME reason ${welcomeB.reason} expected coupon_threshold_not_met`
    )

    const cartUpdatedA2 = await updateCartItem(skuA2.id, 2)
    const groupAAfterUpdate = findCartGroup(cartUpdatedA2, merchantA.tenantId)
    assertCondition(groupAAfterUpdate.subtotalCents === 10000, "group A subtotal 10000 after qty update")
    const lineA2 = groupAAfterUpdate.items.find((item) => item.skuId === skuA2.id)
    assertCondition(lineA2 !== undefined && lineA2.qty === 2, "line A2 qty 2")
    assertCondition(lineA2 !== undefined && lineA2.lineTotalCents === 4000, "line A2 total 4000")
    const cartRestoredA2 = await updateCartItem(skuA2.id, 1)
    assertCondition(
      findCartGroup(cartRestoredA2, merchantA.tenantId).subtotalCents === 8000,
      "group A subtotal restored 8000"
    )

    const cartWithoutB = await removeCartItem(skuB1.id)
    assertCondition(cartWithoutB.groups.length === 1, "cart has one group after removing B")
    const cartWithBAgain = await addCartItem(skuB1.id, 1)
    assertCondition(cartWithBAgain.groups.length === 2, "cart has two groups after re-adding B")

    const invalidQtyResult = await api<unknown>(stack, "POST", "/storefront/cart/items", {
      token: customerToken,
      body: { skuId: skuA1.id, qty: 0 }
    })
    expectRejected(invalidQtyResult, "invalid cart qty rejected", [400])

    const outOfStockResult = await api<unknown>(stack, "POST", "/storefront/cart/items", {
      token: customerToken,
      body: { skuId: skuB1.id, qty: 999 }
    })
    expectRejected(outOfStockResult, "out of stock cart add rejected", [422])

    const draftSkuResult = await api<unknown>(stack, "POST", "/storefront/cart/items", {
      token: customerToken,
      body: { skuId: draftSku.id, qty: 1 }
    })
    expectRejected(draftSkuResult, "draft sku not sellable", [400])

    const cartAfterRejected = await getCart()
    assertCondition(cartAfterRejected.groups.length === 2, "cart groups intact after rejections")
    assertCondition(cartAfterRejected.totalItems === 3, "cart items intact after rejections")

    console.log("=== closed-loop: step 5 checkout split, idempotency, reservation, coupon errors ===")

    const mainCheckoutKey = `chk-main-${suffix}`
    const mainCheckoutBody = {
      idempotencyKey: mainCheckoutKey,
      addressId: address2Id,
      coupons: [{ tenantId: merchantA.tenantId, code: "WELCOME" }]
    }
    const checkoutResult = await api<CheckoutResultShape>(stack, "POST", "/storefront/checkout", {
      token: customerToken,
      body: mainCheckoutBody
    })
    expectStatus(checkoutResult, 200, "main checkout")
    assertCondition(checkoutResult.body.orders.length === 2, "checkout split into two orders")
    const orderViewAByTenant = checkoutResult.body.orders.find(
      (view) => view.order.tenantId === merchantA.tenantId
    )
    const orderViewBByTenant = checkoutResult.body.orders.find(
      (view) => view.order.tenantId === merchantB.tenantId
    )
    assertCondition(orderViewAByTenant !== undefined, "checkout order for merchant A")
    assertCondition(orderViewBByTenant !== undefined, "checkout order for merchant B")
    const orderA = orderViewAByTenant.order
    const orderB = orderViewBByTenant.order

    assertCondition(orderA.status === "pending_payment", `order A status ${orderA.status}`)
    assertCondition(orderA.subtotalCents === 8000, `order A subtotal ${orderA.subtotalCents} expected 8000`)
    assertCondition(orderA.discountCents === 500, `order A discount ${orderA.discountCents} expected 500`)
    assertCondition(orderA.payableCents === 7500, `order A payable ${orderA.payableCents} expected 7500`)
    assertCondition(orderA.couponCode === "WELCOME", `order A coupon ${orderA.couponCode}`)
    assertCondition(orderViewAByTenant.items.length === 2, "order A has two items")
    const snapshotA = orderA.shippingAddress
    assertCondition(snapshotA !== null, "order A shipping address snapshot present")
    assertCondition(
      snapshotA.recipientName === address2Updated.recipientName &&
        snapshotA.phone === address2Updated.phone &&
        snapshotA.province === address2Updated.province &&
        snapshotA.city === address2Updated.city &&
        snapshotA.district === address2Updated.district &&
        snapshotA.detail === address2Updated.detail,
      `order A shipping snapshot matches address: ${JSON.stringify(snapshotA)}`
    )

    assertCondition(orderB.status === "pending_payment", `order B status ${orderB.status}`)
    assertCondition(orderB.subtotalCents === 3000, `order B subtotal ${orderB.subtotalCents} expected 3000`)
    assertCondition(orderB.discountCents === 0, `order B discount ${orderB.discountCents} expected 0`)
    assertCondition(orderB.payableCents === 3000, `order B payable ${orderB.payableCents} expected 3000`)
    assertCondition(orderB.couponCode === null, `order B coupon ${String(orderB.couponCode)}`)
    assertCondition(orderViewBByTenant.items.length === 1, "order B has one item")
    const snapshotB = orderB.shippingAddress
    assertCondition(
      snapshotB !== null && snapshotB.detail === address2Updated.detail,
      "order B shipping snapshot matches address"
    )
    const orderAId = orderA.id
    const orderBId = orderB.id

    const replayCheckout = await api<CheckoutResultShape>(stack, "POST", "/storefront/checkout", {
      token: customerToken,
      body: mainCheckoutBody
    })
    expectStatus(replayCheckout, 200, "replay main checkout")
    assertCondition(replayCheckout.body.orders.length === 2, "replay returns two orders")
    const firstMap = mapOrdersByTenant(checkoutResult.body.orders)
    const replayMap = mapOrdersByTenant(replayCheckout.body.orders)
    assertCondition(
      JSON.stringify(sortedEntries(firstMap)) === JSON.stringify(sortedEntries(replayMap)),
      "replayed checkout returns same order ids"
    )

    const getCustomerOrders = async (): Promise<StorefrontOrdersShape> => {
      const result = await api<StorefrontOrdersShape>(
        stack,
        "GET",
        "/storefront/orders?limit=100",
        { token: customerToken }
      )
      expectStatus(result, 200, "list customer orders")
      return result.body
    }

    const ordersAfterReplay = await getCustomerOrders()
    assertCondition(ordersAfterReplay.orders.length === 2, "customer has 2 orders after replay")

    const inventoryAfterCheckoutA = await getInventory(merchantA)
    const inventoryAfterCheckoutB = await getInventory(merchantB)
    assertLevel(
      inventoryAfterCheckoutA.levels,
      skuA1.id,
      warehouseAId,
      { onHand: 10, reserved: 1, available: 9 },
      "A1 after checkout reserve"
    )
    assertLevel(
      inventoryAfterCheckoutA.levels,
      skuA2.id,
      warehouseAId,
      { onHand: 10, reserved: 1, available: 9 },
      "A2 after checkout reserve"
    )
    assertLevel(
      inventoryAfterCheckoutB.levels,
      skuB1.id,
      warehouseBId,
      { onHand: 10, reserved: 1, available: 9 },
      "B1 after checkout reserve"
    )

    const cartAfterCheckout = await getCart()
    assertCondition(cartAfterCheckout.groups.length === 0, "cart cleared after checkout")
    assertCondition(cartAfterCheckout.totalItems === 0, "cart items 0 after checkout")

    await addCartItem(skuB1.id, 1)
    const badCouponThreshold = await api<unknown>(stack, "POST", "/storefront/checkout", {
      token: customerToken,
      body: {
        idempotencyKey: `chk-bad-coupon-b-${suffix}`,
        addressId: address2Id,
        coupons: [{ tenantId: merchantB.tenantId, code: "WELCOME" }]
      }
    })
    expectRejected(badCouponThreshold, "merchant B WELCOME coupon rejected", [400, 422], "coupon")
    assertCondition((await getCustomerOrders()).orders.length === 2, "no order created on B coupon failure")

    await removeCartItem(skuB1.id)
    await addCartItem(skuA1.id, 1)
    const unknownCouponResult = await api<unknown>(stack, "POST", "/storefront/checkout", {
      token: customerToken,
      body: {
        idempotencyKey: `chk-unknown-coupon-${suffix}`,
        addressId: address2Id,
        coupons: [{ tenantId: merchantA.tenantId, code: "UNKNOWN" }]
      }
    })
    expectRejected(unknownCouponResult, "unknown coupon rejected", [400, 422], "coupon_not_found")
    assertCondition((await getCustomerOrders()).orders.length === 2, "no order created on unknown coupon")

    const badAddressResult = await api<unknown>(stack, "POST", "/storefront/checkout", {
      token: customerToken,
      body: {
        idempotencyKey: `chk-bad-address-${suffix}`,
        addressId: "missing-address-id",
        coupons: []
      }
    })
    expectRejected(badAddressResult, "invalid address rejected", [400, 404])
    assertCondition((await getCustomerOrders()).orders.length === 2, "no order created on invalid address")

    await removeCartItem(skuA1.id)
    const cartPreparedB2 = await addCartItem(skuB1.id, 1)
    assertCondition(cartPreparedB2.totalItems === 1, "cart prepared with B sku for second order")

    console.log("=== closed-loop: step 6 pay, mock confirm, outbox shipment and commission ===")

    const payAndConfirm = async (
      order: OrderShape,
      tenantId: string,
      label: string
    ): Promise<StorefrontOrderViewShape> => {
      const payResult = await api<PaymentShape>(
        stack,
        "POST",
        `/storefront/orders/${tenantId}/${order.id}/pay`,
        { token: customerToken, body: { idempotencyKey: `pay-${label}-${suffix}` } }
      )
      expectStatus(payResult, 200, `pay order ${label}`)
      assertCondition(
        payResult.body.amountCents === order.payableCents,
        `payment amount ${payResult.body.amountCents} expected ${order.payableCents}`
      )
      assertCondition(payResult.body.status === "initiated", `payment status ${payResult.body.status} initiated`)
      const confirmResult = await api<PaymentConfirmShape>(
        stack,
        "POST",
        `/storefront/orders/${tenantId}/${order.id}/payments/${payResult.body.id}/confirm`,
        { token: customerToken }
      )
      expectStatus(confirmResult, 200, `confirm mock payment ${label}`)
      assertCondition(
        confirmResult.body.payment.status === "captured",
        `payment captured ${label}: ${confirmResult.body.payment.status}`
      )
      return pollUntil(
        async () => {
          const viewResult = await api<StorefrontOrderViewShape>(
            stack,
            "GET",
            `/storefront/orders/${tenantId}/${order.id}`,
            { token: customerToken }
          )
          if (viewResult.status !== 200) return undefined
          return viewResult.body
        },
        (view) =>
          view.order.status === "fulfilling" &&
          view.shipment !== null &&
          view.payment?.status === "captured",
        { timeoutMs: 15_000, intervalMs: 100, label: `order ${label} fulfilling with shipment` }
      )
    }

    const viewAfterPayA = await payAndConfirm(orderA, merchantA.tenantId, "a")
    const viewAfterPayB = await payAndConfirm(orderB, merchantB.tenantId, "b")

    assertCondition(viewAfterPayA.order.status === "fulfilling", "order A fulfilling after payment")
    assertCondition(viewAfterPayA.order.paidCents === 7500, `order A paidCents ${viewAfterPayA.order.paidCents}`)
    assertCondition(
      viewAfterPayA.order.commissionCents === 375,
      `order A commission ${viewAfterPayA.order.commissionCents} expected 375`
    )
    assertCondition(viewAfterPayA.shipment !== null, "order A shipment auto created")
    assertCondition(viewAfterPayA.shipment.status === "pending", "order A shipment pending")
    assertCondition(viewAfterPayA.payment?.status === "captured", "order A payment captured")

    assertCondition(viewAfterPayB.order.status === "fulfilling", "order B fulfilling after payment")
    assertCondition(viewAfterPayB.order.paidCents === 3000, `order B paidCents ${viewAfterPayB.order.paidCents}`)
    assertCondition(
      viewAfterPayB.order.commissionCents === 150,
      `order B commission ${viewAfterPayB.order.commissionCents} expected 150`
    )
    assertCondition(viewAfterPayB.shipment !== null, "order B shipment auto created")
    assertCondition(viewAfterPayB.shipment.status === "pending", "order B shipment pending")

    const merchantOrderAResult = await api<OrderViewShape>(
      stack,
      "GET",
      `/merchant/orders/${orderAId}`,
      { token: merchantA.token }
    )
    expectStatus(merchantOrderAResult, 200, "merchant A order detail")
    assertCondition(merchantOrderAResult.body.order.commissionCents === 375, "merchant A order commission 375")
    assertCondition(merchantOrderAResult.body.order.paidCents === 7500, "merchant A order paid 7500")

    const merchantOrderBResult = await api<OrderViewShape>(
      stack,
      "GET",
      `/merchant/orders/${orderBId}`,
      { token: merchantB.token }
    )
    expectStatus(merchantOrderBResult, 200, "merchant B order detail")
    assertCondition(merchantOrderBResult.body.order.commissionCents === 150, "merchant B order commission 150")
    assertCondition(merchantOrderBResult.body.order.paidCents === 3000, "merchant B order paid 3000")

    const inventoryAfterPayA = await getInventory(merchantA)
    const inventoryAfterPayB = await getInventory(merchantB)
    assertLevel(
      inventoryAfterPayA.levels,
      skuA1.id,
      warehouseAId,
      { onHand: 9, reserved: 0, available: 9 },
      "A1 after payment captured"
    )
    assertLevel(
      inventoryAfterPayA.levels,
      skuA2.id,
      warehouseAId,
      { onHand: 9, reserved: 0, available: 9 },
      "A2 after payment captured"
    )
    assertLevel(
      inventoryAfterPayB.levels,
      skuB1.id,
      warehouseBId,
      { onHand: 9, reserved: 0, available: 9 },
      "B1 after payment captured"
    )

    console.log("=== closed-loop: step 7 shipped state machine and confirm receipt ===")

    const trackingNoA = `SF${suffix}`
    const deliverA = await api<OrderViewShape>(
      stack,
      "POST",
      `/merchant/orders/${orderAId}/deliver`,
      { token: merchantA.token, body: { carrier: "SF Express", trackingNo: trackingNoA } }
    )
    expectStatus(deliverA, 200, "deliver order A")
    assertCondition(deliverA.body.order.status === "shipped", `order A status ${deliverA.body.order.status}`)
    assertCondition(deliverA.body.shipment !== null, "order A shipment exists")
    assertCondition(deliverA.body.shipment.status === "shipped", "order A shipment shipped")
    assertCondition(deliverA.body.shipment.carrier === "SF Express", "order A shipment carrier")
    assertCondition(deliverA.body.shipment.trackingNo === trackingNoA, "order A shipment tracking no")

    const storefrontOrderAShipped = await api<StorefrontOrderViewShape>(
      stack,
      "GET",
      `/storefront/orders/${merchantA.tenantId}/${orderAId}`,
      { token: customerToken }
    )
    expectStatus(storefrontOrderAShipped, 200, "customer order A after ship")
    assertCondition(storefrontOrderAShipped.body.order.status === "shipped", "customer sees order A shipped")
    assertCondition(
      storefrontOrderAShipped.body.shipment?.status === "shipped" &&
        storefrontOrderAShipped.body.shipment.trackingNo === trackingNoA,
      "customer sees shipment shipped details"
    )

    const deliverAgain = await api<unknown>(
      stack,
      "POST",
      `/merchant/orders/${orderAId}/deliver`,
      { token: merchantA.token, body: { carrier: "SF Express", trackingNo: trackingNoA } }
    )
    expectRejected(deliverAgain, "deliver shipped order rejected", [422], "illegal transition")

    const deliverBadPayload = await api<unknown>(
      stack,
      "POST",
      `/merchant/orders/${orderAId}/deliver`,
      { token: merchantA.token, body: { carrier: "", trackingNo: "" } }
    )
    expectRejected(deliverBadPayload, "deliver with empty fields rejected", [400], "carrier and trackingNo")

    const deliverMissingFields = await api<unknown>(
      stack,
      "POST",
      `/merchant/orders/${orderAId}/deliver`,
      { token: merchantA.token, body: { carrier: "SF Express" } }
    )
    expectRejected(deliverMissingFields, "deliver with missing trackingNo rejected", [400, 422])

    const deliverNoBody = await api<unknown>(
      stack,
      "POST",
      `/merchant/orders/${orderBId}/deliver`,
      { token: merchantB.token }
    )
    expectRejected(deliverNoBody, "deliver without body rejected", [400])

    const confirmReceiptA = await api<StorefrontOrderViewShape>(
      stack,
      "POST",
      `/storefront/orders/${merchantA.tenantId}/${orderAId}/confirm-receipt`,
      { token: customerToken }
    )
    expectStatus(confirmReceiptA, 200, "confirm receipt order A")
    assertCondition(confirmReceiptA.body.order.status === "completed", "order A completed")
    assertCondition(confirmReceiptA.body.shipment?.status === "delivered", "order A shipment delivered")
    assertCondition(confirmReceiptA.body.shipment?.trackingNo === trackingNoA, "order A tracking preserved")

    const confirmReceiptARepeat = await api<StorefrontOrderViewShape>(
      stack,
      "POST",
      `/storefront/orders/${merchantA.tenantId}/${orderAId}/confirm-receipt`,
      { token: customerToken }
    )
    expectStatus(confirmReceiptARepeat, 200, "repeat confirm receipt order A")
    assertCondition(confirmReceiptARepeat.body.order.status === "completed", "order A still completed")
    assertCondition(confirmReceiptARepeat.body.shipment?.status === "delivered", "order A shipment still delivered")

    const confirmReceiptUnshipped = await api<unknown>(
      stack,
      "POST",
      `/storefront/orders/${merchantB.tenantId}/${orderBId}/confirm-receipt`,
      { token: customerToken }
    )
    expectRejected(confirmReceiptUnshipped, "confirm receipt unshipped rejected", [422], "order_not_shipped")

    const confirmReceiptWrongCustomer = await api<unknown>(
      stack,
      "POST",
      `/storefront/orders/${merchantA.tenantId}/${orderAId}/confirm-receipt`,
      { token: customerBToken }
    )
    expectRejected(confirmReceiptWrongCustomer, "other customer cannot confirm receipt", [403, 404])

    console.log("=== closed-loop: step 8 review on completed order ===")

    const itemA = viewAfterPayA.items.find((item) => item.skuId === skuA1.id) ?? viewAfterPayA.items[0]
    assertCondition(itemA !== undefined, "order A item exists")
    assertCondition(itemA.skuId === skuA1.id, "order A item matches sku A1")
    const itemB = viewAfterPayB.items[0]
    assertCondition(itemB !== undefined, "order B item exists")

    const reviewContent = `Great product ${suffix}`
    const createReviewResult = await api<CustomerReviewShape>(
      stack,
      "POST",
      `/storefront/orders/${merchantA.tenantId}/${orderAId}/items/${itemA.id}/review`,
      { token: customerToken, body: { rating: 5, content: reviewContent } }
    )
    expectOk(createReviewResult, "create review")
    assertCondition(createReviewResult.body.rating === 5, "review rating 5")
    assertCondition(createReviewResult.body.content === reviewContent, "review content matches")
    assertCondition(createReviewResult.body.customerId === customerId, "review customer id")
    assertCondition(createReviewResult.body.orderId === orderAId, "review order id")
    assertCondition(createReviewResult.body.orderItemId === itemA.id, "review order item id")
    assertCondition(createReviewResult.body.productId === productAId, "review product id")
    assertCondition(createReviewResult.body.merchantTenantId === merchantA.tenantId, "review merchant tenant")
    const reviewId = createReviewResult.body.id

    const duplicateReview = await api<unknown>(
      stack,
      "POST",
      `/storefront/orders/${merchantA.tenantId}/${orderAId}/items/${itemA.id}/review`,
      { token: customerToken, body: { rating: 4, content: "Again" } }
    )
    expectRejected(duplicateReview, "duplicate review rejected", [409], "review already exists")

    const reviewOnUncompleted = await api<unknown>(
      stack,
      "POST",
      `/storefront/orders/${merchantB.tenantId}/${orderBId}/items/${itemB.id}/review`,
      { token: customerToken, body: { rating: 4, content: "Not completed" } }
    )
    expectRejected(reviewOnUncompleted, "review on uncompleted order rejected", [422], "order_not_completed")

    const productDetailWithReview = await api<ProductDetailShape>(
      stack,
      "GET",
      `/storefront/products/${productAId}?page=1&pageSize=10`
    )
    expectStatus(productDetailWithReview, 200, "product A detail with review")
    assertCondition(productDetailWithReview.body.rating.count === 1, "product A rating count 1")
    assertCondition(productDetailWithReview.body.rating.average === 5, "product A rating average 5")
    assertCondition(productDetailWithReview.body.reviews.total === 1, "product A reviews total 1")
    const publicReview = productDetailWithReview.body.reviews.items[0]
    assertCondition(publicReview !== undefined, "public review present")
    assertCondition(publicReview.id === reviewId, "public review id matches")
    assertCondition(publicReview.rating === 5, "public review rating 5")
    assertCondition(publicReview.content === reviewContent, "public review content matches")
    assertCondition(publicReview.authorName.includes("***"), "public review author masked")
    assertCondition(!publicReview.authorName.includes("Alice Customer"), "public review author not full name")
    const publicReviewKeys = Object.keys(publicReview).sort()
    assertCondition(
      JSON.stringify(publicReviewKeys) ===
        JSON.stringify(["authorName", "content", "createdAtMs", "id", "rating"]),
      `public review keys safe: ${JSON.stringify(publicReviewKeys)}`
    )

    console.log("=== closed-loop: step 9 refund request approve, reject, restock ===")

    const refundRequestBResult = await api<RefundRequestShape>(
      stack,
      "POST",
      `/storefront/orders/${merchantB.tenantId}/${orderBId}/refund-requests`,
      {
        token: customerToken,
        body: {
          amountCents: 3000,
          reason: "changed mind",
          idempotencyKey: `rr-b-full-${suffix}`
        }
      }
    )
    expectOk(refundRequestBResult, "create refund request order B")
    assertCondition(refundRequestBResult.body.status === "pending", "refund request B pending")
    assertCondition(refundRequestBResult.body.amountCents === 3000, "refund request B amount 3000")
    assertCondition(refundRequestBResult.body.tenantId === merchantB.tenantId, "refund request B tenant")
    assertCondition(refundRequestBResult.body.orderId === orderBId, "refund request B order")
    assertCondition(refundRequestBResult.body.customerId === customerId, "refund request B customer")
    assertCondition(refundRequestBResult.body.refundId === null, "refund request B refund id null")
    const refundRequestBId = refundRequestBResult.body.id
    const refundRequestBKey = `rr-b-full-${suffix}`

    const orderBAfterRefundRequest = await api<StorefrontOrderViewShape>(
      stack,
      "GET",
      `/storefront/orders/${merchantB.tenantId}/${orderBId}`,
      { token: customerToken }
    )
    expectStatus(orderBAfterRefundRequest, 200, "order B after refund request")
    assertCondition(
      orderBAfterRefundRequest.body.order.status === "fulfilling",
      `order B status unchanged ${orderBAfterRefundRequest.body.order.status}`
    )
    assertCondition(
      orderBAfterRefundRequest.body.refundRequests.some((request) => request.id === refundRequestBId),
      "order B view includes refund request"
    )

    const customerRefundRequests = await api<RefundRequestsShape>(
      stack,
      "GET",
      "/storefront/refund-requests",
      { token: customerToken }
    )
    expectStatus(customerRefundRequests, 200, "list customer refund requests")
    assertCondition(
      customerRefundRequests.body.refundRequests.some((request) => request.id === refundRequestBId),
      "customer refund request list includes request B"
    )

    const replayRefundRequest = await api<RefundRequestShape>(
      stack,
      "POST",
      `/storefront/orders/${merchantB.tenantId}/${orderBId}/refund-requests`,
      {
        token: customerToken,
        body: { amountCents: 3000, reason: "changed mind", idempotencyKey: refundRequestBKey }
      }
    )
    expectOk(replayRefundRequest, "replay refund request order B")
    assertCondition(replayRefundRequest.body.id === refundRequestBId, "replayed refund request same id")

    const overRefundRequest = await api<unknown>(
      stack,
      "POST",
      `/storefront/orders/${merchantB.tenantId}/${orderBId}/refund-requests`,
      {
        token: customerToken,
        body: { amountCents: 1, reason: "more", idempotencyKey: `rr-b-over-${suffix}` }
      }
    )
    expectRejected(
      overRefundRequest,
      "refund request exceeding remaining rejected",
      [400, 422],
      "refund_exceeds_refundable"
    )

    const inventoryBeforeRefundApprove = await getInventory(merchantB)
    assertLevel(
      inventoryBeforeRefundApprove.levels,
      skuB1.id,
      warehouseBId,
      { onHand: 9, reserved: 0, available: 9 },
      "B1 before refund approval"
    )

    const approveRefundB = await api<RefundRequestShape>(
      stack,
      "POST",
      `/merchant/refund-requests/${refundRequestBId}/approve`,
      { token: merchantB.token, body: { note: "approved by merchant" } }
    )
    expectStatus(approveRefundB, 200, "approve refund request B")
    assertCondition(approveRefundB.body.status === "approved", "refund request B approved")
    assertCondition(approveRefundB.body.refundId !== null, "refund request B has refund id")
    assertCondition(approveRefundB.body.decidedBy === merchantB.userId, "refund request B decidedBy merchant B")
    assertCondition(approveRefundB.body.decisionNote === "approved by merchant", "refund request B note")
    const refundBId = approveRefundB.body.refundId

    const orderBAfterRefund = await api<StorefrontOrderViewShape>(
      stack,
      "GET",
      `/storefront/orders/${merchantB.tenantId}/${orderBId}`,
      { token: customerToken }
    )
    expectStatus(orderBAfterRefund, 200, "order B after refund approval")
    assertCondition(orderBAfterRefund.body.order.status === "refunded", "order B refunded")
    assertCondition(orderBAfterRefund.body.order.refundedCents === 3000, "order B refundedCents 3000")
    assertCondition(orderBAfterRefund.body.order.refundedCommissionCents === 150, "order B refunded commission 150")
    assertCondition(orderBAfterRefund.body.order.refundedReceivableCents === 2850, "order B refunded receivable 2850")
    assertCondition(orderBAfterRefund.body.refunds.length === 1, "order B has one refund row")
    assertCondition(orderBAfterRefund.body.refunds[0]?.id === refundBId, "order B refund row id")
    assertCondition(orderBAfterRefund.body.refunds[0]?.status === "succeeded", "order B refund succeeded")
    assertCondition(orderBAfterRefund.body.payment?.status === "refunded", "order B payment refunded")

    const inventoryAfterRefundApprove = await getInventory(merchantB)
    assertLevel(
      inventoryAfterRefundApprove.levels,
      skuB1.id,
      warehouseBId,
      { onHand: 10, reserved: 0, available: 10 },
      "B1 restocked after full refund"
    )

    const approveRefundBRepeat = await api<RefundRequestShape>(
      stack,
      "POST",
      `/merchant/refund-requests/${refundRequestBId}/approve`,
      { token: merchantB.token, body: { note: "approved again" } }
    )
    expectStatus(approveRefundBRepeat, 200, "repeat approve refund request B")
    assertCondition(approveRefundBRepeat.body.id === refundRequestBId, "repeat approve same request id")
    assertCondition(approveRefundBRepeat.body.status === "approved", "repeat approve still approved")
    assertCondition(approveRefundBRepeat.body.refundId === refundBId, "repeat approve same refund id")

    const orderBAfterRepeatApprove = await api<StorefrontOrderViewShape>(
      stack,
      "GET",
      `/storefront/orders/${merchantB.tenantId}/${orderBId}`,
      { token: customerToken }
    )
    expectStatus(orderBAfterRepeatApprove, 200, "order B after repeat approve")
    assertCondition(orderBAfterRepeatApprove.body.refunds.length === 1, "repeat approve did not double refund")

    const checkoutB2 = await api<CheckoutResultShape>(stack, "POST", "/storefront/checkout", {
      token: customerToken,
      body: { idempotencyKey: `chk-b2-${suffix}`, addressId: address2Id, coupons: [] }
    })
    expectStatus(checkoutB2, 200, "checkout second order B")
    assertCondition(checkoutB2.body.orders.length === 1, "second B checkout one order")
    const orderB2 = checkoutB2.body.orders[0]?.order
    assertCondition(orderB2 !== undefined, "second B order exists")
    assertCondition(orderB2.tenantId === merchantB.tenantId, "second B order tenant")
    assertCondition(orderB2.subtotalCents === 3000 && orderB2.payableCents === 3000, "second B order amounts")
    assertCondition(orderB2.discountCents === 0, "second B order no discount")
    const orderB2Id = orderB2.id

    const viewAfterPayB2 = await payAndConfirm(orderB2, merchantB.tenantId, "b2")
    assertCondition(viewAfterPayB2.order.status === "fulfilling", "second B order fulfilling")
    assertCondition(viewAfterPayB2.order.commissionCents === 150, "second B order commission 150")

    const refundRequestB2Result = await api<RefundRequestShape>(
      stack,
      "POST",
      `/storefront/orders/${merchantB.tenantId}/${orderB2Id}/refund-requests`,
      {
        token: customerToken,
        body: {
          amountCents: 1000,
          reason: "damaged item",
          idempotencyKey: `rr-b2-${suffix}`
        }
      }
    )
    expectOk(refundRequestB2Result, "create refund request second B order")
    assertCondition(refundRequestB2Result.body.status === "pending", "refund request B2 pending")
    const refundRequestB2Id = refundRequestB2Result.body.id

    const rejectWithoutNote = await api<unknown>(
      stack,
      "POST",
      `/merchant/refund-requests/${refundRequestB2Id}/reject`,
      { token: merchantB.token, body: { note: "   " } }
    )
    expectRejected(rejectWithoutNote, "reject refund without note rejected", [400], "note is required")

    const requestB2StillPending = await api<RefundRequestShape>(
      stack,
      "GET",
      `/merchant/refund-requests/${refundRequestB2Id}`,
      { token: merchantB.token }
    )
    expectStatus(requestB2StillPending, 200, "get refund request B2 after invalid reject")
    assertCondition(requestB2StillPending.body.status === "pending", "refund request B2 still pending")

    const rejectB2 = await api<RefundRequestShape>(
      stack,
      "POST",
      `/merchant/refund-requests/${refundRequestB2Id}/reject`,
      { token: merchantB.token, body: { note: "no evidence" } }
    )
    expectStatus(rejectB2, 200, "reject refund request B2")
    assertCondition(rejectB2.body.status === "rejected", "refund request B2 rejected")
    assertCondition(rejectB2.body.decisionNote === "no evidence", "refund request B2 decision note")
    assertCondition(rejectB2.body.decidedBy === merchantB.userId, "refund request B2 decidedBy")
    assertCondition(rejectB2.body.refundId === null, "refund request B2 has no refund id")

    const orderB2AfterReject = await api<StorefrontOrderViewShape>(
      stack,
      "GET",
      `/storefront/orders/${merchantB.tenantId}/${orderB2Id}`,
      { token: customerToken }
    )
    expectStatus(orderB2AfterReject, 200, "order B2 after reject")
    assertCondition(orderB2AfterReject.body.order.status === "fulfilling", "order B2 unchanged after reject")
    assertCondition(orderB2AfterReject.body.refunds.length === 0, "order B2 has no refunds")
    assertCondition(orderB2AfterReject.body.order.refundedCents === 0, "order B2 refundedCents 0")

    const rejectB2Repeat = await api<RefundRequestShape>(
      stack,
      "POST",
      `/merchant/refund-requests/${refundRequestB2Id}/reject`,
      { token: merchantB.token, body: { note: "still no evidence" } }
    )
    expectStatus(rejectB2Repeat, 200, "repeat reject refund request B2")
    assertCondition(rejectB2Repeat.body.status === "rejected", "repeat reject still rejected")

    const rejectedRequests = await api<RefundRequestsShape>(
      stack,
      "GET",
      "/merchant/refund-requests?status=rejected",
      { token: merchantB.token }
    )
    expectStatus(rejectedRequests, 200, "list rejected merchant refund requests")
    assertCondition(
      rejectedRequests.body.refundRequests.some((request) => request.id === refundRequestB2Id),
      "rejected list includes request B2"
    )

    const inventoryAfterB2 = await getInventory(merchantB)
    assertLevel(
      inventoryAfterB2.levels,
      skuB1.id,
      warehouseBId,
      { onHand: 9, reserved: 0, available: 9 },
      "B1 after second B order captured"
    )

    console.log("=== closed-loop: step 10 reconciliation, settlement, ledger and withdrawals ===")

    const timestamps = [
      orderA.createdAtMs,
      orderB.createdAtMs,
      orderB2.createdAtMs,
      orderA.paidAtMs ?? orderA.createdAtMs,
      orderB.paidAtMs ?? orderB.createdAtMs,
      orderB2.paidAtMs ?? orderB2.createdAtMs,
      Date.now()
    ]
    const dates = new Set(timestamps.map(utcDate))
    if (dates.size !== 1) {
      throw new Error(`closed scenario crossed UTC day boundary: ${JSON.stringify([...dates])}`)
    }
    const businessDate = utcDate(Date.now())

    const reconciliationResult = await api<ReconciliationRunResultShape>(
      stack,
      "POST",
      "/platform/reconciliation/run",
      { token: platformToken, body: { date: businessDate } }
    )
    expectStatus(reconciliationResult, 200, "run reconciliation")
    const runA = reconciliationResult.body.runs.find((run) => run.tenantId === merchantA.tenantId)
    const runB = reconciliationResult.body.runs.find((run) => run.tenantId === merchantB.tenantId)
    assertCondition(runA !== undefined, "reconciliation run for merchant A")
    assertCondition(runB !== undefined, "reconciliation run for merchant B")
    assertCondition(runA.status === "matched", `run A status ${runA.status} expected matched`)
    assertCondition(runA.exceptionCount === 0, `run A exceptions ${runA.exceptionCount}`)
    assertCondition(runA.businessDate === businessDate, "run A business date matches")
    assertCondition(runA.channelNetCents === 7500, `run A channel net ${runA.channelNetCents} expected 7500`)
    assertCondition(runA.ledgerNetCents === 7500, `run A ledger net ${runA.ledgerNetCents} expected 7500`)
    assertCondition(runA.ordersNetCents === 7500, `run A orders net ${runA.ordersNetCents} expected 7500`)
    assertCondition(runB.status === "matched", `run B status ${runB.status} expected matched`)
    assertCondition(runB.exceptionCount === 0, `run B exceptions ${runB.exceptionCount}`)
    assertCondition(runB.channelNetCents === 3000, `run B channel net ${runB.channelNetCents} expected 3000`)
    assertCondition(runB.ledgerNetCents === 3000, `run B ledger net ${runB.ledgerNetCents} expected 3000`)
    assertCondition(runB.ordersNetCents === 3000, `run B orders net ${runB.ordersNetCents} expected 3000`)

    const pendingSettlementsA = await api<SettlementsShape>(
      stack,
      "GET",
      `/platform/finance/settlements?tenantId=${encodeURIComponent(merchantA.tenantId)}&status=pending`,
      { token: platformToken }
    )
    expectStatus(pendingSettlementsA, 200, "list pending settlements A")
    const settlementA = pendingSettlementsA.body.settlements.find(
      (settlement) => settlement.tenantId === merchantA.tenantId
    )
    assertCondition(settlementA !== undefined, "pending settlement for merchant A exists")
    assertCondition(settlementA.amountCents === 7125, `settlement A amount ${settlementA.amountCents} expected 7125`)
    assertCondition(settlementA.businessDate === businessDate, "settlement A business date matches")
    assertCondition(settlementA.reconciliationRunId === runA.id, "settlement A run matches")
    assertCondition(settlementA.status === "pending", "settlement A pending")
    const settlementAId = settlementA.id

    const pendingSettlementsB = await api<SettlementsShape>(
      stack,
      "GET",
      `/platform/finance/settlements?tenantId=${encodeURIComponent(merchantB.tenantId)}&status=pending`,
      { token: platformToken }
    )
    expectStatus(pendingSettlementsB, 200, "list pending settlements B")
    const settlementB = pendingSettlementsB.body.settlements.find(
      (settlement) => settlement.tenantId === merchantB.tenantId
    )
    assertCondition(settlementB !== undefined, "pending settlement for merchant B exists")
    assertCondition(
      settlementB.amountCents === 2850,
      `settlement B amount ${settlementB.amountCents} expected 2850 (receivable 2850 minus refunds 0)`
    )
    assertCondition(settlementB.businessDate === businessDate, "settlement B business date matches")
    assertCondition(settlementB.reconciliationRunId === runB.id, "settlement B run matches")

    const balanceABeforeSettlementResult = await api<MerchantBalanceShape>(
      stack,
      "GET",
      "/merchant/finance/balance",
      { token: merchantA.token }
    )
    expectStatus(balanceABeforeSettlementResult, 200, "merchant A balance before settlement confirm")
    const balanceABeforeSettlement = balanceABeforeSettlementResult.body
    assertCondition(balanceABeforeSettlement.receivableCents === 7125, "A receivable before settlement 7125")
    assertCondition(balanceABeforeSettlement.balanceCents === 0, "A balance before settlement 0")
    assertCondition(
      balanceABeforeSettlement.pendingSettlementCents === 7125,
      "A pending settlement before confirm 7125"
    )
    assertCondition(balanceABeforeSettlement.availableCents === 0, "A available before settlement 0")

    const balanceBBeforeSettlementResult = await api<MerchantBalanceShape>(
      stack,
      "GET",
      "/merchant/finance/balance",
      { token: merchantB.token }
    )
    expectStatus(balanceBBeforeSettlementResult, 200, "merchant B balance before settlement confirm")
    const balanceBBeforeSettlement = balanceBBeforeSettlementResult.body
    assertCondition(balanceBBeforeSettlement.receivableCents === 2850, "B receivable 2850")
    assertCondition(balanceBBeforeSettlement.balanceCents === 0, "B balance 0")
    assertCondition(balanceBBeforeSettlement.pendingSettlementCents === 2850, "B pending settlement 2850")

    const supportConfirmSettlement = await api<unknown>(
      stack,
      "POST",
      `/platform/finance/settlements/${settlementAId}/confirm`,
      { token: supportToken }
    )
    const supportConfirmSettlementStatus = expectRejected(
      supportConfirmSettlement,
      "platform support cannot confirm settlement",
      [403]
    )

    const confirmSettlement = await api<SettlementShape>(
      stack,
      "POST",
      `/platform/finance/settlements/${settlementAId}/confirm`,
      { token: platformToken }
    )
    expectStatus(confirmSettlement, 200, "confirm settlement A")
    assertCondition(confirmSettlement.body.status === "confirmed", "settlement A confirmed")
    assertCondition(confirmSettlement.body.amountCents === 7125, "settlement A confirmed amount 7125")
    assertCondition(
      confirmSettlement.body.ledgerTransactionId !== null,
      "settlement A confirmed ledger transaction id present"
    )
    assertCondition(confirmSettlement.body.confirmedBy === platformLogin.actor.userId, "settlement A confirmedBy")
    const settlementLedgerTransactionId = confirmSettlement.body.ledgerTransactionId

    const confirmSettlementRepeat = await api<SettlementShape>(
      stack,
      "POST",
      `/platform/finance/settlements/${settlementAId}/confirm`,
      { token: platformToken }
    )
    expectStatus(confirmSettlementRepeat, 200, "repeat confirm settlement A")
    assertCondition(
      confirmSettlementRepeat.body.ledgerTransactionId === settlementLedgerTransactionId,
      "repeat settlement confirm same ledger transaction id"
    )

    const balanceAAfterSettlementResult = await api<MerchantBalanceShape>(
      stack,
      "GET",
      "/merchant/finance/balance",
      { token: merchantA.token }
    )
    expectStatus(balanceAAfterSettlementResult, 200, "merchant A balance after settlement confirm")
    const balanceAAfterSettlement = balanceAAfterSettlementResult.body
    assertCondition(balanceAAfterSettlement.receivableCents === 0, "A receivable after settlement 0")
    assertCondition(balanceAAfterSettlement.balanceCents === 7125, "A balance after settlement 7125")
    assertCondition(balanceAAfterSettlement.pendingSettlementCents === 0, "A pending settlement 0")
    assertCondition(balanceAAfterSettlement.pendingWithdrawalCents === 0, "A pending withdrawal 0")
    assertCondition(balanceAAfterSettlement.availableCents === 7125, "A available after settlement 7125")

    const merchantSettlementsA = await api<SettlementsShape>(
      stack,
      "GET",
      "/merchant/finance/settlements?status=confirmed",
      { token: merchantA.token }
    )
    expectStatus(merchantSettlementsA, 200, "merchant A list confirmed settlements")
    assertCondition(
      merchantSettlementsA.body.settlements.some((settlement) => settlement.id === settlementAId),
      "merchant A settlement list includes confirmed settlement"
    )

    const withdrawAmount1 = Math.floor(7125 / 2)
    const withdrawal1Key = `wd-a-1-${suffix}`
    const withdrawal1Result = await api<WithdrawalShape>(
      stack,
      "POST",
      "/merchant/finance/withdrawals",
      {
        token: merchantA.token,
        body: { amountCents: withdrawAmount1, idempotencyKey: withdrawal1Key }
      }
    )
    expectOk(withdrawal1Result, "create withdrawal 1")
    assertCondition(withdrawal1Result.body.status === "requested", "withdrawal 1 requested")
    assertCondition(withdrawal1Result.body.amountCents === withdrawAmount1, "withdrawal 1 amount")
    assertCondition(withdrawal1Result.body.payoutRef === null, "withdrawal 1 payout ref null")
    assertCondition(withdrawal1Result.body.ledgerTransactionId === null, "withdrawal 1 ledger txn null")
    assertCondition(withdrawal1Result.body.requestedBy === merchantA.userId, "withdrawal 1 requestedBy merchant A")
    const withdrawal1Id = withdrawal1Result.body.id

    const withdrawal1Replay = await api<WithdrawalShape>(
      stack,
      "POST",
      "/merchant/finance/withdrawals",
      {
        token: merchantA.token,
        body: { amountCents: withdrawAmount1, idempotencyKey: withdrawal1Key }
      }
    )
    expectOk(withdrawal1Replay, "replay withdrawal 1")
    assertCondition(withdrawal1Replay.body.id === withdrawal1Id, "replayed withdrawal same id")
    assertCondition(withdrawal1Replay.body.status === "requested", "replayed withdrawal still requested")

    const overWithdrawal = await api<unknown>(
      stack,
      "POST",
      "/merchant/finance/withdrawals",
      {
        token: merchantA.token,
        body: {
          amountCents: 7125 - withdrawAmount1 + 1,
          idempotencyKey: `wd-a-over-${suffix}`
        }
      }
    )
    expectRejected(overWithdrawal, "withdrawal exceeding available rejected", [400, 422], "insufficient_balance")

    const balanceAfterWithdrawalRequestResult = await api<MerchantBalanceShape>(
      stack,
      "GET",
      "/merchant/finance/balance",
      { token: merchantA.token }
    )
    expectStatus(balanceAfterWithdrawalRequestResult, 200, "merchant A balance after withdrawal request")
    const balanceAfterWithdrawalRequest = balanceAfterWithdrawalRequestResult.body
    assertCondition(balanceAfterWithdrawalRequest.balanceCents === 7125, "A balance still 7125 after request")
    assertCondition(
      balanceAfterWithdrawalRequest.pendingWithdrawalCents === withdrawAmount1,
      "A pending withdrawal matches request"
    )
    assertCondition(
      balanceAfterWithdrawalRequest.availableCents === 7125 - withdrawAmount1,
      "A available reduced by pending withdrawal"
    )

    const merchantWithdrawalsBeforeApprove = await api<WithdrawalsShape>(
      stack,
      "GET",
      "/merchant/finance/withdrawals",
      { token: merchantA.token }
    )
    expectStatus(merchantWithdrawalsBeforeApprove, 200, "merchant A withdrawals after request")
    assertCondition(
      merchantWithdrawalsBeforeApprove.body.withdrawals.length === 1,
      "exactly one withdrawal after over-limit rejection"
    )
    assertCondition(
      merchantWithdrawalsBeforeApprove.body.withdrawals[0]?.id === withdrawal1Id,
      "merchant withdrawal list contains withdrawal 1"
    )

    const supportApproveWithdrawal = await api<unknown>(
      stack,
      "POST",
      `/platform/finance/withdrawals/${withdrawal1Id}/approve`,
      { token: supportToken, body: { note: "support" } }
    )
    const supportApproveWithdrawalStatus = expectRejected(
      supportApproveWithdrawal,
      "platform support cannot approve withdrawal",
      [403]
    )

    const approveWithdrawal1 = await api<WithdrawalShape>(
      stack,
      "POST",
      `/platform/finance/withdrawals/${withdrawal1Id}/approve`,
      { token: platformToken, body: { note: "paid out" } }
    )
    expectStatus(approveWithdrawal1, 200, "approve withdrawal 1")
    assertCondition(approveWithdrawal1.body.status === "paid", "withdrawal 1 paid")
    assertCondition(
      approveWithdrawal1.body.payoutRef === `MOCK-PAYOUT-${withdrawal1Id}`,
      `withdrawal 1 payout ref ${approveWithdrawal1.body.payoutRef}`
    )
    assertCondition(
      approveWithdrawal1.body.ledgerTransactionId !== null,
      "withdrawal 1 ledger transaction id present"
    )
    assertCondition(approveWithdrawal1.body.decisionNote === "paid out", "withdrawal 1 decision note")
    assertCondition(approveWithdrawal1.body.decidedBy === platformLogin.actor.userId, "withdrawal 1 decidedBy")
    const withdrawalLedgerTransactionId = approveWithdrawal1.body.ledgerTransactionId

    const approveWithdrawal1Repeat = await api<WithdrawalShape>(
      stack,
      "POST",
      `/platform/finance/withdrawals/${withdrawal1Id}/approve`,
      { token: platformToken, body: { note: "paid again" } }
    )
    expectStatus(approveWithdrawal1Repeat, 200, "repeat approve withdrawal 1")
    assertCondition(approveWithdrawal1Repeat.body.status === "paid", "repeat approve still paid")
    assertCondition(
      approveWithdrawal1Repeat.body.ledgerTransactionId === withdrawalLedgerTransactionId,
      "repeat approve same ledger transaction id"
    )

    const balanceAfterWithdrawalPaidResult = await api<MerchantBalanceShape>(
      stack,
      "GET",
      "/merchant/finance/balance",
      { token: merchantA.token }
    )
    expectStatus(balanceAfterWithdrawalPaidResult, 200, "merchant A balance after withdrawal paid")
    const balanceAfterWithdrawalPaid = balanceAfterWithdrawalPaidResult.body
    assertCondition(
      balanceAfterWithdrawalPaid.balanceCents === 7125 - withdrawAmount1,
      `A balance after paid ${balanceAfterWithdrawalPaid.balanceCents} expected ${7125 - withdrawAmount1}`
    )
    assertCondition(balanceAfterWithdrawalPaid.pendingWithdrawalCents === 0, "A pending withdrawal 0 after paid")
    assertCondition(
      balanceAfterWithdrawalPaid.availableCents === 7125 - withdrawAmount1,
      "A available equals balance after paid"
    )

    const withdrawal2Result = await api<WithdrawalShape>(
      stack,
      "POST",
      "/merchant/finance/withdrawals",
      {
        token: merchantA.token,
        body: { amountCents: 1000, idempotencyKey: `wd-a-2-${suffix}` }
      }
    )
    expectOk(withdrawal2Result, "create withdrawal 2")
    assertCondition(withdrawal2Result.body.status === "requested", "withdrawal 2 requested")
    const withdrawal2Id = withdrawal2Result.body.id

    const rejectWithdrawalWithoutNote = await api<unknown>(
      stack,
      "POST",
      `/platform/finance/withdrawals/${withdrawal2Id}/reject`,
      { token: platformToken, body: { note: "   " } }
    )
    expectRejected(rejectWithdrawalWithoutNote, "reject withdrawal without note rejected", [400], "note is required")

    const rejectWithdrawal2 = await api<WithdrawalShape>(
      stack,
      "POST",
      `/platform/finance/withdrawals/${withdrawal2Id}/reject`,
      { token: platformToken, body: { note: "rejected by ops" } }
    )
    expectStatus(rejectWithdrawal2, 200, "reject withdrawal 2")
    assertCondition(rejectWithdrawal2.body.status === "rejected", "withdrawal 2 rejected")
    assertCondition(rejectWithdrawal2.body.decisionNote === "rejected by ops", "withdrawal 2 decision note")
    assertCondition(rejectWithdrawal2.body.ledgerTransactionId === null, "rejected withdrawal no ledger txn")
    assertCondition(rejectWithdrawal2.body.payoutRef === null, "rejected withdrawal no payout ref")

    const rejectWithdrawal2Repeat = await api<WithdrawalShape>(
      stack,
      "POST",
      `/platform/finance/withdrawals/${withdrawal2Id}/reject`,
      { token: platformToken, body: { note: "rejected again" } }
    )
    expectStatus(rejectWithdrawal2Repeat, 200, "repeat reject withdrawal 2")
    assertCondition(rejectWithdrawal2Repeat.body.status === "rejected", "repeat reject still rejected")

    const balanceAfterWithdrawalRejectResult = await api<MerchantBalanceShape>(
      stack,
      "GET",
      "/merchant/finance/balance",
      { token: merchantA.token }
    )
    expectStatus(balanceAfterWithdrawalRejectResult, 200, "merchant A balance after withdrawal reject")
    const balanceAfterWithdrawalReject = balanceAfterWithdrawalRejectResult.body
    assertCondition(
      balanceAfterWithdrawalReject.balanceCents === 7125 - withdrawAmount1,
      "A balance unchanged after rejected withdrawal"
    )
    assertCondition(balanceAfterWithdrawalReject.pendingWithdrawalCents === 0, "A pending withdrawal 0 after reject")
    assertCondition(
      balanceAfterWithdrawalReject.availableCents === 7125 - withdrawAmount1,
      "A available unchanged after rejected withdrawal"
    )

    const merchantWithdrawalsFinal = await api<WithdrawalsShape>(
      stack,
      "GET",
      "/merchant/finance/withdrawals",
      { token: merchantA.token }
    )
    expectStatus(merchantWithdrawalsFinal, 200, "merchant A final withdrawals")
    assertCondition(merchantWithdrawalsFinal.body.withdrawals.length === 2, "merchant A has two withdrawals")
    const paidWithdrawal = merchantWithdrawalsFinal.body.withdrawals.find(
      (withdrawal) => withdrawal.id === withdrawal1Id
    )
    const rejectedWithdrawal = merchantWithdrawalsFinal.body.withdrawals.find(
      (withdrawal) => withdrawal.id === withdrawal2Id
    )
    assertCondition(paidWithdrawal?.status === "paid", "merchant list shows paid withdrawal")
    assertCondition(rejectedWithdrawal?.status === "rejected", "merchant list shows rejected withdrawal")

    const platformPaidWithdrawals = await api<WithdrawalsShape>(
      stack,
      "GET",
      `/platform/finance/withdrawals?tenantId=${encodeURIComponent(merchantA.tenantId)}&status=paid`,
      { token: platformToken }
    )
    expectStatus(platformPaidWithdrawals, 200, "platform list paid withdrawals")
    assertCondition(
      platformPaidWithdrawals.body.withdrawals.some((withdrawal) => withdrawal.id === withdrawal1Id),
      "platform paid withdrawals include withdrawal 1"
    )

    const exportResult = await api<ExportBundleShape>(
      stack,
      "GET",
      `/merchant/export?from=0&to=${Date.now() + 86_400_000}`,
      { token: merchantA.token }
    )
    expectStatus(exportResult, 200, "merchant A export")
    const exportBundle = exportResult.body
    assertCondition(exportBundle.tenantId === merchantA.tenantId, "export tenant A matches")

    const entriesFor = (transactionId: string): ReadonlyArray<ExportLedgerEntryShape> =>
      exportBundle.ledgerEntries.filter((entry) => entry.transactionId === transactionId)

    const assertTransactionEntries = (
      transaction: ExportLedgerTransactionShape,
      expected: ReadonlyArray<{
        readonly account: LedgerAccountName
        readonly direction: "debit" | "credit"
        readonly amountCents: number
      }>,
      label: string
    ): void => {
      const entries = entriesFor(transaction.id)
      assertCondition(entries.length === expected.length, `${label}: entries count ${entries.length} expected ${expected.length}`)
      for (const expectedEntry of expected) {
        const match = entries.find(
          (entry) =>
            entry.account === expectedEntry.account &&
            entry.direction === expectedEntry.direction &&
            entry.amountCents === expectedEntry.amountCents
        )
        assertCondition(
          match !== undefined,
          `${label}: missing entry ${expectedEntry.account}/${expectedEntry.direction}/${expectedEntry.amountCents}; got ${JSON.stringify(entries)}`
        )
      }
      const debit = entries
        .filter((entry) => entry.direction === "debit")
        .reduce((total, entry) => total + entry.amountCents, 0)
      const credit = entries
        .filter((entry) => entry.direction === "credit")
        .reduce((total, entry) => total + entry.amountCents, 0)
      assertCondition(debit === credit, `${label}: debit ${debit} != credit ${credit}`)
      assertCondition(debit === transaction.amountCents, `${label}: debit ${debit} != txn amount ${transaction.amountCents}`)
    }

    for (const transaction of exportBundle.ledgerTransactions) {
      const entries = entriesFor(transaction.id)
      assertCondition(entries.length >= 2, `transaction ${transaction.id} has entries`)
      const debit = entries
        .filter((entry) => entry.direction === "debit")
        .reduce((total, entry) => total + entry.amountCents, 0)
      const credit = entries
        .filter((entry) => entry.direction === "credit")
        .reduce((total, entry) => total + entry.amountCents, 0)
      assertCondition(
        debit === credit && debit === transaction.amountCents,
        `transaction ${transaction.id} balanced debit=${debit} credit=${credit} amount=${transaction.amountCents}`
      )
    }

    const paymentTransaction = exportBundle.ledgerTransactions.find(
      (transaction) => transaction.kind === "payment" && transaction.orderId === orderAId
    )
    assertCondition(paymentTransaction !== undefined, "export has payment transaction for order A")
    assertTransactionEntries(
      paymentTransaction,
      [
        { account: "user_payment", direction: "debit", amountCents: 7500 },
        { account: "merchant_receivable", direction: "credit", amountCents: 7125 },
        { account: "platform_commission", direction: "credit", amountCents: 375 }
      ],
      "payment transaction order A"
    )

    const settlementTransactions = exportBundle.ledgerTransactions.filter(
      (transaction) => transaction.kind === "settlement"
    )
    assertCondition(settlementTransactions.length === 1, "export has exactly one settlement transaction")
    const settlementTransaction = settlementTransactions[0]
    assertCondition(
      settlementTransaction !== undefined && settlementTransaction.id === settlementLedgerTransactionId,
      "settlement transaction id matches confirmed statement"
    )
    assertTransactionEntries(
      settlementTransaction,
      [
        { account: "merchant_receivable", direction: "debit", amountCents: 7125 },
        { account: "merchant_balance", direction: "credit", amountCents: 7125 }
      ],
      "settlement transaction"
    )

    const withdrawalTransactions = exportBundle.ledgerTransactions.filter(
      (transaction) => transaction.kind === "withdrawal"
    )
    assertCondition(withdrawalTransactions.length === 1, "export has exactly one withdrawal transaction")
    const withdrawalTransaction = withdrawalTransactions[0]
    assertCondition(
      withdrawalTransaction !== undefined && withdrawalTransaction.id === withdrawalLedgerTransactionId,
      "withdrawal transaction id matches paid withdrawal"
    )
    assertTransactionEntries(
      withdrawalTransaction,
      [
        { account: "merchant_balance", direction: "debit", amountCents: withdrawAmount1 },
        { account: "merchant_payout", direction: "credit", amountCents: withdrawAmount1 }
      ],
      "withdrawal transaction"
    )
    assertCondition(
      exportBundle.orders.some((order) => order.id === orderAId),
      "export includes order A"
    )
    assertCondition(
      exportBundle.ledgerEntries.length === 7,
      `export ledger entries count ${exportBundle.ledgerEntries.length} expected 7`
    )
    assertCondition(ledgerInvariantsHold(exportBundle.ledgerEntries), "ledger invariants hold for merchant A")

    console.log("=== closed-loop: step 11 platform content and shop profile ===")

    const supportBannerResult = await api<unknown>(
      stack,
      "POST",
      "/platform/banners",
      {
        token: supportToken,
        body: {
          title: "Support Banner",
          imageUrl: "https://example.com/banner.png",
          linkType: "none",
          linkTarget: null,
          sort: 1,
          active: true,
          startAtMs: null,
          endAtMs: null
        }
      }
    )
    const supportBannerStatus = expectRejected(supportBannerResult, "platform support cannot create banner", [403])

    const createBannerResult = await api<BannerShape>(stack, "POST", "/platform/banners", {
      token: platformToken,
      body: {
        title: `Banner ${suffix}`,
        imageUrl: "https://example.com/banner.png",
        linkType: "none",
        linkTarget: null,
        sort: 1,
        active: true,
        startAtMs: null,
        endAtMs: null
      }
    })
    expectOk(createBannerResult, "create banner")
    assertCondition(createBannerResult.body.active, "banner active")
    assertCondition(createBannerResult.body.linkType === "none", "banner link type none")
    assertCondition(createBannerResult.body.linkTarget === null, "banner link target null")
    const bannerId = createBannerResult.body.id

    const homeWithBanner = await api<HomeShape>(stack, "GET", "/storefront/home")
    expectStatus(homeWithBanner, 200, "storefront home with banner")
    assertCondition(homeWithBanner.body.banners.some((banner) => banner.id === bannerId), "home shows active banner")

    const updateBannerResult = await api<BannerShape>(stack, "PUT", `/platform/banners/${bannerId}`, {
      token: platformToken,
      body: { active: false }
    })
    expectOk(updateBannerResult, "deactivate banner")
    assertCondition(!updateBannerResult.body.active, "banner deactivated")

    const homeWithoutBanner = await api<HomeShape>(stack, "GET", "/storefront/home")
    expectStatus(homeWithoutBanner, 200, "storefront home after banner deactivate")
    assertCondition(
      !homeWithoutBanner.body.banners.some((banner) => banner.id === bannerId),
      "home hides inactive banner"
    )

    const platformBanners = await api<BannerListShape>(stack, "GET", "/platform/banners", {
      token: platformToken
    })
    expectStatus(platformBanners, 200, "platform list banners")
    assertCondition(
      platformBanners.body.banners.some((banner) => banner.id === bannerId && !banner.active),
      "platform banner list includes inactive banner"
    )

    const slotKey = `home-${suffix}`
    const createSlotResult = await api<RecommendationSlotViewShape>(
      stack,
      "POST",
      "/platform/recommendation-slots",
      {
        token: platformToken,
        body: {
          key: slotKey,
          title: `Recommended ${suffix}`,
          sort: 1,
          active: true,
          productIds: [productAId]
        }
      }
    )
    expectOk(createSlotResult, "create recommendation slot")
    assertCondition(createSlotResult.body.slot.key === slotKey, "slot key matches")
    assertCondition(createSlotResult.body.items.length === 1, "slot has one item")
    assertCondition(createSlotResult.body.items[0]?.productId === productAId, "slot item product A")
    const slotId = createSlotResult.body.slot.id

    const homeWithSlot = await api<HomeShape>(stack, "GET", "/storefront/home")
    expectStatus(homeWithSlot, 200, "storefront home with recommendation slot")
    const homeSlot = homeWithSlot.body.recommendations.find((slot) => slot.key === slotKey)
    assertCondition(homeSlot !== undefined, "home recommendations include created slot")
    assertCondition(
      homeSlot.products.some((product) => product.id === productAId),
      "home recommendations include product A"
    )

    const deactivateSlotResult = await api<RecommendationSlotViewShape>(
      stack,
      "PUT",
      `/platform/recommendation-slots/${slotId}`,
      { token: platformToken, body: { active: false } }
    )
    expectOk(deactivateSlotResult, "deactivate recommendation slot")
    assertCondition(!deactivateSlotResult.body.slot.active, "recommendation slot deactivated")

    const homeWithoutSlot = await api<HomeShape>(stack, "GET", "/storefront/home")
    expectStatus(homeWithoutSlot, 200, "storefront home after slot deactivate")
    assertCondition(
      !homeWithoutSlot.body.recommendations.some((slot) => slot.key === slotKey),
      "home hides inactive recommendation slot"
    )

    const createActivityResult = await api<ActivitySectionViewShape>(
      stack,
      "POST",
      "/platform/activity-sections",
      {
        token: platformToken,
        body: {
          title: `Activity ${suffix}`,
          tag: "sale",
          description: "Activity description",
          sort: 1,
          active: true,
          startAtMs: null,
          endAtMs: null,
          productIds: [productAId]
        }
      }
    )
    expectOk(createActivityResult, "create activity section")
    assertCondition(createActivityResult.body.section.title === `Activity ${suffix}`, "activity title matches")
    assertCondition(createActivityResult.body.items.length === 1, "activity has one product")
    const activityId = createActivityResult.body.section.id

    const activitiesList = await api<ActivityListShape>(stack, "GET", "/storefront/activities")
    expectStatus(activitiesList, 200, "storefront activities list")
    assertCondition(
      activitiesList.body.sections.some((section) => section.id === activityId),
      "storefront activities include created section"
    )

    const activityDetail = await api<ActivityDetailShape>(
      stack,
      "GET",
      `/storefront/activities/${activityId}`
    )
    expectStatus(activityDetail, 200, "storefront activity detail")
    assertCondition(activityDetail.body.section.id === activityId, "activity detail id matches")
    assertCondition(
      activityDetail.body.products.some((product) => product.id === productAId),
      "activity detail includes product A"
    )
    const homeAfterActivity = await api<HomeShape>(stack, "GET", "/storefront/home")
    expectStatus(homeAfterActivity, 200, "storefront home after activity creation")
    assertCondition(
      homeAfterActivity.body.activities.some((section) => section.id === activityId),
      "home activities include created section"
    )

    const shopDisplayName = `Shop A ${suffix}`
    const updateShopProfile = await api<ShopProfileShape>(
      stack,
      "PUT",
      "/merchant/shop-profile",
      {
        token: merchantA.token,
        body: {
          displayName: shopDisplayName,
          logoUrl: "https://example.com/logo.png",
          announcement: "Welcome to shop A"
        }
      }
    )
    expectStatus(updateShopProfile, 200, "update shop profile A")
    assertCondition(updateShopProfile.body.displayName === shopDisplayName, "shop profile display name updated")
    assertCondition(updateShopProfile.body.updatedBy === merchantA.userId, "shop profile updatedBy")
    assertCondition(updateShopProfile.body.announcement === "Welcome to shop A", "shop profile announcement")

    const shopDetailAfterProfile = await api<ShopDetailShape>(
      stack,
      "GET",
      `/storefront/shops/${merchantA.slug}`
    )
    expectStatus(shopDetailAfterProfile, 200, "storefront shop A after profile update")
    assertCondition(
      shopDetailAfterProfile.body.shop.displayName === shopDisplayName,
      "storefront shop reflects display name"
    )
    assertCondition(
      shopDetailAfterProfile.body.shop.announcement === "Welcome to shop A",
      "storefront shop reflects announcement"
    )
    assertCondition(
      shopDetailAfterProfile.body.products.some((product) => product.id === productAId),
      "storefront shop still shows product A"
    )

    const shopsAfterProfile = await api<ShopListShape>(stack, "GET", "/storefront/shops")
    expectStatus(shopsAfterProfile, 200, "storefront shops after profile update")
    const updatedShopSummary = shopsAfterProfile.body.shops.find((shop) => shop.slug === merchantA.slug)
    assertCondition(
      updatedShopSummary !== undefined && updatedShopSummary.displayName === shopDisplayName,
      "storefront shop list reflects display name"
    )

    const result: Record<string, unknown> = {
      merchants: 2,
      orders: 3,
      paidOrders: 3,
      shippedOrders: 1,
      completedOrders: 1,
      reviewCount: 1,
      refundRequests: 2,
      refundRequestsApproved: 1,
      refundRequestsRejected: 1,
      refundRequestsPending: 0,
      settlementsConfirmed: 1,
      withdrawalsPaid: 1,
      withdrawalsRejected: 1,
      ledgerChecked: true,
      allPassed: true,
      violations: 0,
      amounts: {
        orderA: {
          id: orderAId,
          subtotalCents: orderA.subtotalCents,
          discountCents: orderA.discountCents,
          payableCents: orderA.payableCents,
          commissionCents: 375,
          receivableCents: 7125
        },
        orderB: {
          id: orderBId,
          subtotalCents: orderB.subtotalCents,
          discountCents: orderB.discountCents,
          payableCents: orderB.payableCents,
          commissionCents: 150,
          refundedCents: 3000,
          refundId: refundBId
        },
        orderB2: {
          id: orderB2Id,
          subtotalCents: orderB2.subtotalCents,
          payableCents: orderB2.payableCents,
          commissionCents: 150,
          receivableCents: 2850
        },
        settlementA: 7125,
        settlementB: 2850,
        withdrawalPaid: withdrawAmount1,
        withdrawalRejected: 1000
      },
      reconciliation: {
        businessDate,
        runA: {
          id: runA.id,
          status: runA.status,
          exceptionCount: runA.exceptionCount,
          netCents: runA.ledgerNetCents
        },
        runB: {
          id: runB.id,
          status: runB.status,
          exceptionCount: runB.exceptionCount,
          netCents: runB.ledgerNetCents
        }
      },
      balances: {
        merchantABeforeSettlement: {
          receivableCents: balanceABeforeSettlement.receivableCents,
          balanceCents: balanceABeforeSettlement.balanceCents,
          pendingSettlementCents: balanceABeforeSettlement.pendingSettlementCents,
          pendingWithdrawalCents: balanceABeforeSettlement.pendingWithdrawalCents,
          availableCents: balanceABeforeSettlement.availableCents
        },
        merchantAAfterSettlement: {
          receivableCents: balanceAAfterSettlement.receivableCents,
          balanceCents: balanceAAfterSettlement.balanceCents,
          pendingSettlementCents: balanceAAfterSettlement.pendingSettlementCents,
          pendingWithdrawalCents: balanceAAfterSettlement.pendingWithdrawalCents,
          availableCents: balanceAAfterSettlement.availableCents
        },
        merchantAAfterWithdrawalPaid: {
          receivableCents: balanceAfterWithdrawalPaid.receivableCents,
          balanceCents: balanceAfterWithdrawalPaid.balanceCents,
          pendingSettlementCents: balanceAfterWithdrawalPaid.pendingSettlementCents,
          pendingWithdrawalCents: balanceAfterWithdrawalPaid.pendingWithdrawalCents,
          availableCents: balanceAfterWithdrawalPaid.availableCents
        },
        merchantAAfterWithdrawalRejected: {
          receivableCents: balanceAfterWithdrawalReject.receivableCents,
          balanceCents: balanceAfterWithdrawalReject.balanceCents,
          pendingSettlementCents: balanceAfterWithdrawalReject.pendingSettlementCents,
          pendingWithdrawalCents: balanceAfterWithdrawalReject.pendingWithdrawalCents,
          availableCents: balanceAfterWithdrawalReject.availableCents
        },
        merchantB: {
          receivableCents: balanceBBeforeSettlement.receivableCents,
          balanceCents: balanceBBeforeSettlement.balanceCents,
          pendingSettlementCents: balanceBBeforeSettlement.pendingSettlementCents,
          pendingWithdrawalCents: balanceBBeforeSettlement.pendingWithdrawalCents,
          availableCents: balanceBBeforeSettlement.availableCents
        }
      },
      ledger: {
        paymentTransactionId: paymentTransaction.id,
        settlementTransactionId: settlementLedgerTransactionId,
        withdrawalTransactionId: withdrawalLedgerTransactionId,
        invariantsHold: true
      },
      rbac: {
        supportSettlementConfirmStatus: supportConfirmSettlementStatus,
        supportWithdrawalApproveStatus: supportApproveWithdrawalStatus,
        supportBannerCreateStatus: supportBannerStatus
      },
      content: {
        bannerId,
        recommendationSlotKey: slotKey,
        activityId
      }
    }

    console.log(
      `=== closed-loop summary: merchants=2 orders=3 shippedOrders=1 completedOrders=1 refundRequestsApproved=1 refundRequestsRejected=1 settlementsConfirmed=1 withdrawalsPaid=1 withdrawalsRejected=1 merchantABalanceCents=${balanceAfterWithdrawalReject.balanceCents} ledgerChecked=true allPassed=true ===`
    )

    const evidenceDir = resolve(import.meta.dir, "../../docs/adr/evidence/closed-loop-backend")
    mkdirSync(evidenceDir, { recursive: true })
    writeFileSync(
      resolve(evidenceDir, "closed-loop.json"),
      `${JSON.stringify(
        {
          command: "bun run scripts/acceptance/closed-loop.ts",
          exitCode: 0,
          generatedAt: new Date().toISOString(),
          result: { name: "closed-loop", ...result }
        },
        null,
        2
      )}\n`,
      "utf8"
    )

    await archiveResult("closed-loop", result)
  } finally {
    await stack.stop()
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exit(1)
})
