import { Context, Data, Effect, Layer } from "effect"

export const TENANT_A = "tenant-a"
export const TENANT_B = "tenant-b"
export const ORDERS_PER_TENANT = 100_000
export const CUSTOMERS_PER_TENANT = 1_000
export const ORDER_COLUMNS =
  "id, tenant_id, customer_id, order_no, contact_email, status, amount_cents, created_at"

export type OrderRow = {
  id: number
  tenant_id: string
  customer_id: number
  order_no: string
  contact_email: string
  status: string
  amount_cents: number
  created_at: Date
}

export type OrderTargetRow = OrderRow

export type OrderListRow = {
  id: number
  tenant_id: string
  order_no: string
  status: string
  amount_cents: number
}

export type JoinedCustomerRow = {
  order_id: number
  order_tenant: string
  customer_id: number
  customer_tenant: string
  email: string
}

export type AggregateResult = {
  count: number
  sumAmountCents: number | null
  minTenantId: string | null
  maxTenantId: string | null
}

export type AffectedRow = {
  id: number
  tenant_id: string
}

export type MutationResult = {
  rowCount: number
  affected: ReadonlyArray<AffectedRow>
}

export type ListInput = {
  limit: number
  cursorId: number | null
  tenantIdFilter: string | null
}

export type AggregateInput = {
  tenantIdFilter: string | null
}

export type JoinCustomersInput = {
  limit: number
  customerTenantFilter: string | null
}

export type OrderPatch = {
  status: string
  amountCents: number
}

export type InsertOrderInput = {
  tenantId: string
  customerId: number
  orderNo: string
  contactEmail: string
  status: string
  amountCents: number
}

export type UpsertOrderInput = {
  id: number
  tenantId: string
  customerId: number
  orderNo: string
  contactEmail: string
  status: string
  amountCents: number
}

export type UpdateOwnTenantInput = {
  id: number
  newTenantId: string
  patch: OrderPatch
}

export class DbError extends Data.TaggedError("DbError")<{
  readonly operation: string
  readonly code: string
  readonly message: string
}> {}

export type OrdersServiceShape = {
  readonly findById: (id: number) => Effect.Effect<OrderRow | null, DbError, TenantId>
  readonly list: (input: ListInput) => Effect.Effect<ReadonlyArray<OrderListRow>, DbError, TenantId>
  readonly aggregate: (input: AggregateInput) => Effect.Effect<AggregateResult, DbError, TenantId>
  readonly joinCustomers: (
    input: JoinCustomersInput
  ) => Effect.Effect<ReadonlyArray<JoinedCustomerRow>, DbError, TenantId>
  readonly updateById: (
    id: number,
    patch: OrderPatch
  ) => Effect.Effect<MutationResult, DbError, TenantId>
  readonly deleteById: (id: number) => Effect.Effect<MutationResult, DbError, TenantId>
  readonly insert: (input: InsertOrderInput) => Effect.Effect<OrderRow, DbError, TenantId>
  readonly updateOwnTenant: (
    input: UpdateOwnTenantInput
  ) => Effect.Effect<MutationResult, DbError, TenantId>
  readonly upsert: (input: UpsertOrderInput) => Effect.Effect<MutationResult, DbError, TenantId>
  readonly batchUpdate: (
    ids: ReadonlyArray<number>,
    status: string
  ) => Effect.Effect<MutationResult, DbError, TenantId>
  readonly batchDelete: (
    ids: ReadonlyArray<number>
  ) => Effect.Effect<MutationResult, DbError, TenantId>
}

export class TenantId extends Context.Service<TenantId, { readonly value: string }>()(
  "e2-tenant-isolation/TenantId"
) {}

export class OrdersService extends Context.Service<OrdersService, OrdersServiceShape>()(
  "e2-tenant-isolation/OrdersService"
) {}

export const tenantLayer = (tenantId: string): Layer.Layer<TenantId> =>
  Layer.succeed(TenantId, { value: tenantId })

export const toDbError = (operation: string, error: unknown): DbError => {
  if (error instanceof Error) {
    const code = "code" in error && typeof error.code === "string" ? error.code : "UNKNOWN"
    return new DbError({ operation, code, message: error.message })
  }
  return new DbError({ operation, code: "UNKNOWN", message: String(error) })
}

export const tryPg = <A>(
  operation: string,
  run: () => Promise<A>
): Effect.Effect<A, DbError> =>
  Effect.tryPromise({
    try: run,
    catch: (error) => toDbError(operation, error)
  })
