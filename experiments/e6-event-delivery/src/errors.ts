import { Schema } from "effect"

export class SimulatedDbFailure extends Schema.TaggedError<SimulatedDbFailure>()("SimulatedDbFailure", {
  orderId: Schema.String
}) {}

export class ProviderUnavailable extends Schema.TaggedError<ProviderUnavailable>()("ProviderUnavailable", {
  eventId: Schema.String
}) {}

export class ProviderTimeout extends Schema.TaggedError<ProviderTimeout>()("ProviderTimeout", {
  eventId: Schema.String
}) {}

export type ProviderError = ProviderUnavailable | ProviderTimeout
