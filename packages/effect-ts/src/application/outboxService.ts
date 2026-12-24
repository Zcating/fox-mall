import { Clock, Context, Effect, Layer } from "effect"
import { NotFoundError, PolicyRejectedError, type AppError } from "../domain/errors.ts"
import type { RequestContext, TenantScope } from "../domain/identity.ts"
import { outboxBackoffMs, OUTBOX_CLAIM_BATCH, OUTBOX_LEASE_MS, type OutboxEvent, type OutboxStatus } from "../domain/outbox.ts"
import { AuditService } from "./audit.ts"
import { authorize } from "./authorize.ts"
import { OutboxRepo, PlatformTx, TenantTx } from "./ports.ts"

export interface ProcessDueResult {
  readonly claimed: number
  readonly delivered: number
  readonly retried: number
  readonly deadLettered: number
}

export class OutboxConsumer extends Context.Service<
  OutboxConsumer,
  {
    handle(scope: TenantScope, event: OutboxEvent): Effect.Effect<void, AppError>
  }
>()("effect-ts/application/OutboxConsumer") {}

export class OutboxService extends Context.Service<
  OutboxService,
  {
    processDue(tenantId: string): Effect.Effect<ProcessDueResult, AppError>
    listTenant(ctx: RequestContext, status: OutboxStatus | undefined): Effect.Effect<ReadonlyArray<OutboxEvent>, AppError>
    listPlatform(
      ctx: RequestContext,
      filter: { readonly status: OutboxStatus | undefined; readonly tenantId: string | undefined }
    ): Effect.Effect<ReadonlyArray<OutboxEvent>, AppError>
    redrivePlatform(ctx: RequestContext, id: string): Effect.Effect<OutboxEvent, AppError>
  }
>()("effect-ts/application/OutboxService") {}

export const OutboxServiceLive = Layer.effect(
  OutboxService,
  Effect.gen(function*() {
    const repo = yield* OutboxRepo
    const tenantTx = yield* TenantTx
    const platformTx = yield* PlatformTx
    const consumer = yield* OutboxConsumer
    const audit = yield* AuditService

    const processDue = Effect.fn("Outbox.processDue")(function*(tenantId: string) {
      return yield* tenantTx.run(
        tenantId,
        Effect.gen(function*() {
          const nowMs = yield* Clock.currentTimeMillis
          const due = yield* repo.claimDue(tenantId, nowMs, OUTBOX_CLAIM_BATCH, OUTBOX_LEASE_MS)
          let delivered = 0
          let retried = 0
          let deadLettered = 0
          for (const event of due) {
            const scope: TenantScope = { tenantId, requestId: `outbox:${event.id}` }
            const outcome = yield* tenantTx.run(tenantId, consumer.handle(scope, event)).pipe(
              Effect.as("delivered" as const),
              Effect.catch((error) =>
                Effect.succeed({ failed: error } as const)
              )
            )
            if (outcome === "delivered") {
              const deliveredAtMs = yield* Clock.currentTimeMillis
              yield* repo.markDelivered(tenantId, event.id, deliveredAtMs)
              delivered += 1
            } else {
              const message = `${outcome.failed._tag}: ${"message" in outcome.failed ? outcome.failed.message : ""}`
              const failureAtMs = yield* Clock.currentTimeMillis
              if (event.attempts >= event.maxAttempts) {
                yield* repo.markDeadLetter(tenantId, event.id, message)
                deadLettered += 1
                yield* Effect.logWarning("outbox event moved to dead_letter", {
                  tenant_id: tenantId,
                  event_id: event.eventId,
                  event_type: event.eventType,
                  attempts: event.attempts,
                  error: message
                })
              } else {
                yield* repo.markRetry(
                  tenantId,
                  event.id,
                  failureAtMs + outboxBackoffMs(event.attempts),
                  message
                )
                retried += 1
              }
            }
          }
          return { claimed: due.length, delivered, retried, deadLettered }
        })
      )
    })

    const listTenant = Effect.fn("Outbox.listTenant")(function*(ctx: RequestContext, status: OutboxStatus | undefined) {
      yield* authorize(audit, ctx, "outbox.read", {
        action: "outbox.list",
        objectType: "outbox",
        objectId: ctx.tenant.id
      })
      return yield* tenantTx.run(
        ctx.tenant.id,
        repo.list(ctx.tenant.id, { status, limit: 200 })
      )
    })

    const listPlatform = Effect.fn("Outbox.listPlatform")(function*(
      ctx: RequestContext,
      filter: { readonly status: OutboxStatus | undefined; readonly tenantId: string | undefined }
    ) {
      yield* authorize(audit, ctx, "outbox.read", {
        action: "outbox.list",
        objectType: "outbox",
        objectId: filter.tenantId ?? "all",
        platformOnly: true
      })
      return yield* platformTx.run(
        repo.list(filter.tenantId, { status: filter.status, limit: 500 })
      )
    })

    const redrivePlatform = Effect.fn("Outbox.redrivePlatform")(function*(ctx: RequestContext, id: string) {
      yield* authorize(audit, ctx, "outbox.manage", {
        action: "outbox.redrive",
        objectType: "outbox",
        objectId: id,
        platformOnly: true
      })
      return yield* platformTx.run(
        Effect.gen(function*() {
          const existing = yield* repo.findById(id)
          if (existing === undefined) {
            return yield* new NotFoundError({ resource: "outbox_event", id })
          }
          if (existing.status !== "dead_letter") {
            return yield* new PolicyRejectedError({
              code: "outbox_not_dead_letter",
              message: `outbox event is ${existing.status}, only dead_letter events can be redriven`
            })
          }
          const nowMs = yield* Clock.currentTimeMillis
          const updated = yield* repo.redrive(id, nowMs)
          if (updated === undefined) {
            return yield* new NotFoundError({ resource: "outbox_event", id })
          }
          yield* audit.record({
            tenantId: existing.tenantId,
            actorId: ctx.actor.userId,
            actorTenantId: ctx.actor.tenantId,
            action: "outbox.redrive",
            objectType: "outbox_event",
            objectId: existing.id,
            result: "success",
            requestId: ctx.requestId,
            details: { eventId: existing.eventId, attempts: existing.attempts }
          })
          return updated
        })
      )
    })

    return OutboxService.of({ processDue, listTenant, listPlatform, redrivePlatform })
  })
)
