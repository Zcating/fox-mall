import { Schema } from "effect"

export class UnauthorizedError extends Schema.TaggedError<UnauthorizedError>()(
  "UnauthorizedError",
  { message: Schema.String }
) {}

export class ForbiddenError extends Schema.TaggedError<ForbiddenError>()(
  "ForbiddenError",
  { message: Schema.String }
) {}

export class NotFoundError extends Schema.TaggedError<NotFoundError>()(
  "NotFoundError",
  { resource: Schema.String, id: Schema.String }
) {}

export class ConflictError extends Schema.TaggedError<ConflictError>()(
  "ConflictError",
  { message: Schema.String }
) {}

export class IdempotencyConflictError extends Schema.TaggedError<IdempotencyConflictError>()(
  "IdempotencyConflictError",
  { key: Schema.String }
) {}

export class ValidationError extends Schema.TaggedError<ValidationError>()(
  "ValidationError",
  { message: Schema.String }
) {}

export class OutOfStockError extends Schema.TaggedError<OutOfStockError>()(
  "OutOfStockError",
  { skuId: Schema.String, requested: Schema.Int, available: Schema.Int }
) {}

export class InvalidTransitionError extends Schema.TaggedError<InvalidTransitionError>()(
  "InvalidTransitionError",
  { entity: Schema.String, from: Schema.String, event: Schema.String }
) {}

export class InvalidSignatureError extends Schema.TaggedError<InvalidSignatureError>()(
  "InvalidSignatureError",
  { message: Schema.String }
) {}

export class PaymentError extends Schema.TaggedError<PaymentError>()(
  "PaymentError",
  { message: Schema.String }
) {}

export class PolicyRejectedError extends Schema.TaggedError<PolicyRejectedError>()(
  "PolicyRejectedError",
  { code: Schema.String, message: Schema.String }
) {}

export class ConfigError extends Schema.TaggedError<ConfigError>()(
  "ConfigError",
  { key: Schema.String, message: Schema.String }
) {}

export class PersistenceError extends Schema.TaggedError<PersistenceError>()(
  "PersistenceError",
  { message: Schema.String }
) {}

export class TenantNotResolvedError extends Schema.TaggedError<TenantNotResolvedError>()(
  "TenantNotResolvedError",
  { message: Schema.String }
) {}

export type AppError =
  | UnauthorizedError
  | ForbiddenError
  | NotFoundError
  | ConflictError
  | IdempotencyConflictError
  | ValidationError
  | OutOfStockError
  | InvalidTransitionError
  | InvalidSignatureError
  | PaymentError
  | PolicyRejectedError
  | ConfigError
  | PersistenceError
  | TenantNotResolvedError

export const appErrorTags: ReadonlyArray<string> = [
  "UnauthorizedError",
  "ForbiddenError",
  "NotFoundError",
  "ConflictError",
  "IdempotencyConflictError",
  "ValidationError",
  "OutOfStockError",
  "InvalidTransitionError",
  "InvalidSignatureError",
  "PaymentError",
  "PolicyRejectedError",
  "ConfigError",
  "PersistenceError",
  "TenantNotResolvedError"
]
