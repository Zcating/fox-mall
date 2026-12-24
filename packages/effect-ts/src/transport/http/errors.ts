import { Schema } from "effect"
import type { AppError } from "../../domain/errors.ts"

export class ApiBadRequest extends Schema.TaggedError<ApiBadRequest>()(
  "ApiBadRequest",
  { message: Schema.String },
  { httpApiStatus: 400 }
) {}

export class ApiUnauthorized extends Schema.TaggedError<ApiUnauthorized>()(
  "ApiUnauthorized",
  { message: Schema.String },
  { httpApiStatus: 401 }
) {}

export class ApiForbidden extends Schema.TaggedError<ApiForbidden>()(
  "ApiForbidden",
  { message: Schema.String },
  { httpApiStatus: 403 }
) {}

export class ApiNotFound extends Schema.TaggedError<ApiNotFound>()(
  "ApiNotFound",
  { message: Schema.String },
  { httpApiStatus: 404 }
) {}

export class ApiConflict extends Schema.TaggedError<ApiConflict>()(
  "ApiConflict",
  { message: Schema.String },
  { httpApiStatus: 409 }
) {}

export class ApiUnprocessable extends Schema.TaggedError<ApiUnprocessable>()(
  "ApiUnprocessable",
  { message: Schema.String },
  { httpApiStatus: 422 }
) {}

export class ApiInternal extends Schema.TaggedError<ApiInternal>()(
  "ApiInternal",
  { message: Schema.String },
  { httpApiStatus: 500 }
) {}

export const ApiErrorSchemas = [
  ApiBadRequest,
  ApiUnauthorized,
  ApiForbidden,
  ApiNotFound,
  ApiConflict,
  ApiUnprocessable,
  ApiInternal
] as const

const apiErrorTags: ReadonlyArray<string> = [
  "ApiBadRequest",
  "ApiUnauthorized",
  "ApiForbidden",
  "ApiNotFound",
  "ApiConflict",
  "ApiUnprocessable",
  "ApiInternal"
]

export const ApiError = Schema.Union([
  ApiBadRequest,
  ApiUnauthorized,
  ApiForbidden,
  ApiNotFound,
  ApiConflict,
  ApiUnprocessable,
  ApiInternal
])
export type ApiError = typeof ApiError.Type

export const isApiError = (value: unknown): value is ApiError =>
  typeof value === "object" &&
  value !== null &&
  "_tag" in value &&
  typeof value._tag === "string" &&
  apiErrorTags.includes(value._tag)

export const toApiError = (error: AppError): ApiError => {
  switch (error._tag) {
    case "UnauthorizedError":
      return new ApiUnauthorized({ message: error.message })
    case "ForbiddenError":
      return new ApiForbidden({ message: error.message })
    case "NotFoundError":
      return new ApiNotFound({ message: `${error.resource} ${error.id} not found` })
    case "ConflictError":
      return new ApiConflict({ message: error.message })
    case "IdempotencyConflictError":
      return new ApiConflict({ message: `idempotency key conflict: ${error.key}` })
    case "ValidationError":
      return new ApiBadRequest({ message: error.message })
    case "ConfigError":
      return new ApiBadRequest({ message: `${error.key}: ${error.message}` })
    case "TenantNotResolvedError":
      return new ApiBadRequest({ message: error.message })
    case "OutOfStockError":
      return new ApiUnprocessable({
        message: `out of stock for ${error.skuId}: requested ${error.requested}, available ${error.available}`
      })
    case "InvalidTransitionError":
      return new ApiUnprocessable({
        message: `illegal transition for ${error.entity}: ${error.from} --${error.event}-->`
      })
    case "InvalidSignatureError":
      return new ApiUnprocessable({ message: error.message })
    case "PaymentError":
      return new ApiUnprocessable({ message: error.message })
    case "PolicyRejectedError":
      return new ApiUnprocessable({ message: `${error.code}: ${error.message}` })
    case "PersistenceError":
      return new ApiInternal({ message: "persistence failure" })
  }
}
