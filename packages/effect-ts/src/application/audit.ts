import { randomUUID } from "node:crypto"
import { Clock, Context, Effect, Layer } from "effect"
import type { AppError } from "../domain/errors.ts"
import type { AuditEntry, AuditResult, RequestContext } from "../domain/identity.ts"
import { authorize } from "./authorize.ts"
import { AuditRepo, PlatformTx, TenantTx } from "./ports.ts"

export interface AuditRecordInput {
  readonly tenantId: string
  readonly actorId: string
  readonly actorTenantId: string
  readonly action: string
  readonly objectType: string
  readonly objectId: string
  readonly result: AuditResult
  readonly requestId: string
  readonly details: Readonly<Record<string, unknown>>
}

export interface AuditListFilter {
  readonly tenantId: string | undefined
  readonly action: string | undefined
  readonly limit: number
}

export class AuditService extends Context.Service<
  AuditService,
  {
    record(input: AuditRecordInput): Effect.Effect<AuditEntry, AppError>
    recordRejected(input: AuditRecordInput): Effect.Effect<void>
    recordFor(ctx: RequestContext, input: Omit<AuditRecordInput, "actorId" | "actorTenantId" | "requestId">): Effect.Effect<AuditEntry, AppError>
    recordRejectedFor(ctx: RequestContext, input: Omit<AuditRecordInput, "actorId" | "actorTenantId" | "requestId">): Effect.Effect<void>
    list(filter: AuditListFilter): Effect.Effect<ReadonlyArray<AuditEntry>, AppError>
    listPlatform(ctx: RequestContext, filter: AuditListFilter): Effect.Effect<ReadonlyArray<AuditEntry>, AppError>
    listTenant(
      ctx: RequestContext,
      filter: { readonly action: string | undefined; readonly limit: number }
    ): Effect.Effect<ReadonlyArray<AuditEntry>, AppError>
  }
>()("effect-ts/application/AuditService") {}

export const AuditServiceLive = Layer.effect(
  AuditService,
  Effect.gen(function*() {
    const repo = yield* AuditRepo
    const platformTx = yield* PlatformTx
    const tenantTx = yield* TenantTx

    const insertEntry = Effect.fn("Audit.record")(function*(input: AuditRecordInput) {
      const nowMs = yield* Clock.currentTimeMillis
      const entry: AuditEntry = {
        id: randomUUID(),
        tenantId: input.tenantId,
        actorId: input.actorId,
        actorTenantId: input.actorTenantId,
        action: input.action,
        objectType: input.objectType,
        objectId: input.objectId,
        result: input.result,
        requestId: input.requestId,
        details: input.details,
        createdAtMs: nowMs
      }
      yield* repo.insert(entry)
      return entry
    })

    const recordRejected = Effect.fn("Audit.recordRejected")(function*(input: AuditRecordInput) {
      yield* platformTx.run(insertEntry(input)).pipe(
        Effect.catchCause(() => Effect.logWarning("audit failure record could not be persisted", { action: input.action }))
      )
    })

    const record: AuditService["Service"]["record"] = (input) => insertEntry(input)

    const recordFor: AuditService["Service"]["recordFor"] = (ctx, input) =>
      insertEntry({
        ...input,
        actorId: ctx.actor.userId,
        actorTenantId: ctx.actor.tenantId,
        requestId: ctx.requestId
      })

    const recordRejectedFor: AuditService["Service"]["recordRejectedFor"] = (ctx, input) =>
      recordRejected({
        ...input,
        actorId: ctx.actor.userId,
        actorTenantId: ctx.actor.tenantId,
        requestId: ctx.requestId
      })

    const list: AuditService["Service"]["list"] = (filter) => repo.list(filter)

    const service: AuditService["Service"] = {
      record,
      recordRejected,
      recordFor,
      recordRejectedFor,
      list,
      listPlatform: (ctx, filter) =>
        Effect.gen(function*() {
          yield* authorize(service, ctx, "audit.read", {
            action: "audit.list",
            objectType: "audit_log",
            objectId: filter.tenantId ?? "all",
            platformOnly: true
          })
          return yield* platformTx.run(repo.list(filter))
        }),
      listTenant: (ctx, filter) =>
        Effect.gen(function*() {
          yield* authorize(service, ctx, "audit.read", {
            action: "audit.list",
            objectType: "audit_log",
            objectId: ctx.tenant.id
          })
          return yield* tenantTx.run(
            ctx.tenant.id,
            repo.list({ tenantId: ctx.tenant.id, action: filter.action, limit: filter.limit })
          )
        })
    }

    return AuditService.of(service)
  })
)
