import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { AuthService } from "../../../application/identity.ts"
import { OutboxService } from "../../../application/outboxService.ts"
import { ReconciliationService } from "../../../application/reconciliation.ts"
import type { OutboxStatus } from "../../../domain/outbox.ts"
import { Api } from "../Api.ts"
import { parseEnumFilter, parseEpochRange } from "../query.ts"
import { annotateRequest, handleApi, readRequestMeta } from "../request.ts"

const outboxStatuses: ReadonlyArray<OutboxStatus> = [
  "pending",
  "processing",
  "delivered",
  "dead_letter"
]

export const ReconciliationHandlers = HttpApiBuilder.group(
  Api,
  "reconciliation",
  Effect.fn(function*(handlers) {
    const recon = yield* ReconciliationService
    const outbox = yield* OutboxService
    const auth = yield* AuthService

    return handlers.handleAll({
      run: ({ request, payload }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: true })
              const runs = yield* recon.runDaily(ctx, payload.date)
              return { runs }
            })
          )
        )
      },
      listPlatformRuns: ({ request, query }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: true })
              const runs = yield* recon.listPlatformRuns(ctx, query.date ?? undefined)
              return { runs }
            })
          )
        )
      },
      getPlatformRun: ({ request, params }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: true })
              return yield* recon.getPlatformRun(ctx, params.runId)
            })
          )
        )
      },
      listTenantRuns: ({ request, query }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
              const runs = yield* recon.listTenantRuns(ctx, query.date ?? undefined)
              return { runs }
            })
          )
        )
      },
      getTenantRun: ({ request, params }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
              return yield* recon.getTenantRun(ctx, params.runId)
            })
          )
        )
      },
      listPlatformOutbox: ({ request, query }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          query.tenantId,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: true })
              const status = yield* parseEnumFilter<OutboxStatus>(query.status, outboxStatuses, "status")
              const events = yield* outbox.listPlatform(ctx, {
                status,
                tenantId: query.tenantId ?? undefined
              })
              return { events }
            })
          )
        )
      },
      redriveOutbox: ({ request, params }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: true })
              return yield* outbox.redrivePlatform(ctx, params.id)
            })
          )
        )
      },
      listTenantOutbox: ({ request, query }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
              const status = yield* parseEnumFilter<OutboxStatus>(query.status, outboxStatuses, "status")
              const events = yield* outbox.listTenant(ctx, status)
              return { events }
            })
          )
        )
      },
      exportTenant: ({ request, params, query }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          params.tenantId,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: true })
              const range = yield* parseEpochRange(query.from, query.to)
              return yield* recon.exportTenant(ctx, params.tenantId, range.fromMs, range.toMs)
            })
          )
        )
      },
      exportSelf: ({ request, query }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
              const range = yield* parseEpochRange(query.from, query.to)
              return yield* recon.exportSelf(ctx, range.fromMs, range.toMs)
            })
          )
        )
      }
    })
  })
)
