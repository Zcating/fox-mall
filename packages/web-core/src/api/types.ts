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

export type Payloads = {
  [Name in OperationName]: RequestBodyOf<Name>
}
