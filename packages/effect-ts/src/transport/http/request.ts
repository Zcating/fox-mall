import { randomUUID } from "node:crypto"
import { Effect, Option } from "effect"
import { Headers, type HttpServerRequest } from "effect/http"
import type { AppError } from "../../domain/errors.ts"
import { isApiError, toApiError, type ApiError } from "./errors.ts"

export interface RequestMeta {
  readonly requestId: string
  readonly authorization: string | undefined
  readonly tenantSlug: string | undefined
  readonly host: string | undefined
  readonly signature: string | undefined
}

export const readRequestMeta = (request: HttpServerRequest.HttpServerRequest): RequestMeta => {
  const header = (name: string): string | undefined =>
    Option.getOrUndefined(Headers.get(request.headers, name))
  return {
    requestId: header("x-request-id") ?? randomUUID(),
    authorization: header("authorization"),
    tenantSlug: header("x-tenant"),
    host: header("host"),
    signature: header("x-signature")
  }
}

export const mapApiError = <A, E extends AppError, R>(
  effect: Effect.Effect<A, E, R>
): Effect.Effect<A, ApiError, R> => Effect.mapError(effect, toApiError)

export const handleApi = <A, E extends AppError | ApiError, R>(
  effect: Effect.Effect<A, E, R>
): Effect.Effect<A, ApiError, R> =>
  Effect.mapError(effect, (error) => (isApiError(error) ? error : toApiError(error)))

export const annotateRequest = <A, E, R>(
  meta: RequestMeta,
  tenantId: string | undefined,
  orderId: string | undefined,
  effect: Effect.Effect<A, E, R>
): Effect.Effect<A, E, R> => {
  const logs: Record<string, unknown> = { request_id: meta.requestId }
  if (tenantId !== undefined) logs["tenant_id"] = tenantId
  if (orderId !== undefined) logs["order_id"] = orderId
  return Effect.flatMap(Effect.annotateCurrentSpan(logs), () => Effect.annotateLogs(effect, logs))
}
