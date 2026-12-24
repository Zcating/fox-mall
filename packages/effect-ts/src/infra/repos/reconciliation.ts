import { Effect, Layer, Schema } from "effect"
import { SqlClient, SqlError } from "effect/sql"
import { CurrentSql } from "../db/Database.ts"
import type { AppError } from "../../domain/errors.ts"
import { PersistenceError } from "../../domain/errors.ts"
import {
  ExceptionKind,
  ReconciliationStatus,
  type ExportBundleEntities,
  type OrderNet,
  type ReconciliationData,
  type ReconciliationException,
  type ReconciliationRun
} from "../../domain/reconciliation.ts"
import {
  OrderStatus,
  RefundReason,
  RefundStatus,
  ShipmentStatus,
  type Order,
  type OrderItem,
  type Refund,
  type Shipment
} from "../../domain/orders.ts"
import { PaymentStatus, type ChannelTransaction, type Payment } from "../../domain/payments.ts"
import {
  LedgerAccount,
  LedgerDirection,
  LedgerTransactionKind,
  type LedgerEntry,
  type LedgerTransaction
} from "../../domain/ledger.ts"
import { InventoryMovementType, type InventoryMovement } from "../../domain/catalog.ts"
import { ExportRepo, ReconciliationRepo } from "../../application/ports.ts"
import { mapUniqueViolation } from "./util.ts"

const withSql = <A>(
  fn: (sql: SqlClient.SqlClient) => Effect.Effect<A, SqlError.SqlError | AppError>
): Effect.Effect<A, AppError> =>
  Effect.gen(function*() {
    const sql = yield* CurrentSql
    if (sql === undefined) {
      return yield* Effect.die("no active database transaction")
    }
    return yield* fn(sql)
  }).pipe(
    Effect.mapError((error) =>
      error instanceof SqlError.SqlError
        ? new PersistenceError({ message: error.message })
        : error
    )
  )

const decode = <A>(schema: Schema.Decoder<A>, row: unknown): A =>
  Schema.decodeUnknownSync(schema)(row)

const runRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  business_date: Schema.String,
  channel_net_cents: Schema.Number,
  ledger_net_cents: Schema.Number,
  orders_net_cents: Schema.Number,
  exception_count: Schema.Number,
  status: ReconciliationStatus,
  created_at_ms: Schema.Number
})

const runColumns = `
  id, tenant_id, business_date, channel_net_cents, ledger_net_cents, orders_net_cents,
  exception_count, status, created_at_ms::double precision AS created_at_ms
`

const decodeRunRow = (row: unknown): ReconciliationRun => {
  const decoded = decode(runRowSchema, row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    businessDate: decoded.business_date,
    channelNetCents: decoded.channel_net_cents,
    ledgerNetCents: decoded.ledger_net_cents,
    ordersNetCents: decoded.orders_net_cents,
    exceptionCount: decoded.exception_count,
    status: decoded.status,
    createdAtMs: decoded.created_at_ms
  }
}

const exceptionRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  run_id: Schema.String,
  order_id: Schema.String,
  kind: ExceptionKind,
  channel_net_cents: Schema.NullOr(Schema.Number),
  ledger_net_cents: Schema.NullOr(Schema.Number),
  orders_net_cents: Schema.NullOr(Schema.Number),
  detail: Schema.String,
  created_at_ms: Schema.Number
})

const exceptionColumns = `
  id, tenant_id, run_id, order_id, kind, channel_net_cents, ledger_net_cents,
  orders_net_cents, detail, created_at_ms::double precision AS created_at_ms
`

const decodeExceptionRow = (row: unknown): ReconciliationException => {
  const decoded = decode(exceptionRowSchema, row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    runId: decoded.run_id,
    orderId: decoded.order_id,
    kind: decoded.kind,
    channelNetCents: decoded.channel_net_cents,
    ledgerNetCents: decoded.ledger_net_cents,
    ordersNetCents: decoded.orders_net_cents,
    detail: decoded.detail,
    createdAtMs: decoded.created_at_ms
  }
}

interface OrderNetRow {
  readonly order_id: string
  readonly net: number
}

const toOrderNets = (rows: ReadonlyArray<OrderNetRow>): ReadonlyArray<OrderNet> =>
  rows.map((row) => ({ orderId: row.order_id, netCents: row.net }))

const orderRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  order_no: Schema.String,
  customer_id: Schema.String,
  cart_id: Schema.NullOr(Schema.String),
  status: OrderStatus,
  currency: Schema.String,
  subtotal_cents: Schema.Number,
  discount_cents: Schema.Number,
  payable_cents: Schema.Number,
  paid_cents: Schema.Number,
  commission_cents: Schema.Number,
  refunded_cents: Schema.Number,
  refunded_commission_cents: Schema.Number,
  refunded_receivable_cents: Schema.Number,
  coupon_code: Schema.NullOr(Schema.String),
  pre_refund_status: Schema.NullOr(OrderStatus),
  cancel_reason: Schema.NullOr(Schema.String),
  idempotency_key: Schema.String,
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number,
  paid_at_ms: Schema.NullOr(Schema.Number),
  address_recipient: Schema.NullOr(Schema.String),
  address_phone: Schema.NullOr(Schema.String),
  address_province: Schema.NullOr(Schema.String),
  address_city: Schema.NullOr(Schema.String),
  address_district: Schema.NullOr(Schema.String),
  address_detail: Schema.NullOr(Schema.String)
})

const orderColumns = `
  id, tenant_id, order_no, customer_id, cart_id, status, currency, subtotal_cents,
  discount_cents, payable_cents, paid_cents, commission_cents, refunded_cents,
  refunded_commission_cents, refunded_receivable_cents, coupon_code, pre_refund_status,
  cancel_reason, idempotency_key, created_at_ms::double precision AS created_at_ms,
  updated_at_ms::double precision AS updated_at_ms,
  paid_at_ms::double precision AS paid_at_ms,
  address_recipient, address_phone, address_province, address_city, address_district, address_detail
`

const decodeOrderRow = (row: unknown): Order => {
  const decoded = decode(orderRowSchema, row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    orderNo: decoded.order_no,
    customerId: decoded.customer_id,
    cartId: decoded.cart_id,
    status: decoded.status,
    currency: decoded.currency,
    subtotalCents: decoded.subtotal_cents,
    discountCents: decoded.discount_cents,
    payableCents: decoded.payable_cents,
    paidCents: decoded.paid_cents,
    commissionCents: decoded.commission_cents,
    refundedCents: decoded.refunded_cents,
    refundedCommissionCents: decoded.refunded_commission_cents,
    refundedReceivableCents: decoded.refunded_receivable_cents,
    couponCode: decoded.coupon_code,
    preRefundStatus: decoded.pre_refund_status,
    cancelReason: decoded.cancel_reason,
    idempotencyKey: decoded.idempotency_key,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms,
    paidAtMs: decoded.paid_at_ms,
    shippingAddress:
      decoded.address_recipient === null ||
      decoded.address_phone === null ||
      decoded.address_province === null ||
      decoded.address_city === null ||
      decoded.address_district === null ||
      decoded.address_detail === null
        ? null
        : {
            recipientName: decoded.address_recipient,
            phone: decoded.address_phone,
            province: decoded.address_province,
            city: decoded.address_city,
            district: decoded.address_district,
            detail: decoded.address_detail
          }
  }
}

const orderItemRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  order_id: Schema.String,
  sku_id: Schema.String,
  warehouse_id: Schema.String,
  qty: Schema.Number,
  unit_price_cents: Schema.Number,
  product_title: Schema.String,
  sku_name: Schema.String,
  restocked: Schema.Boolean,
  created_at_ms: Schema.Number
})

const decodeOrderItemRow = (row: unknown): OrderItem => {
  const decoded = decode(orderItemRowSchema, row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    orderId: decoded.order_id,
    skuId: decoded.sku_id,
    warehouseId: decoded.warehouse_id,
    qty: decoded.qty,
    unitPriceCents: decoded.unit_price_cents,
    productTitle: decoded.product_title,
    skuName: decoded.sku_name,
    restocked: decoded.restocked,
    createdAtMs: decoded.created_at_ms
  }
}

const paymentRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  order_id: Schema.String,
  provider: Schema.String,
  provider_payment_id: Schema.String,
  amount_cents: Schema.Number,
  currency: Schema.String,
  status: PaymentStatus,
  idempotency_key: Schema.String,
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number,
  captured_at_ms: Schema.NullOr(Schema.Number)
})

const paymentColumns = `
  id, tenant_id, order_id, provider, provider_payment_id, amount_cents, currency, status,
  idempotency_key, created_at_ms::double precision AS created_at_ms,
  updated_at_ms::double precision AS updated_at_ms,
  captured_at_ms::double precision AS captured_at_ms
`

const decodePaymentRow = (row: unknown): Payment => {
  const decoded = decode(paymentRowSchema, row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    orderId: decoded.order_id,
    provider: decoded.provider,
    providerPaymentId: decoded.provider_payment_id,
    amountCents: decoded.amount_cents,
    currency: decoded.currency,
    status: decoded.status,
    idempotencyKey: decoded.idempotency_key,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms,
    capturedAtMs: decoded.captured_at_ms
  }
}

const refundRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  order_id: Schema.String,
  payment_id: Schema.String,
  amount_cents: Schema.Number,
  reason: RefundReason,
  status: RefundStatus,
  provider_refund_id: Schema.NullOr(Schema.String),
  commission_reversal_cents: Schema.Number,
  receivable_reversal_cents: Schema.Number,
  idempotency_key: Schema.String,
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

const refundColumns = `
  id, tenant_id, order_id, payment_id, amount_cents, reason, status, provider_refund_id,
  commission_reversal_cents, receivable_reversal_cents, idempotency_key,
  created_at_ms::double precision AS created_at_ms,
  updated_at_ms::double precision AS updated_at_ms
`

const decodeRefundRow = (row: unknown): Refund => {
  const decoded = decode(refundRowSchema, row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    orderId: decoded.order_id,
    paymentId: decoded.payment_id,
    amountCents: decoded.amount_cents,
    reason: decoded.reason,
    status: decoded.status,
    providerRefundId: decoded.provider_refund_id,
    commissionReversalCents: decoded.commission_reversal_cents,
    receivableReversalCents: decoded.receivable_reversal_cents,
    idempotencyKey: decoded.idempotency_key,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms
  }
}

const shipmentRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  order_id: Schema.String,
  payment_id: Schema.String,
  status: ShipmentStatus,
  carrier: Schema.NullOr(Schema.String),
  tracking_no: Schema.NullOr(Schema.String),
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

const shipmentColumns = `
  id, tenant_id, order_id, payment_id, status, carrier, tracking_no,
  created_at_ms::double precision AS created_at_ms,
  updated_at_ms::double precision AS updated_at_ms
`

const decodeShipmentRow = (row: unknown): Shipment => {
  const decoded = decode(shipmentRowSchema, row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    orderId: decoded.order_id,
    paymentId: decoded.payment_id,
    status: decoded.status,
    carrier: decoded.carrier,
    trackingNo: decoded.tracking_no,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms
  }
}

const ledgerTransactionRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  kind: LedgerTransactionKind,
  order_id: Schema.String,
  payment_id: Schema.String,
  refund_id: Schema.NullOr(Schema.String),
  amount_cents: Schema.Number,
  idempotency_key: Schema.String,
  created_at_ms: Schema.Number
})

const ledgerTransactionColumns = `
  id, tenant_id, kind, order_id, payment_id, refund_id, amount_cents, idempotency_key,
  created_at_ms::double precision AS created_at_ms
`

const decodeLedgerTransactionRow = (row: unknown): LedgerTransaction => {
  const decoded = decode(ledgerTransactionRowSchema, row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    kind: decoded.kind,
    orderId: decoded.order_id,
    paymentId: decoded.payment_id,
    refundId: decoded.refund_id,
    amountCents: decoded.amount_cents,
    idempotencyKey: decoded.idempotency_key,
    createdAtMs: decoded.created_at_ms
  }
}

const ledgerEntryRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  transaction_id: Schema.String,
  account: LedgerAccount,
  direction: LedgerDirection,
  amount_cents: Schema.Number,
  created_at_ms: Schema.Number
})

const decodeLedgerEntryRow = (row: unknown): LedgerEntry => {
  const decoded = decode(ledgerEntryRowSchema, row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    transactionId: decoded.transaction_id,
    account: decoded.account,
    direction: decoded.direction,
    amountCents: decoded.amount_cents,
    createdAtMs: decoded.created_at_ms
  }
}

const movementRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  sku_id: Schema.String,
  warehouse_id: Schema.String,
  order_id: Schema.NullOr(Schema.String),
  type: InventoryMovementType,
  qty: Schema.Number,
  on_hand_after: Schema.Number,
  reserved_after: Schema.Number,
  available_after: Schema.Number,
  idempotency_key: Schema.NullOr(Schema.String),
  created_at_ms: Schema.Number
})

const movementColumns = `
  id, tenant_id, sku_id, warehouse_id, order_id, type, qty, on_hand_after,
  reserved_after, available_after, idempotency_key,
  created_at_ms::double precision AS created_at_ms
`

const decodeMovementRow = (row: unknown): InventoryMovement => {
  const decoded = decode(movementRowSchema, row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    skuId: decoded.sku_id,
    warehouseId: decoded.warehouse_id,
    orderId: decoded.order_id,
    type: decoded.type,
    qty: decoded.qty,
    onHandAfter: decoded.on_hand_after,
    reservedAfter: decoded.reserved_after,
    availableAfter: decoded.available_after,
    idempotencyKey: decoded.idempotency_key,
    createdAtMs: decoded.created_at_ms
  }
}

const channelRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  provider: Schema.String,
  provider_txn_id: Schema.String,
  kind: Schema.Literals(["payment", "refund"]),
  order_id: Schema.String,
  payment_id: Schema.String,
  refund_id: Schema.NullOr(Schema.String),
  amount_cents: Schema.Number,
  created_at_ms: Schema.Number
})

const channelColumns = `
  id, tenant_id, provider, provider_txn_id, kind, order_id, payment_id, refund_id,
  amount_cents, created_at_ms::double precision AS created_at_ms
`

const decodeChannelRow = (row: unknown): ChannelTransaction => {
  const decoded = decode(channelRowSchema, row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    provider: decoded.provider,
    providerTxnId: decoded.provider_txn_id,
    kind: decoded.kind,
    orderId: decoded.order_id,
    paymentId: decoded.payment_id,
    refundId: decoded.refund_id,
    amountCents: decoded.amount_cents,
    createdAtMs: decoded.created_at_ms
  }
}

export const ReconciliationRepoLive = Layer.effect(
  ReconciliationRepo,
  Effect.gen(function*() {
    const findRunByDate: ReconciliationRepo["Service"]["findRunByDate"] = (tenantId, businessDate) =>
      withSql((sql) =>
        sql.unsafe<Record<string, unknown>>(
          `SELECT ${runColumns} FROM reconciliation_runs WHERE tenant_id = $1 AND business_date = $2`,
          [tenantId, businessDate]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeRunRow(rows[0]))))
      )

    const findRunById: ReconciliationRepo["Service"]["findRunById"] = (id) =>
      withSql((sql) =>
        sql.unsafe<Record<string, unknown>>(
          `SELECT ${runColumns} FROM reconciliation_runs WHERE id = $1`,
          [id]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeRunRow(rows[0]))))
      )

    const insertRun: ReconciliationRepo["Service"]["insertRun"] = (run) =>
      withSql((sql) =>
        mapUniqueViolation(
          sql`
            INSERT INTO reconciliation_runs (
              id, tenant_id, business_date, channel_net_cents, ledger_net_cents,
              orders_net_cents, exception_count, status, created_at_ms
            ) VALUES (
              ${run.id}, ${run.tenantId}, ${run.businessDate}, ${run.channelNetCents},
              ${run.ledgerNetCents}, ${run.ordersNetCents}, ${run.exceptionCount},
              ${run.status}, ${run.createdAtMs}
            )
          `.pipe(Effect.asVoid),
          "reconciliation run already exists"
        )
      )

    const listRuns: ReconciliationRepo["Service"]["listRuns"] = (filter) =>
      withSql((sql) =>
        sql.unsafe<Record<string, unknown>>(
          `SELECT ${runColumns} FROM reconciliation_runs
           WHERE ($1::text IS NULL OR tenant_id = $1)
             AND ($2::text IS NULL OR business_date = $2)
           ORDER BY business_date DESC, tenant_id ASC`,
          [filter.tenantId ?? null, filter.businessDate ?? null]
        ).pipe(Effect.map((rows) => rows.map(decodeRunRow)))
      )

    const insertExceptions: ReconciliationRepo["Service"]["insertExceptions"] = (exceptions) =>
      withSql((sql) =>
        Effect.forEach(exceptions, (exception) =>
          sql`
            INSERT INTO reconciliation_exceptions (
              id, tenant_id, run_id, order_id, kind, channel_net_cents,
              ledger_net_cents, orders_net_cents, detail, created_at_ms
            ) VALUES (
              ${exception.id}, ${exception.tenantId}, ${exception.runId}, ${exception.orderId},
              ${exception.kind}, ${exception.channelNetCents}, ${exception.ledgerNetCents},
              ${exception.ordersNetCents}, ${exception.detail}, ${exception.createdAtMs}
            )
          `
        ).pipe(Effect.asVoid)
      )

    const listExceptions: ReconciliationRepo["Service"]["listExceptions"] = (tenantId, runId) =>
      withSql((sql) =>
        sql.unsafe<Record<string, unknown>>(
          `SELECT ${exceptionColumns} FROM reconciliation_exceptions
           WHERE tenant_id = $1 AND run_id = $2
           ORDER BY order_id ASC, kind ASC`,
          [tenantId, runId]
        ).pipe(Effect.map((rows) => rows.map(decodeExceptionRow)))
      )

    const dataForRange: ReconciliationRepo["Service"]["dataForRange"] = (tenantId, fromMs, toMs) =>
      withSql((sql) =>
        Effect.gen(function*() {
          const channel = yield* sql.unsafe<OrderNetRow>(
            `SELECT order_id, SUM(amount_cents)::double precision AS net
             FROM channel_transactions
             WHERE tenant_id = $1 AND created_at_ms >= $2 AND created_at_ms < $3
             GROUP BY order_id ORDER BY order_id ASC`,
            [tenantId, fromMs, toMs]
          )
          const ledger = yield* sql.unsafe<OrderNetRow>(
            `SELECT order_id, SUM(CASE WHEN kind = 'payment' THEN amount_cents ELSE -amount_cents END)::double precision AS net
             FROM ledger_transactions
             WHERE tenant_id = $1 AND created_at_ms >= $2 AND created_at_ms < $3
               AND kind IN ('payment', 'refund')
             GROUP BY order_id ORDER BY order_id ASC`,
            [tenantId, fromMs, toMs]
          )
          const orders = yield* sql.unsafe<OrderNetRow>(
            `SELECT order_id, SUM(net)::double precision AS net
             FROM (
               SELECT order_id, amount_cents AS net
               FROM payments
               WHERE tenant_id = $1 AND captured_at_ms IS NOT NULL
                 AND captured_at_ms >= $2 AND captured_at_ms < $3
               UNION ALL
               SELECT order_id, -amount_cents AS net
               FROM refunds
               WHERE tenant_id = $1 AND created_at_ms >= $2 AND created_at_ms < $3
             ) t
             GROUP BY order_id ORDER BY order_id ASC`,
            [tenantId, fromMs, toMs]
          )
          const data: ReconciliationData = {
            channel: toOrderNets(channel),
            ledger: toOrderNets(ledger),
            orders: toOrderNets(orders)
          }
          return data
        })
      )

    const settlementTotals: ReconciliationRepo["Service"]["settlementTotals"] = (tenantId, fromMs, toMs) =>
      withSql((sql) =>
        sql.unsafe<{
          readonly merchant_net_cents: number
          readonly commission_cents: number
          readonly refund_cents: number
        }>(
          `SELECT
             COALESCE(SUM(CASE
               WHEN e.account = 'merchant_receivable' AND e.direction = 'credit' THEN e.amount_cents
               WHEN e.account = 'merchant_receivable' AND e.direction = 'debit' THEN -e.amount_cents
               ELSE 0 END), 0)::double precision AS merchant_net_cents,
             COALESCE(SUM(CASE
               WHEN e.account = 'platform_commission' AND e.direction = 'credit' THEN e.amount_cents
               WHEN e.account = 'platform_commission' AND e.direction = 'debit' THEN -e.amount_cents
               ELSE 0 END), 0)::double precision AS commission_cents,
             COALESCE(SUM(CASE
               WHEN e.account = 'refund' AND e.direction = 'credit' THEN e.amount_cents
               ELSE 0 END), 0)::double precision AS refund_cents
           FROM ledger_entries e
           JOIN ledger_transactions t ON t.id = e.transaction_id AND t.tenant_id = e.tenant_id
           WHERE e.tenant_id = $1 AND t.created_at_ms >= $2 AND t.created_at_ms < $3
             AND t.kind IN ('payment', 'refund')`,
          [tenantId, fromMs, toMs]
        ).pipe(
          Effect.map((rows) => {
            const row = rows[0]
            return {
              merchantNetCents: row?.merchant_net_cents ?? 0,
              commissionCents: row?.commission_cents ?? 0,
              refundCents: row?.refund_cents ?? 0
            }
          })
        )
      )

    return ReconciliationRepo.of({
      findRunByDate,
      findRunById,
      insertRun,
      listRuns,
      insertExceptions,
      listExceptions,
      dataForRange,
      settlementTotals
    })
  })
)

export const ExportRepoLive = Layer.effect(
  ExportRepo,
  Effect.gen(function*() {
    const collect: ExportRepo["Service"]["collect"] = (tenantId, fromMs, toMs) =>
      withSql((sql) =>
        Effect.gen(function*() {
          const orders = yield* sql.unsafe<Record<string, unknown>>(
            `SELECT ${orderColumns} FROM orders
             WHERE tenant_id = $1 AND created_at_ms >= $2 AND created_at_ms < $3
             ORDER BY created_at_ms ASC, id ASC`,
            [tenantId, fromMs, toMs]
          )
          const orderItems = yield* sql.unsafe<Record<string, unknown>>(
            `SELECT oi.id, oi.tenant_id, oi.order_id, oi.sku_id, oi.warehouse_id, oi.qty,
               oi.unit_price_cents, oi.product_title, oi.sku_name, oi.restocked,
               oi.created_at_ms::double precision AS created_at_ms
             FROM order_items oi
             JOIN orders o ON o.id = oi.order_id AND o.tenant_id = oi.tenant_id
             WHERE oi.tenant_id = $1 AND o.created_at_ms >= $2 AND o.created_at_ms < $3
             ORDER BY oi.created_at_ms ASC, oi.id ASC`,
            [tenantId, fromMs, toMs]
          )
          const payments = yield* sql.unsafe<Record<string, unknown>>(
            `SELECT ${paymentColumns} FROM payments
             WHERE tenant_id = $1 AND created_at_ms >= $2 AND created_at_ms < $3
             ORDER BY created_at_ms ASC, id ASC`,
            [tenantId, fromMs, toMs]
          )
          const refunds = yield* sql.unsafe<Record<string, unknown>>(
            `SELECT ${refundColumns} FROM refunds
             WHERE tenant_id = $1 AND created_at_ms >= $2 AND created_at_ms < $3
             ORDER BY created_at_ms ASC, id ASC`,
            [tenantId, fromMs, toMs]
          )
          const shipments = yield* sql.unsafe<Record<string, unknown>>(
            `SELECT ${shipmentColumns} FROM shipments
             WHERE tenant_id = $1 AND created_at_ms >= $2 AND created_at_ms < $3
             ORDER BY created_at_ms ASC, id ASC`,
            [tenantId, fromMs, toMs]
          )
          const ledgerTransactions = yield* sql.unsafe<Record<string, unknown>>(
            `SELECT ${ledgerTransactionColumns} FROM ledger_transactions
             WHERE tenant_id = $1 AND created_at_ms >= $2 AND created_at_ms < $3
             ORDER BY created_at_ms ASC, id ASC`,
            [tenantId, fromMs, toMs]
          )
          const ledgerEntries = yield* sql.unsafe<Record<string, unknown>>(
            `SELECT e.id, e.tenant_id, e.transaction_id, e.account, e.direction,
               e.amount_cents, e.created_at_ms::double precision AS created_at_ms
             FROM ledger_entries e
             JOIN ledger_transactions t ON t.id = e.transaction_id AND t.tenant_id = e.tenant_id
             WHERE e.tenant_id = $1 AND t.created_at_ms >= $2 AND t.created_at_ms < $3
             ORDER BY e.created_at_ms ASC, e.id ASC`,
            [tenantId, fromMs, toMs]
          )
          const inventoryMovements = yield* sql.unsafe<Record<string, unknown>>(
            `SELECT ${movementColumns} FROM inventory_movements
             WHERE tenant_id = $1 AND created_at_ms >= $2 AND created_at_ms < $3
             ORDER BY created_at_ms ASC, id ASC`,
            [tenantId, fromMs, toMs]
          )
          const channelTransactions = yield* sql.unsafe<Record<string, unknown>>(
            `SELECT ${channelColumns} FROM channel_transactions
             WHERE tenant_id = $1 AND created_at_ms >= $2 AND created_at_ms < $3
             ORDER BY created_at_ms ASC, id ASC`,
            [tenantId, fromMs, toMs]
          )
          const bundle: ExportBundleEntities = {
            orders: orders.map(decodeOrderRow),
            orderItems: orderItems.map(decodeOrderItemRow),
            payments: payments.map(decodePaymentRow),
            refunds: refunds.map(decodeRefundRow),
            shipments: shipments.map(decodeShipmentRow),
            ledgerTransactions: ledgerTransactions.map(decodeLedgerTransactionRow),
            ledgerEntries: ledgerEntries.map(decodeLedgerEntryRow),
            inventoryMovements: inventoryMovements.map(decodeMovementRow),
            channelTransactions: channelTransactions.map(decodeChannelRow)
          }
          return bundle
        })
      )

    return ExportRepo.of({ collect })
  })
)

export const ReconciliationReposLive = Layer.mergeAll(ReconciliationRepoLive, ExportRepoLive)
