import { Schema } from "effect"

export class InvalidSignature extends Schema.TaggedError<InvalidSignature>()("InvalidSignature", {}) {}

export class MalformedPayload extends Schema.TaggedError<MalformedPayload>()("MalformedPayload", {
  message: Schema.String
}) {}

export class PaymentNotFound extends Schema.TaggedError<PaymentNotFound>()("PaymentNotFound", {
  paymentId: Schema.String
}) {}

export class IdempotencyConflict extends Schema.TaggedError<IdempotencyConflict>()("IdempotencyConflict", {
  idempotencyKey: Schema.String,
  existingEventId: Schema.String,
  incomingEventId: Schema.String
}) {}

export class AmountMismatch extends Schema.TaggedError<AmountMismatch>()("AmountMismatch", {
  paymentId: Schema.String,
  expectedMinor: Schema.Int,
  receivedMinor: Schema.Int
}) {}

export class StateConflict extends Schema.TaggedError<StateConflict>()("StateConflict", {
  paymentId: Schema.String,
  from: Schema.String,
  to: Schema.String
}) {}

export class InvalidPaymentInput extends Schema.TaggedError<InvalidPaymentInput>()("InvalidPaymentInput", {
  reason: Schema.String
}) {}

export class ProviderUnavailable extends Schema.TaggedError<ProviderUnavailable>()("ProviderUnavailable", {
  retryAt: Schema.Int
}) {}

export class AckLost extends Schema.TaggedError<AckLost>()("AckLost", {
  shipmentId: Schema.String
}) {}
