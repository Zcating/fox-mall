import { Schema } from "effect"
import type { InventoryMovement } from "./catalog.ts"
import type { ChannelTransaction } from "./payments.ts"
import type { LedgerEntry, LedgerTransaction } from "./ledger.ts"
import { Order, OrderItem, Refund, Shipment } from "./orders.ts"
import { Payment } from "./payments.ts"
import { LedgerEntry as LedgerEntrySchema, LedgerTransaction as LedgerTransactionSchema } from "./ledger.ts"
import { InventoryMovement as InventoryMovementSchema } from "./catalog.ts"
import { ChannelTransaction as ChannelTransactionSchema } from "./payments.ts"

export const ReconciliationStatus = Schema.Literals(["matched", "exceptions"])
export type ReconciliationStatus = typeof ReconciliationStatus.Type

export const ReconciliationRun = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  businessDate: Schema.String,
  channelNetCents: Schema.Int,
  ledgerNetCents: Schema.Int,
  ordersNetCents: Schema.Int,
  exceptionCount: Schema.Int,
  status: ReconciliationStatus,
  createdAtMs: Schema.Number
})
export type ReconciliationRun = typeof ReconciliationRun.Type

export const ExceptionKind = Schema.Literals([
  "missing_in_channel",
  "missing_in_ledger",
  "missing_in_orders",
  "net_mismatch"
])
export type ExceptionKind = typeof ExceptionKind.Type

export const ReconciliationException = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  runId: Schema.String,
  orderId: Schema.String,
  kind: ExceptionKind,
  channelNetCents: Schema.NullOr(Schema.Int),
  ledgerNetCents: Schema.NullOr(Schema.Int),
  ordersNetCents: Schema.NullOr(Schema.Int),
  detail: Schema.String,
  createdAtMs: Schema.Number
})
export type ReconciliationException = typeof ReconciliationException.Type

export const ReconciliationDetail = Schema.Struct({
  run: ReconciliationRun,
  exceptions: Schema.Array(ReconciliationException),
  settlement: Schema.Struct({
    settlementCycle: Schema.Literals(["T+0", "T+1", "weekly"]),
    businessDate: Schema.String,
    nextSettlementDate: Schema.String,
    merchantNetCents: Schema.Int,
    commissionCents: Schema.Int,
    refundCents: Schema.Int
  })
})
export type ReconciliationDetail = typeof ReconciliationDetail.Type

export const RunReconciliationInput = Schema.Struct({
  date: Schema.String
})
export type RunReconciliationInput = typeof RunReconciliationInput.Type

export interface OrderNet {
  readonly orderId: string
  readonly netCents: number
}

export interface ReconciliationData {
  readonly channel: ReadonlyArray<OrderNet>
  readonly ledger: ReadonlyArray<OrderNet>
  readonly orders: ReadonlyArray<OrderNet>
}

export interface ExceptionDraft {
  readonly orderId: string
  readonly kind: ExceptionKind
  readonly channelNetCents: number | null
  readonly ledgerNetCents: number | null
  readonly ordersNetCents: number | null
  readonly detail: string
}

export interface ReconciliationDiff {
  readonly channelNetCents: number
  readonly ledgerNetCents: number
  readonly ordersNetCents: number
  readonly exceptions: ReadonlyArray<ExceptionDraft>
}

const toMap = (entries: ReadonlyArray<OrderNet>): Map<string, number> => {
  const map = new Map<string, number>()
  for (const entry of entries) map.set(entry.orderId, entry.netCents)
  return map
}

export const diffReconciliation = (data: ReconciliationData): ReconciliationDiff => {
  const channel = toMap(data.channel)
  const ledger = toMap(data.ledger)
  const orders = toMap(data.orders)
  const orderIds = new Set<string>([...channel.keys(), ...ledger.keys(), ...orders.keys()])
  const exceptions: Array<ExceptionDraft> = []
  let channelNetCents = 0
  let ledgerNetCents = 0
  let ordersNetCents = 0
  for (const orderId of [...orderIds].sort()) {
    const c = channel.get(orderId) ?? 0
    const l = ledger.get(orderId) ?? 0
    const o = orders.get(orderId) ?? 0
    channelNetCents += c
    ledgerNetCents += l
    ordersNetCents += o
    if (c === l && l === o) continue
    if (c === 0 && l !== 0) {
      exceptions.push({
        orderId,
        kind: "missing_in_channel",
        channelNetCents: null,
        ledgerNetCents: l,
        ordersNetCents: o,
        detail: `channel has no record; ledger=${l}, orders=${o}`
      })
      continue
    }
    if (l === 0 && c !== 0) {
      exceptions.push({
        orderId,
        kind: "missing_in_ledger",
        channelNetCents: c,
        ledgerNetCents: null,
        ordersNetCents: o,
        detail: `ledger has no record; channel=${c}, orders=${o}`
      })
      continue
    }
    if (o === 0 && c !== 0) {
      exceptions.push({
        orderId,
        kind: "missing_in_orders",
        channelNetCents: c,
        ledgerNetCents: l,
        ordersNetCents: null,
        detail: `orders have no record; channel=${c}, ledger=${l}`
      })
      continue
    }
    exceptions.push({
      orderId,
      kind: "net_mismatch",
      channelNetCents: c,
      ledgerNetCents: l,
      ordersNetCents: o,
      detail: `channel=${c}, ledger=${l}, orders=${o}`
    })
  }
  return { channelNetCents, ledgerNetCents, ordersNetCents, exceptions }
}

export const ExportBundle = Schema.Struct({
  tenantId: Schema.String,
  fromMs: Schema.Number,
  toMs: Schema.Number,
  generatedAtMs: Schema.Number,
  orders: Schema.Array(Order),
  orderItems: Schema.Array(OrderItem),
  payments: Schema.Array(Payment),
  refunds: Schema.Array(Refund),
  shipments: Schema.Array(Shipment),
  ledgerTransactions: Schema.Array(LedgerTransactionSchema),
  ledgerEntries: Schema.Array(LedgerEntrySchema),
  inventoryMovements: Schema.Array(InventoryMovementSchema),
  channelTransactions: Schema.Array(ChannelTransactionSchema)
})
export type ExportBundle = typeof ExportBundle.Type

export type ExportBundleEntities = {
  readonly orders: ReadonlyArray<Order>
  readonly orderItems: ReadonlyArray<OrderItem>
  readonly payments: ReadonlyArray<Payment>
  readonly refunds: ReadonlyArray<Refund>
  readonly shipments: ReadonlyArray<Shipment>
  readonly ledgerTransactions: ReadonlyArray<LedgerTransaction>
  readonly ledgerEntries: ReadonlyArray<LedgerEntry>
  readonly inventoryMovements: ReadonlyArray<InventoryMovement>
  readonly channelTransactions: ReadonlyArray<ChannelTransaction>
}
