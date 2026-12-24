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
import { ApiErrorSchemas } from "./errors.ts"
import { HealthGroup } from "./HealthApi.ts"

const IdParams = Schema.Struct({ id: Schema.String })
const KeyParams = Schema.Struct({ key: Schema.String })
const TenantIdParams = Schema.Struct({ tenantId: Schema.String })
const ProviderParams = Schema.Struct({ provider: Schema.String })
const PaymentIdParams = Schema.Struct({ paymentId: Schema.String })
const CartIdParams = Schema.Struct({ cartId: Schema.String })
const RunIdParams = Schema.Struct({ runId: Schema.String })

const Empty = Schema.Struct({})

const StatusQuery = Schema.Struct({ status: Schema.optional(Schema.String) })
const StatusLimitQuery = Schema.Struct({
  status: Schema.optional(Schema.String),
  limit: Schema.optional(Schema.String)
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

export class Api extends HttpApi.make("fox-mall-api")
  .add(HealthGroup)
  .add(AuthGroup)
  .add(PlatformTenantsGroup)
  .add(OnboardingGroup)
  .add(PlatformMerchantsGroup)
  .add(ConfigAdminGroup)
  .add(CatalogGroup)
  .add(MerchantCatalogGroup)
  .add(CartGroup)
  .add(OrdersGroup)
  .add(PaymentsGroup)
  .add(ReconciliationGroup)
  .annotateMerge(
    OpenApi.annotations({
      title: "fox-mall API",
      version: "1.0.0",
      description: "Multi-tenant marketplace backend (Phase 1: M1-M5)"
    })
  ) {}

export type { Empty }
