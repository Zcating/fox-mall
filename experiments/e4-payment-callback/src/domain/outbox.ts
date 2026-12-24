import { Schema } from "effect"

export const ShipmentRequestedPayload = Schema.Struct({
  paymentId: Schema.String,
  orderId: Schema.String,
  merchantId: Schema.String,
  amountMinor: Schema.Int,
  currency: Schema.String
})

export type ShipmentRequestedPayload = typeof ShipmentRequestedPayload.Type

export const retryDelayMinutes: ReadonlyArray<number> = [1, 2, 4, 8, 15]

export const backoffMillis = (attemptNo: number): number => {
  const index = Math.min(Math.max(attemptNo - 1, 0), retryDelayMinutes.length - 1)
  const minutes = retryDelayMinutes[index] ?? 15
  return minutes * 60_000
}

export const shipmentEventKey = (paymentId: string): string => `shipment.requested:${paymentId}`

export const shipmentIdFor = (paymentId: string): string => `shp_${paymentId}`
