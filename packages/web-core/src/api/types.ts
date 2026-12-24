import type { operations } from "./schema"

type JsonContent<T> = T extends { content: { "application/json": infer C } } ? C : never

export type OperationName = keyof operations

export type SuccessResponse<Name extends OperationName> =
  operations[Name] extends { responses: { 200: infer R } } ? JsonContent<R> : never

export type RequestBodyOf<Name extends OperationName> =
  operations[Name] extends { requestBody?: { content: { "application/json": infer B } } } ? B : never

export type LoginResponse = SuccessResponse<"auth.login">
export type Actor = LoginResponse["actor"]
export type Tenant = LoginResponse["tenant"]
export type Role = Actor["roles"][number]

export type MeResponse = SuccessResponse<"auth.me">
export type Application = SuccessResponse<"platformMerchants.listApplications">["applications"][number]
export type ApplicationsResponse = SuccessResponse<"platformMerchants.listApplications">
export type MerchantSummary = SuccessResponse<"platformMerchants.listMerchants">["merchants"][number]
export type MerchantQualification = SuccessResponse<"platformMerchants.listMerchants">["merchants"][number]["qualification"]
export type ProductWithSkus = SuccessResponse<"merchantCatalog.listProducts">["products"][number]
export type Sku = ProductWithSkus["skus"][number]
export type Warehouse = SuccessResponse<"merchantCatalog.listWarehouses">["warehouses"][number]
export type InventoryLevel = SuccessResponse<"merchantCatalog.listInventory">["levels"][number]
export type InventoryMovement = SuccessResponse<"merchantCatalog.listMovements">["movements"][number]
export type Order = SuccessResponse<"orders.listMerchantOrders">["orders"][number]
export type OrderView = SuccessResponse<"orders.getMerchantOrder">
export type OrderItem = OrderView["items"][number]
export type Refund = OrderView["refunds"][number]
export type Shipment = NonNullable<OrderView["shipment"]>
export type ReconciliationRun = SuccessResponse<"reconciliation.listPlatformRuns">["runs"][number]
export type ReconciliationDetail = SuccessResponse<"reconciliation.getPlatformRun">
export type ReconciliationException = ReconciliationDetail["exceptions"][number]
export type ExportBundle = SuccessResponse<"reconciliation.exportTenant">
export type ConfigResponse = SuccessResponse<"configAdmin.platformConfig">
export type EffectiveConfig = ConfigResponse["effective"]
export type SettingEntry = ConfigResponse["defaults"][number]
export type SettingKey = SettingEntry["key"]
export type OutboxEvent = SuccessResponse<"reconciliation.listPlatformOutbox">["events"][number]

export type StorefrontHome = SuccessResponse<"storefront.home">
export type StorefrontCategory = SuccessResponse<"storefront.categories">["categories"][number]
export type StorefrontChildCategory = StorefrontCategory["children"][number]
export type StorefrontBanner = StorefrontHome["banners"][number]
export type StorefrontRecommendation = StorefrontHome["recommendations"][number]
export type StorefrontActivity = SuccessResponse<"storefront.listActivities">["sections"][number]
export type StorefrontActivityDetail = SuccessResponse<"storefront.getActivity">
export type StorefrontProductsResponse = SuccessResponse<"storefront.listProducts">
export type StorefrontProduct = StorefrontProductsResponse["items"][number]
export type StorefrontProductDetail = SuccessResponse<"storefront.getProduct">
export type StorefrontSku = StorefrontProductDetail["skus"][number]
export type StorefrontReview = StorefrontProductDetail["reviews"]["items"][number]
export type StorefrontShop = SuccessResponse<"storefront.listShops">["shops"][number]
export type StorefrontShopDetail = SuccessResponse<"storefront.getShop">
export type StorefrontCart = SuccessResponse<"customer.getCart">
export type CartGroup = StorefrontCart["groups"][number]
export type CartItem = CartGroup["items"][number]
export type CartCoupon = CartGroup["coupons"][number]
export type CheckoutResponse = SuccessResponse<"customer.checkout">
export type CheckoutOrder = CheckoutResponse["orders"][number]
export type PaymentView = SuccessResponse<"customer.payOrder">
export type CustomerOrdersResponse = SuccessResponse<"customer.listOrders">
export type CustomerOrderSummary = CustomerOrdersResponse["orders"][number]
export type CustomerOrder = SuccessResponse<"customer.getOrder">
export type CustomerOrderItem = CustomerOrder["items"][number]
export type CustomerRefundRequest = CustomerOrder["refundRequests"][number]
export type CustomerRefundRequestsResponse = SuccessResponse<"customer.listRefundRequests">
export type CustomerAddress = SuccessResponse<"customer.listAddresses">["addresses"][number]
export type CustomerFavoritesResponse = SuccessResponse<"customer.listFavorites">
export type CustomerFavorite = CustomerFavoritesResponse["favorites"][number]
export type ShopProfile = SuccessResponse<"merchantStorefront.getShopProfile">
export type MerchantRefundRequestsResponse = SuccessResponse<"merchantStorefront.listRefundRequests">
export type MerchantRefundRequest = MerchantRefundRequestsResponse["refundRequests"][number]
export type MerchantBalance = SuccessResponse<"merchantFinance.getBalance">
export type MerchantSettlementsResponse = SuccessResponse<"merchantFinance.listSettlements">
export type MerchantSettlement = MerchantSettlementsResponse["settlements"][number]
export type MerchantWithdrawalsResponse = SuccessResponse<"merchantFinance.listWithdrawals">
export type MerchantWithdrawal = MerchantWithdrawalsResponse["withdrawals"][number]
export type PlatformCategoriesResponse = SuccessResponse<"platformContent.listCategories">
export type PlatformCategory = PlatformCategoriesResponse["categories"][number]
export type PlatformBannersResponse = SuccessResponse<"platformContent.listBanners">
export type PlatformBanner = PlatformBannersResponse["banners"][number]
export type PlatformRecommendationSlotsResponse = SuccessResponse<"platformContent.listRecommendationSlots">
export type PlatformRecommendationSlot = PlatformRecommendationSlotsResponse["slots"][number]
export type PlatformActivitySectionsResponse = SuccessResponse<"platformContent.listActivitySections">
export type PlatformActivitySection = PlatformActivitySectionsResponse["sections"][number]
export type PlatformSettlementsResponse = SuccessResponse<"platformFinance.listSettlements">
export type PlatformSettlement = PlatformSettlementsResponse["settlements"][number]
export type PlatformWithdrawalsResponse = SuccessResponse<"platformFinance.listWithdrawals">
export type PlatformWithdrawal = PlatformWithdrawalsResponse["withdrawals"][number]

export type Payloads = {
  [Name in OperationName]: RequestBodyOf<Name>
}
