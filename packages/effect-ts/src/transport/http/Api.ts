import { Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import {
  Actor,
  AuditEntry,
  LoginInput,
  LoginResponse,
  ProvisionTenantInput,
  ProvisionTenantResult,
  RegisterCustomerInput,
  Tenant
} from "../../domain/identity.ts"
import {
  AddSkuInput,
  CreateProductInput,
  CreateWarehouseInput,
  InventoryLevel,
  InventoryMovement,
  ProductWithSkus,
  ReceiveStockInput,
  ReviewProductInput,
  UpdateProductInput,
  Warehouse
} from "../../domain/catalog.ts"
import {
  AddCartItemInput,
  CartView,
  CheckoutInput,
  Order,
  OrderView,
  PayInput,
  RefundResult,
  RequestRefundInput
} from "../../domain/orders.ts"
import {
  CallbackPayload,
  CallbackResult,
  MockConfirmResult,
  Payment
} from "../../domain/payments.ts"
import {
  EffectiveConfig,
  SettingEntry
} from "../../domain/config.ts"
import {
  ApplyMerchantInput,
  MerchantApplication,
  MerchantQualification,
  MerchantSummary,
  ReviewApplicationInput,
  ReviewApplicationResult,
  UpdateQualificationInput
} from "../../domain/onboarding.ts"
import {
  ExportBundle,
  ReconciliationDetail,
  ReconciliationRun,
  RunReconciliationInput
} from "../../domain/reconciliation.ts"
import { OutboxEvent } from "../../domain/outbox.ts"
import {
  ActivitySectionView,
  ActivitySectionsResponse,
  AddFavoriteInput,
  ApproveRefundRequestInput,
  Banner,
  BannersResponse,
  CategoriesResponse,
  Category,
  CategoryTreeResponse,
  CreateActivitySectionInput,
  CreateBannerInput,
  CreateCategoryInput,
  CreateRecommendationSlotInput,
  CreateRefundRequestInput,
  CreateReviewInput,
  CustomerAddress,
  CustomerAddressInput,
  CustomerAddressesResponse,
  CustomerFavorite,
  CustomerReview,
  DeliverOrderInput,
  FavoritesResponse,
  RecommendationSlotView,
  RecommendationSlotsResponse,
  RefundRequest,
  RefundRequestsResponse,
  RejectRefundRequestInput,
  StorefrontActivityDetail,
  StorefrontActivityList,
  StorefrontAddCartItemInput,
  StorefrontCart,
  StorefrontCheckoutInput,
  StorefrontCheckoutResult,
  StorefrontHome,
  StorefrontOrderView,
  StorefrontOrdersResponse,
  StorefrontProductDetail,
  StorefrontProductList,
  StorefrontShopDetail,
  StorefrontShopList,
  StorefrontUpdateCartItemInput,
  UpdateActivitySectionInput,
  UpdateBannerInput,
  UpdateCategoryInput,
  UpdateRecommendationSlotInput,
  UpdateShopProfileInput,
  ShopProfile
} from "../../domain/commerce.ts"
import {
  ApproveWithdrawalInput,
  CreateWithdrawalInput,
  MerchantBalance,
  RejectWithdrawalInput,
  SettlementStatement,
  SettlementsResponse,
  Withdrawal,
  WithdrawalsResponse
} from "../../domain/finance.ts"
import { ApiErrorSchemas } from "./errors.ts"
import {
  AdvanceCollabInput,
  CampaignsView,
  ChatConversation,
  ChatConversationsResponse,
  ChatMessagesResponse,
  ClaimCouponInput,
  CollabItem,
  CollabView,
  CompletenessView,
  ContractActionInput,
  ContractsView,
  CouponGrantView,
  CreateCampaignInput,
  CreateCollabItemInput,
  CreateContractInput,
  CreateConversationInput,
  CreateCrmFollowupInput,
  CreateDocTemplateInput,
  CreateLedgerDocInput,
  CreateLedgerPeriodInput,
  CreateMyExpenseInput,
  CreateMyRequestInput,
  CreateOfflineRecordInput,
  CreatePurchaseInput,
  CreateSubaccountInput,
  CreateSupplierInput,
  CrmView,
  DashboardTodo,
  DashboardView,
  DocTemplate,
  DocTemplatesResponse,
  DocTemplateVersionsResponse,
  ExportCsvResponse,
  GroupBuyJoinResult,
  ImportProductsInput,
  ImportProductsResult,
  JoinGroupBuyInput,
  LedgerView,
  MyCenterView,
  OfflineView,
  PurchasesView,
  ReplyReviewInput,
  ReviewOfflineInput,
  ReviewsView,
  SendChatMessageInput,
  SendMemberCouponInput,
  SettingsView,
  StorefrontPromoView,
  SubaccountsResponse,
  SubmitOfflineInput,
  ToggleTodoInput,
  UpdateCampaignInput,
  UpdateCampaignStatusInput,
  UpdateDocTemplateInput,
  UpdateLedgerDocStatusInput,
  UpdateMyProfileInput,
  UpdateNotificationSettingsInput,
  UpdatePurchaseStatusInput,
  UpdateReviewSettingsInput,
  UpdateSettingsProfileInput
} from "../../domain/merchantUi.ts"
import { HealthGroup } from "./HealthApi.ts"

const IdParams = Schema.Struct({ id: Schema.String })
const CustomerIdParams = Schema.Struct({ customerId: Schema.String })
const KeyParams = Schema.Struct({ key: Schema.String })
const TenantIdParams = Schema.Struct({ tenantId: Schema.String })
const ProviderParams = Schema.Struct({ provider: Schema.String })
const PaymentIdParams = Schema.Struct({ paymentId: Schema.String })
const CartIdParams = Schema.Struct({ cartId: Schema.String })
const RunIdParams = Schema.Struct({ runId: Schema.String })
const SkuIdParams = Schema.Struct({ skuId: Schema.String })
const ProductIdParams = Schema.Struct({ productId: Schema.String })
const SlugParams = Schema.Struct({ slug: Schema.String })
const TenantOrderParams = Schema.Struct({ tenantId: Schema.String, orderId: Schema.String })
const TenantOrderPaymentParams = Schema.Struct({
  tenantId: Schema.String,
  orderId: Schema.String,
  paymentId: Schema.String
})
const TenantOrderItemParams = Schema.Struct({
  tenantId: Schema.String,
  orderId: Schema.String,
  itemId: Schema.String
})

const Empty = Schema.Struct({})
const OkResponse = Schema.Struct({ ok: Schema.Boolean })

const StatusQuery = Schema.Struct({ status: Schema.optional(Schema.String) })
const StatusLimitQuery = Schema.Struct({
  status: Schema.optional(Schema.String),
  limit: Schema.optional(Schema.String)
})
const PlatformStatusTenantQuery = Schema.Struct({
  status: Schema.optional(Schema.String),
  tenantId: Schema.optional(Schema.String)
})
const SkuQuery = Schema.Struct({ skuId: Schema.optional(Schema.String) })
const DateQuery = Schema.Struct({ date: Schema.optional(Schema.String) })
const OutboxQuery = Schema.Struct({
  status: Schema.optional(Schema.String),
  tenantId: Schema.optional(Schema.String)
})
const AuditQuery = Schema.Struct({
  tenantId: Schema.optional(Schema.String),
  action: Schema.optional(Schema.String),
  limit: Schema.optional(Schema.String)
})
const ConfigQuery = Schema.Struct({ tenantId: Schema.optional(Schema.String) })
const RangeQuery = Schema.Struct({
  from: Schema.optional(Schema.String),
  to: Schema.optional(Schema.String)
})
const StorefrontProductQuery = Schema.Struct({
  category: Schema.optional(Schema.String),
  q: Schema.optional(Schema.String),
  sort: Schema.optional(Schema.String),
  minPrice: Schema.optional(Schema.String),
  maxPrice: Schema.optional(Schema.String),
  page: Schema.optional(Schema.String),
  pageSize: Schema.optional(Schema.String)
})
const PageQuery = Schema.Struct({
  page: Schema.optional(Schema.String),
  pageSize: Schema.optional(Schema.String)
})

const SetSettingPayload = Schema.Struct({ value: Schema.Unknown })

const TenantsResponse = Schema.Struct({ tenants: Schema.Array(Tenant) })
const AuditLogsResponse = Schema.Struct({ logs: Schema.Array(AuditEntry) })
const ApplicationsResponse = Schema.Struct({ applications: Schema.Array(MerchantApplication) })
const MerchantsResponse = Schema.Struct({ merchants: Schema.Array(MerchantSummary) })
const ConfigResponse = Schema.Struct({
  defaults: Schema.Array(SettingEntry),
  overrides: Schema.Array(SettingEntry),
  effective: EffectiveConfig
})
const ConfigUpdateResponse = Schema.Struct({
  overrides: Schema.Array(SettingEntry),
  effective: EffectiveConfig
})
const ProductsResponse = Schema.Struct({ products: Schema.Array(ProductWithSkus) })
const WarehousesResponse = Schema.Struct({ warehouses: Schema.Array(Warehouse) })
const InventoryLevelsResponse = Schema.Struct({ levels: Schema.Array(InventoryLevel) })
const MovementsResponse = Schema.Struct({ movements: Schema.Array(InventoryMovement) })
const OrdersResponse = Schema.Struct({ orders: Schema.Array(Order) })
const RunsResponse = Schema.Struct({ runs: Schema.Array(ReconciliationRun) })
const OutboxResponse = Schema.Struct({ events: Schema.Array(OutboxEvent) })

export class AuthGroup extends HttpApiGroup.make("auth")
  .add(
    HttpApiEndpoint.post("login", "/auth/login", {
      payload: LoginInput,
      success: LoginResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("registerCustomer", "/auth/register-customer", {
      payload: RegisterCustomerInput,
      success: Actor,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("me", "/auth/me", {
      success: Actor,
      error: ApiErrorSchemas
    })
  ) {}

export class StorefrontAuthGroup extends HttpApiGroup.make("storefrontAuth")
  .add(
    HttpApiEndpoint.post("register", "/storefront/auth/register", {
      payload: RegisterCustomerInput,
      success: Actor,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("login", "/storefront/auth/login", {
      payload: LoginInput,
      success: LoginResponse,
      error: ApiErrorSchemas
    })
  ) {}

export class StorefrontGroup extends HttpApiGroup.make("storefront")
  .add(
    HttpApiEndpoint.get("home", "/storefront/home", {
      success: StorefrontHome,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("categories", "/storefront/categories", {
      success: CategoryTreeResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listProducts", "/storefront/products", {
      query: StorefrontProductQuery,
      success: StorefrontProductList,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getProduct", "/storefront/products/:id", {
      params: IdParams,
      query: PageQuery,
      success: StorefrontProductDetail,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listShops", "/storefront/shops", {
      success: StorefrontShopList,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getShop", "/storefront/shops/:slug", {
      params: SlugParams,
      success: StorefrontShopDetail,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listActivities", "/storefront/activities", {
      success: StorefrontActivityList,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getActivity", "/storefront/activities/:id", {
      params: IdParams,
      success: StorefrontActivityDetail,
      error: ApiErrorSchemas
    })
  ) {}

export class CustomerGroup extends HttpApiGroup.make("customer")
  .add(
    HttpApiEndpoint.get("listAddresses", "/storefront/addresses", {
      success: CustomerAddressesResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createAddress", "/storefront/addresses", {
      payload: CustomerAddressInput,
      success: CustomerAddress,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.put("updateAddress", "/storefront/addresses/:id", {
      params: IdParams,
      payload: CustomerAddressInput,
      success: CustomerAddress,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.delete("deleteAddress", "/storefront/addresses/:id", {
      params: IdParams,
      success: OkResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("setDefaultAddress", "/storefront/addresses/:id/default", {
      params: IdParams,
      success: CustomerAddress,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listFavorites", "/storefront/favorites", {
      success: FavoritesResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("addFavorite", "/storefront/favorites", {
      payload: AddFavoriteInput,
      success: CustomerFavorite,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.delete("removeFavorite", "/storefront/favorites/:productId", {
      params: ProductIdParams,
      success: OkResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getCart", "/storefront/cart", {
      success: StorefrontCart,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("addCartItem", "/storefront/cart/items", {
      payload: StorefrontAddCartItemInput,
      success: StorefrontCart,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.put("updateCartItem", "/storefront/cart/items/:skuId", {
      params: SkuIdParams,
      payload: StorefrontUpdateCartItemInput,
      success: StorefrontCart,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.delete("removeCartItem", "/storefront/cart/items/:skuId", {
      params: SkuIdParams,
      success: StorefrontCart,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("checkout", "/storefront/checkout", {
      payload: StorefrontCheckoutInput,
      success: StorefrontCheckoutResult,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listOrders", "/storefront/orders", {
      query: StatusLimitQuery,
      success: StorefrontOrdersResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getOrder", "/storefront/orders/:tenantId/:orderId", {
      params: TenantOrderParams,
      success: StorefrontOrderView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("payOrder", "/storefront/orders/:tenantId/:orderId/pay", {
      params: TenantOrderParams,
      payload: PayInput,
      success: Payment,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post(
      "confirmMockPayment",
      "/storefront/orders/:tenantId/:orderId/payments/:paymentId/confirm",
      {
        params: TenantOrderPaymentParams,
        success: MockConfirmResult,
        error: ApiErrorSchemas
      }
    ),
    HttpApiEndpoint.post("cancelOrder", "/storefront/orders/:tenantId/:orderId/cancel", {
      params: TenantOrderParams,
      success: StorefrontOrderView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("confirmReceipt", "/storefront/orders/:tenantId/:orderId/confirm-receipt", {
      params: TenantOrderParams,
      success: StorefrontOrderView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createRefundRequest", "/storefront/orders/:tenantId/:orderId/refund-requests", {
      params: TenantOrderParams,
      payload: CreateRefundRequestInput,
      success: RefundRequest,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listRefundRequests", "/storefront/refund-requests", {
      success: RefundRequestsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createReview", "/storefront/orders/:tenantId/:orderId/items/:itemId/review", {
      params: TenantOrderItemParams,
      payload: CreateReviewInput,
      success: CustomerReview,
      error: ApiErrorSchemas
    })
  ) {}

export class PlatformTenantsGroup extends HttpApiGroup.make("platformTenants")
  .add(
    HttpApiEndpoint.post("createTenant", "/platform/tenants", {
      payload: ProvisionTenantInput,
      success: ProvisionTenantResult,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listTenants", "/platform/tenants", {
      success: TenantsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("auditLogs", "/platform/audit-logs", {
      query: AuditQuery,
      success: AuditLogsResponse,
      error: ApiErrorSchemas
    })
  ) {}

export class OnboardingGroup extends HttpApiGroup.make("onboarding")
  .add(
    HttpApiEndpoint.post("apply", "/onboarding/applications", {
      payload: ApplyMerchantInput,
      success: MerchantApplication,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getApplication", "/onboarding/applications/:id", {
      params: IdParams,
      success: MerchantApplication,
      error: ApiErrorSchemas
    })
  ) {}

export class PlatformMerchantsGroup extends HttpApiGroup.make("platformMerchants")
  .add(
    HttpApiEndpoint.get("listApplications", "/platform/onboarding/applications", {
      query: StatusQuery,
      success: ApplicationsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("approveApplication", "/platform/onboarding/applications/:id/approve", {
      params: IdParams,
      payload: ReviewApplicationInput,
      success: ReviewApplicationResult,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("rejectApplication", "/platform/onboarding/applications/:id/reject", {
      params: IdParams,
      payload: ReviewApplicationInput,
      success: ReviewApplicationResult,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listMerchants", "/platform/merchants", {
      success: MerchantsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.put("updateQualification", "/platform/merchants/:tenantId/qualification", {
      params: TenantIdParams,
      payload: UpdateQualificationInput,
      success: MerchantQualification,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listPlatformProducts", "/platform/products", {
      query: StatusQuery,
      success: ProductsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("reviewProduct", "/platform/products/:id/review", {
      params: IdParams,
      payload: ReviewProductInput,
      success: ProductWithSkus,
      error: ApiErrorSchemas
    })
  ) {}

export class ConfigAdminGroup extends HttpApiGroup.make("configAdmin")
  .add(
    HttpApiEndpoint.get("platformConfig", "/platform/config", {
      query: ConfigQuery,
      success: ConfigResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.put("setPlatformConfig", "/platform/config/:key", {
      params: KeyParams,
      payload: SetSettingPayload,
      success: SettingEntry,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("merchantConfig", "/merchant/config", {
      success: ConfigResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.put("setMerchantConfig", "/merchant/config/:key", {
      params: KeyParams,
      payload: SetSettingPayload,
      success: ConfigUpdateResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.delete("clearMerchantConfig", "/merchant/config/:key", {
      params: KeyParams,
      success: ConfigUpdateResponse,
      error: ApiErrorSchemas
    })
  ) {}

export class CatalogGroup extends HttpApiGroup.make("catalog")
  .add(
    HttpApiEndpoint.get("listPublicProducts", "/catalog/products", {
      success: ProductsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getPublicProduct", "/catalog/products/:id", {
      params: IdParams,
      success: ProductWithSkus,
      error: ApiErrorSchemas
    })
  ) {}

export class MerchantCatalogGroup extends HttpApiGroup.make("merchantCatalog")
  .add(
    HttpApiEndpoint.post("createWarehouse", "/merchant/warehouses", {
      payload: CreateWarehouseInput,
      success: Warehouse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listWarehouses", "/merchant/warehouses", {
      success: WarehousesResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createProduct", "/merchant/products", {
      payload: CreateProductInput,
      success: ProductWithSkus,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listProducts", "/merchant/products", {
      success: ProductsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getProduct", "/merchant/products/:id", {
      params: IdParams,
      success: ProductWithSkus,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.put("updateProduct", "/merchant/products/:id", {
      params: IdParams,
      payload: UpdateProductInput,
      success: ProductWithSkus,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("addSku", "/merchant/products/:id/skus", {
      params: IdParams,
      payload: AddSkuInput,
      success: ProductWithSkus,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("submitProduct", "/merchant/products/:id/submit", {
      params: IdParams,
      success: ProductWithSkus,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("receiveStock", "/merchant/inventory/receive", {
      payload: ReceiveStockInput,
      success: InventoryLevel,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listInventory", "/merchant/inventory", {
      success: InventoryLevelsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listMovements", "/merchant/inventory/movements", {
      query: SkuQuery,
      success: MovementsResponse,
      error: ApiErrorSchemas
    })
  ) {}

export class MerchantStorefrontGroup extends HttpApiGroup.make("merchantStorefront")
  .add(
    HttpApiEndpoint.get("getShopProfile", "/merchant/shop-profile", {
      success: ShopProfile,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.put("updateShopProfile", "/merchant/shop-profile", {
      payload: UpdateShopProfileInput,
      success: ShopProfile,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listRefundRequests", "/merchant/refund-requests", {
      query: StatusLimitQuery,
      success: RefundRequestsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getRefundRequest", "/merchant/refund-requests/:id", {
      params: IdParams,
      success: RefundRequest,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("approveRefundRequest", "/merchant/refund-requests/:id/approve", {
      params: IdParams,
      payload: ApproveRefundRequestInput,
      success: RefundRequest,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("rejectRefundRequest", "/merchant/refund-requests/:id/reject", {
      params: IdParams,
      payload: RejectRefundRequestInput,
      success: RefundRequest,
      error: ApiErrorSchemas
    })
  ) {}

export class MerchantFinanceGroup extends HttpApiGroup.make("merchantFinance")
  .add(
    HttpApiEndpoint.get("getBalance", "/merchant/finance/balance", {
      success: MerchantBalance,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listSettlements", "/merchant/finance/settlements", {
      query: StatusQuery,
      success: SettlementsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listWithdrawals", "/merchant/finance/withdrawals", {
      query: StatusQuery,
      success: WithdrawalsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createWithdrawal", "/merchant/finance/withdrawals", {
      payload: CreateWithdrawalInput,
      success: Withdrawal,
      error: ApiErrorSchemas
    })
  ) {}

export class CartGroup extends HttpApiGroup.make("cart")
  .add(
    HttpApiEndpoint.get("current", "/carts/current", {
      success: CartView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("get", "/carts/:cartId", {
      params: CartIdParams,
      success: CartView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("addItem", "/carts/:cartId/items", {
      params: CartIdParams,
      payload: AddCartItemInput,
      success: CartView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("checkout", "/carts/:cartId/checkout", {
      params: CartIdParams,
      payload: CheckoutInput,
      success: Order,
      error: ApiErrorSchemas
    })
  ) {}

export class OrdersGroup extends HttpApiGroup.make("orders")
  .add(
    HttpApiEndpoint.get("getMyOrder", "/orders/:id", {
      params: IdParams,
      success: OrderView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listMyOrders", "/orders", {
      query: StatusLimitQuery,
      success: OrdersResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("payOrder", "/orders/:id/pay", {
      params: IdParams,
      payload: PayInput,
      success: Payment,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getMerchantOrder", "/merchant/orders/:id", {
      params: IdParams,
      success: OrderView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listMerchantOrders", "/merchant/orders", {
      query: StatusLimitQuery,
      success: OrdersResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("deliverOrder", "/merchant/orders/:id/deliver", {
      params: IdParams,
      payload: DeliverOrderInput,
      success: OrderView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("cancelOrder", "/merchant/orders/:id/cancel", {
      params: IdParams,
      success: OrderView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("refundOrder", "/merchant/orders/:id/refund", {
      params: IdParams,
      payload: RequestRefundInput,
      success: RefundResult,
      error: ApiErrorSchemas
    })
  ) {}

export class PaymentsGroup extends HttpApiGroup.make("payments")
  .add(
    HttpApiEndpoint.post("callback", "/payments/callback/:provider", {
      params: ProviderParams,
      payload: CallbackPayload,
      success: CallbackResult,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("confirmMock", "/mock-payments/:paymentId/confirm", {
      params: PaymentIdParams,
      success: MockConfirmResult,
      error: ApiErrorSchemas
    })
  ) {}

export class ReconciliationGroup extends HttpApiGroup.make("reconciliation")
  .add(
    HttpApiEndpoint.post("run", "/platform/reconciliation/run", {
      payload: RunReconciliationInput,
      success: RunsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listPlatformRuns", "/platform/reconciliation/runs", {
      query: DateQuery,
      success: RunsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getPlatformRun", "/platform/reconciliation/runs/:runId", {
      params: RunIdParams,
      success: ReconciliationDetail,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listTenantRuns", "/merchant/reconciliation/runs", {
      query: DateQuery,
      success: RunsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getTenantRun", "/merchant/reconciliation/runs/:runId", {
      params: RunIdParams,
      success: ReconciliationDetail,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listPlatformOutbox", "/platform/outbox", {
      query: OutboxQuery,
      success: OutboxResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("redriveOutbox", "/platform/outbox/:id/redrive", {
      params: IdParams,
      success: OutboxEvent,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listTenantOutbox", "/merchant/outbox", {
      query: OutboxQuery,
      success: OutboxResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("exportTenant", "/platform/tenants/:tenantId/export", {
      params: TenantIdParams,
      query: RangeQuery,
      success: ExportBundle,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("exportSelf", "/merchant/export", {
      query: RangeQuery,
      success: ExportBundle,
      error: ApiErrorSchemas
    })
  ) {}

export class PlatformContentGroup extends HttpApiGroup.make("platformContent")
  .add(
    HttpApiEndpoint.get("listCategories", "/platform/categories", {
      success: CategoriesResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createCategory", "/platform/categories", {
      payload: CreateCategoryInput,
      success: Category,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.put("updateCategory", "/platform/categories/:id", {
      params: IdParams,
      payload: UpdateCategoryInput,
      success: Category,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.delete("deleteCategory", "/platform/categories/:id", {
      params: IdParams,
      success: OkResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listBanners", "/platform/banners", {
      success: BannersResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createBanner", "/platform/banners", {
      payload: CreateBannerInput,
      success: Banner,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.put("updateBanner", "/platform/banners/:id", {
      params: IdParams,
      payload: UpdateBannerInput,
      success: Banner,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.delete("deleteBanner", "/platform/banners/:id", {
      params: IdParams,
      success: OkResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listRecommendationSlots", "/platform/recommendation-slots", {
      success: RecommendationSlotsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createRecommendationSlot", "/platform/recommendation-slots", {
      payload: CreateRecommendationSlotInput,
      success: RecommendationSlotView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.put("updateRecommendationSlot", "/platform/recommendation-slots/:id", {
      params: IdParams,
      payload: UpdateRecommendationSlotInput,
      success: RecommendationSlotView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.delete("deleteRecommendationSlot", "/platform/recommendation-slots/:id", {
      params: IdParams,
      success: OkResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listActivitySections", "/platform/activity-sections", {
      success: ActivitySectionsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createActivitySection", "/platform/activity-sections", {
      payload: CreateActivitySectionInput,
      success: ActivitySectionView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.put("updateActivitySection", "/platform/activity-sections/:id", {
      params: IdParams,
      payload: UpdateActivitySectionInput,
      success: ActivitySectionView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.delete("deleteActivitySection", "/platform/activity-sections/:id", {
      params: IdParams,
      success: OkResponse,
      error: ApiErrorSchemas
    })
  ) {}

export class PlatformFinanceGroup extends HttpApiGroup.make("platformFinance")
  .add(
    HttpApiEndpoint.get("listSettlements", "/platform/finance/settlements", {
      query: PlatformStatusTenantQuery,
      success: SettlementsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("confirmSettlement", "/platform/finance/settlements/:id/confirm", {
      params: IdParams,
      success: SettlementStatement,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("listWithdrawals", "/platform/finance/withdrawals", {
      query: PlatformStatusTenantQuery,
      success: WithdrawalsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("approveWithdrawal", "/platform/finance/withdrawals/:id/approve", {
      params: IdParams,
      payload: ApproveWithdrawalInput,
      success: Withdrawal,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("rejectWithdrawal", "/platform/finance/withdrawals/:id/reject", {
      params: IdParams,
      payload: RejectWithdrawalInput,
      success: Withdrawal,
      error: ApiErrorSchemas
    })
  ) {}

export class MerchantOpsCoreGroup extends HttpApiGroup.make("merchantOpsCore")
  .add(
    HttpApiEndpoint.get("getDashboard", "/merchant/ops/dashboard", {
      success: DashboardView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("toggleTodo", "/merchant/ops/todos/:id", {
      params: IdParams,
      payload: ToggleTodoInput,
      success: DashboardTodo,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getMyCenter", "/merchant/ops/my", {
      success: MyCenterView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.put("updateMyProfile", "/merchant/ops/my/profile", {
      payload: UpdateMyProfileInput,
      success: MyCenterView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createMyRequest", "/merchant/ops/my/requests", {
      payload: CreateMyRequestInput,
      success: MyCenterView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("withdrawMyRequest", "/merchant/ops/my/requests/:id/withdraw", {
      params: IdParams,
      success: MyCenterView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createMyExpense", "/merchant/ops/my/expenses", {
      payload: CreateMyExpenseInput,
      success: MyCenterView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getCompleteness", "/merchant/ops/completeness", {
      success: CompletenessView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("remindCompleteness", "/merchant/ops/completeness/:id/remind", {
      params: IdParams,
      success: CompletenessView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getLedger", "/merchant/ops/ledger", {
      success: LedgerView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createLedgerDoc", "/merchant/ops/ledger/docs", {
      payload: CreateLedgerDocInput,
      success: LedgerView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("updateLedgerDocStatus", "/merchant/ops/ledger/docs/:id/status", {
      params: IdParams,
      payload: UpdateLedgerDocStatusInput,
      success: LedgerView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createLedgerPeriod", "/merchant/ops/ledger/periods", {
      payload: CreateLedgerPeriodInput,
      success: LedgerView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("advanceLedgerPeriod", "/merchant/ops/ledger/periods/:id/advance", {
      params: IdParams,
      success: LedgerView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getTemplates", "/merchant/ops/templates", {
      success: DocTemplatesResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createTemplate", "/merchant/ops/templates", {
      payload: CreateDocTemplateInput,
      success: DocTemplate,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.put("updateTemplate", "/merchant/ops/templates/:id", {
      params: IdParams,
      payload: UpdateDocTemplateInput,
      success: DocTemplate,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("toggleTemplate", "/merchant/ops/templates/:id/toggle", {
      params: IdParams,
      success: DocTemplate,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("duplicateTemplate", "/merchant/ops/templates/:id/duplicate", {
      params: IdParams,
      success: DocTemplate,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getTemplateVersions", "/merchant/ops/templates/:id/versions", {
      params: IdParams,
      success: DocTemplateVersionsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getCollab", "/merchant/ops/collab", {
      success: CollabView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createCollabItem", "/merchant/ops/collab", {
      payload: CreateCollabItemInput,
      success: CollabItem,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("advanceCollabItem", "/merchant/ops/collab/:id/advance", {
      params: IdParams,
      payload: AdvanceCollabInput,
      success: CollabItem,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getChatConversations", "/merchant/ops/chat/conversations", {
      success: ChatConversationsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createChatConversation", "/merchant/ops/chat/conversations", {
      payload: CreateConversationInput,
      success: ChatConversation,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getChatMessages", "/merchant/ops/chat/conversations/:id/messages", {
      params: IdParams,
      success: ChatMessagesResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("sendChatMessage", "/merchant/ops/chat/conversations/:id/messages", {
      params: IdParams,
      payload: SendChatMessageInput,
      success: ChatMessagesResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getOffline", "/merchant/ops/offline", {
      success: OfflineView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createOfflineRecord", "/merchant/ops/offline", {
      payload: CreateOfflineRecordInput,
      success: OfflineView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("submitOfflineRecord", "/merchant/ops/offline/:id/submit", {
      params: IdParams,
      payload: SubmitOfflineInput,
      success: OfflineView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("reviewOfflineRecord", "/merchant/ops/offline/:id/review", {
      params: IdParams,
      payload: ReviewOfflineInput,
      success: OfflineView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getSubaccounts", "/merchant/ops/subaccounts", {
      success: SubaccountsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createSubaccount", "/merchant/ops/subaccounts", {
      payload: CreateSubaccountInput,
      success: SubaccountsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("toggleSubaccount", "/merchant/ops/subaccounts/:id/toggle", {
      params: IdParams,
      success: SubaccountsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("resetSubaccountPassword", "/merchant/ops/subaccounts/:id/reset-password", {
      params: IdParams,
      success: SubaccountsResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("exportCsv", "/merchant/ops/export", {
      query: Schema.Struct({ kind: Schema.String }),
      success: ExportCsvResponse,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("importProducts", "/merchant/ops/products/import", {
      payload: ImportProductsInput,
      success: ImportProductsResult,
      error: ApiErrorSchemas
    })
  ) {}

export class StorefrontPromoGroup extends HttpApiGroup.make("storefrontPromo")
  .add(
    HttpApiEndpoint.get("getPromos", "/storefront/promos", {
      success: StorefrontPromoView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getMyPromos", "/storefront/promos/mine", {
      success: StorefrontPromoView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("claimCoupon", "/storefront/promos/coupons/claim", {
      payload: ClaimCouponInput,
      success: CouponGrantView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("joinGroupBuy", "/storefront/promos/group-buys/join", {
      payload: JoinGroupBuyInput,
      success: GroupBuyJoinResult,
      error: ApiErrorSchemas
    })
  ) {}

export class MerchantOpsBizGroup extends HttpApiGroup.make("merchantOpsBiz")
  .add(
    HttpApiEndpoint.get("getCrm", "/merchant/ops/crm", {
      success: CrmView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createCrmFollowup", "/merchant/ops/crm/:customerId/followups", {
      params: CustomerIdParams,
      payload: CreateCrmFollowupInput,
      success: CrmView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("sendMemberCoupon", "/merchant/ops/crm/:customerId/coupon", {
      params: CustomerIdParams,
      payload: SendMemberCouponInput,
      success: CrmView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getReviews", "/merchant/ops/reviews", {
      success: ReviewsView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("replyReview", "/merchant/ops/reviews/:id/reply", {
      params: IdParams,
      payload: ReplyReviewInput,
      success: ReviewsView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.put("updateReviewSettings", "/merchant/ops/reviews/settings", {
      payload: UpdateReviewSettingsInput,
      success: ReviewsView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getCampaigns", "/merchant/ops/campaigns", {
      success: CampaignsView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createCampaign", "/merchant/ops/campaigns", {
      payload: CreateCampaignInput,
      success: CampaignsView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.put("updateCampaign", "/merchant/ops/campaigns/:id", {
      params: IdParams,
      payload: UpdateCampaignInput,
      success: CampaignsView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("updateCampaignStatus", "/merchant/ops/campaigns/:id/status", {
      params: IdParams,
      payload: UpdateCampaignStatusInput,
      success: CampaignsView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getPurchases", "/merchant/ops/purchases", {
      success: PurchasesView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createPurchase", "/merchant/ops/purchases", {
      payload: CreatePurchaseInput,
      success: PurchasesView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("updatePurchaseStatus", "/merchant/ops/purchases/:id/status", {
      params: IdParams,
      payload: UpdatePurchaseStatusInput,
      success: PurchasesView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createSupplier", "/merchant/ops/purchases/suppliers", {
      payload: CreateSupplierInput,
      success: PurchasesView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getContracts", "/merchant/ops/contracts", {
      success: ContractsView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("createContract", "/merchant/ops/contracts", {
      payload: CreateContractInput,
      success: ContractsView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.post("contractAction", "/merchant/ops/contracts/:id/action", {
      params: IdParams,
      payload: ContractActionInput,
      success: ContractsView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.get("getSettings", "/merchant/ops/settings", {
      success: SettingsView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.put("updateSettingsProfile", "/merchant/ops/settings/profile", {
      payload: UpdateSettingsProfileInput,
      success: SettingsView,
      error: ApiErrorSchemas
    }),
    HttpApiEndpoint.put("updateNotificationSettings", "/merchant/ops/settings/notifications", {
      payload: UpdateNotificationSettingsInput,
      success: SettingsView,
      error: ApiErrorSchemas
    })
  ) {}

export class Api extends HttpApi.make("fox-mall-api")
  .add(HealthGroup)
  .add(AuthGroup)
  .add(StorefrontAuthGroup)
  .add(StorefrontGroup)
  .add(CustomerGroup)
  .add(PlatformTenantsGroup)
  .add(OnboardingGroup)
  .add(PlatformMerchantsGroup)
  .add(ConfigAdminGroup)
  .add(CatalogGroup)
  .add(MerchantCatalogGroup)
  .add(MerchantStorefrontGroup)
  .add(MerchantFinanceGroup)
  .add(CartGroup)
  .add(OrdersGroup)
  .add(PaymentsGroup)
  .add(ReconciliationGroup)
  .add(PlatformContentGroup)
  .add(PlatformFinanceGroup)
  .add(MerchantOpsCoreGroup)
  .add(MerchantOpsBizGroup)
  .add(StorefrontPromoGroup)
  .annotateMerge(
    OpenApi.annotations({
      title: "fox-mall API",
      version: "1.0.0",
      description: "Multi-tenant marketplace backend (Phase 1: M1-M5 + closed loop)"
    })
  ) {}

export type { Empty }
