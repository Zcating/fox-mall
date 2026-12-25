import { Context, type Effect } from "effect"
import type { AppError } from "../domain/errors.ts"
import type { Actor, AuditEntry, Tenant } from "../domain/identity.ts"
import type {
  InventoryLevel,
  InventoryMovement,
  InventoryReservation,
  Product,
  ProductReview,
  ProductStatus,
  Sku,
  Warehouse
} from "../domain/catalog.ts"
import type {
  Cart,
  CartItem,
  CartStatus,
  Order,
  OrderEventRecord,
  OrderItem,
  OrderStatus,
  Refund,
  Shipment,
  ShipmentStatus
} from "../domain/orders.ts"
import type {
  ChannelTransaction,
  Payment,
  PaymentCallbackRecord,
  PaymentCallbackStatus,
  PaymentStatus,
  PaymentTransition
} from "../domain/payments.ts"
import type { LedgerEntry, LedgerTransaction } from "../domain/ledger.ts"
import type { OutboxEvent, OutboxStatus } from "../domain/outbox.ts"
import type {
  ApplicationStatus,
  MerchantApplication,
  MerchantQualification
} from "../domain/onboarding.ts"
import type {
  ExportBundleEntities,
  ReconciliationData,
  ReconciliationException,
  ReconciliationRun
} from "../domain/reconciliation.ts"

export interface TxRunnerShape {
  readonly run: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E | AppError, R>
}

export class PlatformTx extends Context.Service<PlatformTx, TxRunnerShape>()(
  "effect-ts/application/PlatformTx"
) {}

export class TenantTx extends Context.Service<
  TenantTx,
  {
    readonly run: <A, E, R>(
      tenantId: string,
      effect: Effect.Effect<A, E, R>
    ) => Effect.Effect<A, E | AppError, R>
  }
>()("effect-ts/application/TenantTx") {}

export interface SettingRow {
  readonly key: string
  readonly value: unknown
}

export class SettingsRepo extends Context.Service<
  SettingsRepo,
  {
    listPlatform(): Effect.Effect<ReadonlyArray<SettingRow>, AppError>
    upsertPlatform(key: string, value: unknown, updatedAtMs: number, updatedBy: string): Effect.Effect<void, AppError>
    listTenant(tenantId: string): Effect.Effect<ReadonlyArray<SettingRow>, AppError>
    upsertTenant(
      tenantId: string,
      key: string,
      value: unknown,
      updatedAtMs: number,
      updatedBy: string
    ): Effect.Effect<void, AppError>
    deleteTenant(tenantId: string, key: string): Effect.Effect<void, AppError>
  }
>()("effect-ts/ports/SettingsRepo") {}

export class AuditRepo extends Context.Service<
  AuditRepo,
  {
    insert(entry: AuditEntry): Effect.Effect<void, AppError>
    list(filter: {
      readonly tenantId: string | undefined
      readonly action: string | undefined
      readonly limit: number
    }): Effect.Effect<ReadonlyArray<AuditEntry>, AppError>
  }
>()("effect-ts/ports/AuditRepo") {}

export class TenantsRepo extends Context.Service<
  TenantsRepo,
  {
    findById(id: string): Effect.Effect<Tenant | undefined, AppError>
    findBySlug(slug: string): Effect.Effect<Tenant | undefined, AppError>
    findByProvisionKey(key: string): Effect.Effect<Tenant | undefined, AppError>
    insert(input: {
      readonly id: string
      readonly slug: string
      readonly name: string
      readonly kind: "platform" | "merchant"
      readonly status: "pending" | "active" | "suspended" | "rejected"
      readonly provisionKey: string | null
      readonly createdAtMs: number
    }): Effect.Effect<Tenant, AppError>
    updateStatus(id: string, status: "pending" | "active" | "suspended" | "rejected", updatedAtMs: number): Effect.Effect<void, AppError>
    updateProvisionKey(id: string, provisionKey: string, updatedAtMs: number): Effect.Effect<void, AppError>
    list(): Effect.Effect<ReadonlyArray<Tenant>, AppError>
  }
>()("effect-ts/ports/TenantsRepo") {}

export interface IdpIdentityRow {
  readonly subject: string
  readonly tenantId: string
  readonly email: string
  readonly name: string
  readonly roles: ReadonlyArray<string>
  readonly passwordHash: string
  readonly disabled: boolean
}

export class IdpRepo extends Context.Service<
  IdpRepo,
  {
    insertIdentity(input: {
      readonly id: string
      readonly tenantId: string
      readonly username: string
      readonly passwordHash: string
      readonly subject: string
      readonly email: string
      readonly name: string
      readonly roles: ReadonlyArray<string>
      readonly createdAtMs: number
    }): Effect.Effect<void, AppError>
    findByUsername(username: string): Effect.Effect<IdpIdentityRow | undefined, AppError>
  }
>()("effect-ts/ports/IdpRepo") {}

export class UsersRepo extends Context.Service<
  UsersRepo,
  {
    insert(input: {
      readonly id: string
      readonly tenantId: string
      readonly subject: string
      readonly email: string
      readonly name: string
      readonly roles: ReadonlyArray<string>
      readonly createdAtMs: number
    }): Effect.Effect<Actor, AppError>
    findBySubject(subject: string): Effect.Effect<Actor | undefined, AppError>
    findById(id: string): Effect.Effect<Actor | undefined, AppError>
    listByTenant(tenantId: string): Effect.Effect<ReadonlyArray<Actor>, AppError>
  }
>()("effect-ts/ports/UsersRepo") {}

export class OnboardingRepo extends Context.Service<
  OnboardingRepo,
  {
    insertApplication(application: MerchantApplication): Effect.Effect<void, AppError>
    findApplicationById(id: string): Effect.Effect<MerchantApplication | undefined, AppError>
    findApplicationByTenantId(tenantId: string): Effect.Effect<MerchantApplication | undefined, AppError>
    listApplications(status: ApplicationStatus | undefined): Effect.Effect<ReadonlyArray<MerchantApplication>, AppError>
    updateApplicationReview(
      id: string,
      status: ApplicationStatus,
      reviewNote: string | null,
      reviewedBy: string,
      reviewedAtMs: number
    ): Effect.Effect<MerchantApplication, AppError>
    upsertQualification(qualification: MerchantQualification): Effect.Effect<void, AppError>
    findQualification(tenantId: string): Effect.Effect<MerchantQualification | undefined, AppError>
    listQualifications(): Effect.Effect<ReadonlyArray<MerchantQualification>, AppError>
  }
>()("effect-ts/ports/OnboardingRepo") {}

export class CatalogRepo extends Context.Service<
  CatalogRepo,
  {
    insertProduct(product: Product): Effect.Effect<void, AppError>
    findProduct(tenantId: string, id: string): Effect.Effect<Product | undefined, AppError>
    findProductGlobal(id: string): Effect.Effect<Product | undefined, AppError>
    findProductByIdempotency(tenantId: string, key: string): Effect.Effect<Product | undefined, AppError>
    listProducts(tenantId: string, status: ProductStatus | undefined): Effect.Effect<ReadonlyArray<Product>, AppError>
    listAllProducts(status: ProductStatus | undefined): Effect.Effect<ReadonlyArray<Product>, AppError>
    updateProduct(
      tenantId: string,
      id: string,
      patch: { readonly status: ProductStatus; readonly reviewNote: string | null; readonly updatedAtMs: number }
    ): Effect.Effect<void, AppError>
    updateProductDetails(
      tenantId: string,
      id: string,
      patch: {
        readonly title: string | undefined
        readonly description: string | undefined
        readonly categoryId: string | undefined
        readonly updatedAtMs: number
      }
    ): Effect.Effect<void, AppError>
    insertSku(sku: Sku): Effect.Effect<void, AppError>
    findSku(tenantId: string, id: string): Effect.Effect<Sku | undefined, AppError>
    findSkuByCode(tenantId: string, code: string): Effect.Effect<Sku | undefined, AppError>
    listSkus(tenantId: string, productId: string | undefined): Effect.Effect<ReadonlyArray<Sku>, AppError>
    listAllSkus(): Effect.Effect<ReadonlyArray<Sku>, AppError>
    insertReview(review: ProductReview): Effect.Effect<void, AppError>
  }
>()("effect-ts/ports/CatalogRepo") {}

export class InventoryRepo extends Context.Service<
  InventoryRepo,
  {
    listLevels(
      tenantId: string,
      filter: { readonly skuId: string | undefined; readonly warehouseId: string | undefined }
    ): Effect.Effect<ReadonlyArray<InventoryLevel>, AppError>
    findLevel(tenantId: string, skuId: string, warehouseId: string): Effect.Effect<InventoryLevel | undefined, AppError>
    lockLevel(tenantId: string, skuId: string, warehouseId: string): Effect.Effect<InventoryLevel | undefined, AppError>
    lockLevelsForSku(tenantId: string, skuId: string): Effect.Effect<ReadonlyArray<InventoryLevel>, AppError>
    insertLevelIfAbsent(tenantId: string, skuId: string, warehouseId: string): Effect.Effect<void, AppError>
    updateLevel(level: InventoryLevel): Effect.Effect<void, AppError>
    insertMovement(movement: InventoryMovement): Effect.Effect<boolean, AppError>
    findMovementByIdempotency(tenantId: string, key: string): Effect.Effect<InventoryMovement | undefined, AppError>
    listMovements(
      tenantId: string,
      skuId: string | undefined,
      limit: number
    ): Effect.Effect<ReadonlyArray<InventoryMovement>, AppError>
    insertReservation(reservation: InventoryReservation): Effect.Effect<void, AppError>
    listReservations(tenantId: string, orderId: string): Effect.Effect<ReadonlyArray<InventoryReservation>, AppError>
    updateReservationStatus(
      tenantId: string,
      orderId: string,
      status: "confirmed" | "released",
      updatedAtMs: number
    ): Effect.Effect<void, AppError>
  }
>()("effect-ts/ports/InventoryRepo") {}

export class CartRepo extends Context.Service<
  CartRepo,
  {
    findOpenCart(tenantId: string, customerId: string): Effect.Effect<Cart | undefined, AppError>
    findCart(tenantId: string, cartId: string): Effect.Effect<Cart | undefined, AppError>
    findCartForUpdate(tenantId: string, cartId: string): Effect.Effect<Cart | undefined, AppError>
    insertCart(cart: Cart): Effect.Effect<void, AppError>
    updateCartStatus(tenantId: string, cartId: string, status: CartStatus, updatedAtMs: number): Effect.Effect<void, AppError>
    listCartItems(tenantId: string, cartId: string): Effect.Effect<ReadonlyArray<CartItem>, AppError>
    upsertCartItem(item: CartItem): Effect.Effect<void, AppError>
  }
>()("effect-ts/ports/CartRepo") {}

export class OrdersRepo extends Context.Service<
  OrdersRepo,
  {
    insertOrder(order: Order): Effect.Effect<void, AppError>
    findOrder(tenantId: string, id: string): Effect.Effect<Order | undefined, AppError>
    findOrderForUpdate(tenantId: string, id: string): Effect.Effect<Order | undefined, AppError>
    findOrderByIdempotency(tenantId: string, key: string): Effect.Effect<Order | undefined, AppError>
    listOrders(
      tenantId: string,
      filter: {
        readonly customerId: string | undefined
        readonly status: OrderStatus | undefined
        readonly limit: number
      }
    ): Effect.Effect<ReadonlyArray<Order>, AppError>
    saveOrder(order: Order): Effect.Effect<void, AppError>
    insertOrderEvent(event: OrderEventRecord): Effect.Effect<void, AppError>
    listOrderEvents(tenantId: string, orderId: string): Effect.Effect<ReadonlyArray<OrderEventRecord>, AppError>
    insertOrderItem(item: OrderItem): Effect.Effect<void, AppError>
    listOrderItems(tenantId: string, orderId: string): Effect.Effect<ReadonlyArray<OrderItem>, AppError>
    markOrderItemsRestocked(tenantId: string, itemIds: ReadonlyArray<string>): Effect.Effect<void, AppError>
  }
>()("effect-ts/ports/OrdersRepo") {}

export class PaymentsRepo extends Context.Service<
  PaymentsRepo,
  {
    insertPayment(payment: Payment): Effect.Effect<void, AppError>
    findPayment(tenantId: string, id: string): Effect.Effect<Payment | undefined, AppError>
    findPaymentByOrder(tenantId: string, orderId: string): Effect.Effect<Payment | undefined, AppError>
    findPaymentByIdempotency(tenantId: string, key: string): Effect.Effect<Payment | undefined, AppError>
    lockPayment(tenantId: string, id: string): Effect.Effect<Payment | undefined, AppError>
    updatePaymentStatus(
      tenantId: string,
      id: string,
      status: PaymentStatus,
      updatedAtMs: number,
      capturedAtMs: number | null
    ): Effect.Effect<void, AppError>
    insertPaymentTransition(transition: PaymentTransition): Effect.Effect<boolean, AppError>
    listPaymentTransitions(tenantId: string, paymentId: string): Effect.Effect<ReadonlyArray<PaymentTransition>, AppError>
    insertCallback(callback: PaymentCallbackRecord): Effect.Effect<boolean, AppError>
    findCallbackByEventId(
      tenantId: string,
      provider: string,
      eventId: string
    ): Effect.Effect<PaymentCallbackRecord | undefined, AppError>
    findCallbackByIdempotencyKey(
      tenantId: string,
      provider: string,
      key: string
    ): Effect.Effect<PaymentCallbackRecord | undefined, AppError>
    listCallbacksByPayment(tenantId: string, paymentId: string): Effect.Effect<ReadonlyArray<PaymentCallbackRecord>, AppError>
    updateCallback(
      tenantId: string,
      id: string,
      status: PaymentCallbackStatus,
      appliedAtMs: number | null
    ): Effect.Effect<void, AppError>
  }
>()("effect-ts/ports/PaymentsRepo") {}

export class RefundsRepo extends Context.Service<
  RefundsRepo,
  {
    insertRefund(refund: Refund): Effect.Effect<void, AppError>
    updateRefund(refund: Refund): Effect.Effect<void, AppError>
    findRefund(tenantId: string, id: string): Effect.Effect<Refund | undefined, AppError>
    findRefundByIdempotency(tenantId: string, key: string): Effect.Effect<Refund | undefined, AppError>
    listRefunds(tenantId: string, orderId: string | undefined): Effect.Effect<ReadonlyArray<Refund>, AppError>
  }
>()("effect-ts/ports/RefundsRepo") {}

export class ShipmentsRepo extends Context.Service<
  ShipmentsRepo,
  {
    insertShipmentIfAbsent(shipment: Shipment): Effect.Effect<boolean, AppError>
    findShipmentByOrder(tenantId: string, orderId: string): Effect.Effect<Shipment | undefined, AppError>
    updateShipmentStatus(
      tenantId: string,
      orderId: string,
      status: ShipmentStatus,
      updatedAtMs: number
    ): Effect.Effect<void, AppError>
    updateShipmentDispatch(
      tenantId: string,
      orderId: string,
      carrier: string,
      trackingNo: string,
      updatedAtMs: number
    ): Effect.Effect<void, AppError>
  }
>()("effect-ts/ports/ShipmentsRepo") {}

export class LedgerRepo extends Context.Service<
  LedgerRepo,
  {
    insertTransaction(transaction: LedgerTransaction): Effect.Effect<void, AppError>
    findTransactionByIdempotency(tenantId: string, key: string): Effect.Effect<LedgerTransaction | undefined, AppError>
    insertEntries(entries: ReadonlyArray<LedgerEntry>): Effect.Effect<void, AppError>
    listTransactions(
      tenantId: string,
      filter: { readonly orderId: string | undefined; readonly fromMs: number | undefined; readonly toMs: number | undefined }
    ): Effect.Effect<ReadonlyArray<LedgerTransaction>, AppError>
    listEntries(tenantId: string, transactionId: string | undefined): Effect.Effect<ReadonlyArray<LedgerEntry>, AppError>
  }
>()("effect-ts/ports/LedgerRepo") {}

export class ChannelRepo extends Context.Service<
  ChannelRepo,
  {
    insertIfAbsent(transaction: ChannelTransaction): Effect.Effect<boolean, AppError>
    list(
      tenantId: string,
      filter: { readonly fromMs: number | undefined; readonly toMs: number | undefined; readonly orderId: string | undefined }
    ): Effect.Effect<ReadonlyArray<ChannelTransaction>, AppError>
  }
>()("effect-ts/ports/ChannelRepo") {}

export class OutboxRepo extends Context.Service<
  OutboxRepo,
  {
    append(event: OutboxEvent): Effect.Effect<boolean, AppError>
    findByEventId(tenantId: string, eventId: string): Effect.Effect<OutboxEvent | undefined, AppError>
    findById(id: string): Effect.Effect<OutboxEvent | undefined, AppError>
    list(
      tenantId: string | undefined,
      filter: { readonly status: OutboxStatus | undefined; readonly limit: number }
    ): Effect.Effect<ReadonlyArray<OutboxEvent>, AppError>
    claimDue(
      tenantId: string,
      nowMs: number,
      limit: number,
      leaseMs: number
    ): Effect.Effect<ReadonlyArray<OutboxEvent>, AppError>
    markDelivered(tenantId: string, id: string, deliveredAtMs: number): Effect.Effect<void, AppError>
    markRetry(tenantId: string, id: string, nextAttemptAtMs: number, lastError: string): Effect.Effect<void, AppError>
    markDeadLetter(tenantId: string, id: string, lastError: string): Effect.Effect<void, AppError>
    redrive(id: string, nowMs: number): Effect.Effect<OutboxEvent | undefined, AppError>
    markProcessed(tenantId: string, consumer: string, eventId: string, processedAtMs: number): Effect.Effect<boolean, AppError>
  }
>()("effect-ts/ports/OutboxRepo") {}

export class ReconciliationRepo extends Context.Service<
  ReconciliationRepo,
  {
    findRunByDate(tenantId: string, businessDate: string): Effect.Effect<ReconciliationRun | undefined, AppError>
    findRunById(id: string): Effect.Effect<ReconciliationRun | undefined, AppError>
    insertRun(run: ReconciliationRun): Effect.Effect<void, AppError>
    listRuns(filter: {
      readonly tenantId: string | undefined
      readonly businessDate: string | undefined
    }): Effect.Effect<ReadonlyArray<ReconciliationRun>, AppError>
    insertExceptions(exceptions: ReadonlyArray<ReconciliationException>): Effect.Effect<void, AppError>
    listExceptions(tenantId: string, runId: string): Effect.Effect<ReadonlyArray<ReconciliationException>, AppError>
    dataForRange(tenantId: string, fromMs: number, toMs: number): Effect.Effect<ReconciliationData, AppError>
    settlementTotals(
      tenantId: string,
      fromMs: number,
      toMs: number
    ): Effect.Effect<{ readonly merchantNetCents: number; readonly commissionCents: number; readonly refundCents: number }, AppError>
  }
>()("effect-ts/ports/ReconciliationRepo") {}

export class ExportRepo extends Context.Service<
  ExportRepo,
  {
    collect(tenantId: string, fromMs: number, toMs: number): Effect.Effect<ExportBundleEntities, AppError>
  }
>()("effect-ts/ports/ExportRepo") {}

export type { Sku, Warehouse }
