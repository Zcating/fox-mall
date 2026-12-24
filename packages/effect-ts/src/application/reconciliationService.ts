import { randomUUID } from "node:crypto"
import { Clock, Effect, Layer } from "effect"
import { buildSettlementPreview, parseBusinessDate } from "../domain/config.ts"
import { NotFoundError, ValidationError, type AppError } from "../domain/errors.ts"
import type { RequestContext } from "../domain/identity.ts"
import {
  diffReconciliation,
  type ExportBundle,
  type ReconciliationDetail,
  type ReconciliationException,
  type ReconciliationRun
} from "../domain/reconciliation.ts"
import { AuditService } from "./audit.ts"
import { authorize } from "./authorize.ts"
import { ConfigService } from "./configService.ts"
import { FinanceService } from "./finance.ts"
import { TenantDirectory } from "./identity.ts"
import { ExportRepo, PlatformTx, ReconciliationRepo, TenantTx } from "./ports.ts"
import { ReconciliationService } from "./reconciliation.ts"

const invalidDate = (): ValidationError =>
  new ValidationError({ message: "invalid date (YYYY-MM-DD)" })

const validateOptionalDate = (date: string | undefined): Effect.Effect<void, ValidationError> => {
  if (date !== undefined && parseBusinessDate(date) === undefined) {
    return Effect.fail(invalidDate())
  }
  return Effect.void
}

const validateRange = (fromMs: number, toMs: number): Effect.Effect<void, ValidationError> => {
  if (!Number.isSafeInteger(fromMs) || !Number.isSafeInteger(toMs)) {
    return Effect.fail(new ValidationError({ message: "from and to must be safe integers" }))
  }
  if (toMs <= fromMs) {
    return Effect.fail(new ValidationError({ message: "to must be greater than from" }))
  }
  return Effect.void
}

export const ReconciliationServiceLive = Layer.effect(
  ReconciliationService,
  Effect.gen(function*() {
    const platformTx = yield* PlatformTx
    const tenantTx = yield* TenantTx
    const repo = yield* ReconciliationRepo
    const exportRepo = yield* ExportRepo
    const config = yield* ConfigService
    const audit = yield* AuditService
    const directory = yield* TenantDirectory
    const finance = yield* FinanceService

    const detailFor = (tenantId: string, runId: string): Effect.Effect<ReconciliationDetail, AppError> =>
      Effect.gen(function*() {
        const run = yield* repo.findRunById(runId)
        if (run === undefined || run.tenantId !== tenantId) {
          return yield* new NotFoundError({ resource: "reconciliation_run", id: runId })
        }
        const exceptions = yield* repo.listExceptions(tenantId, runId)
        const range = parseBusinessDate(run.businessDate)
        if (range === undefined) {
          return yield* invalidDate()
        }
        const effective = yield* config.getEffective(tenantId)
        const totals = yield* repo.settlementTotals(tenantId, range.startMs, range.endMs)
        const settlement = buildSettlementPreview({
          cycle: effective.settlementCycle,
          businessDate: run.businessDate,
          merchantNetCents: totals.merchantNetCents,
          commissionCents: totals.commissionCents,
          refundCents: totals.refundCents
        })
        return { run, exceptions, settlement }
      })

    const runDaily = Effect.fn("Reconciliation.runDaily")(function*(ctx: RequestContext, date: string) {
      yield* authorize(audit, ctx, "reconciliation.run", {
        action: "reconciliation.run",
        objectType: "reconciliation_run",
        objectId: date,
        platformOnly: true
      })
      const range = parseBusinessDate(date)
      if (range === undefined) {
        return yield* invalidDate()
      }
      const now = yield* Clock.currentTimeMillis
      const merchants = yield* directory.listActiveMerchants()
      return yield* Effect.forEach(
        merchants,
        (merchant) =>
          tenantTx.run(
            merchant.id,
            Effect.gen(function*() {
              const existing = yield* repo.findRunByDate(merchant.id, date)
              if (existing !== undefined) {
                return existing
              }
              const data = yield* repo.dataForRange(merchant.id, range.startMs, range.endMs)
              const diff = diffReconciliation(data)
              const runId = randomUUID()
              const run: ReconciliationRun = {
                id: runId,
                tenantId: merchant.id,
                businessDate: date,
                channelNetCents: diff.channelNetCents,
                ledgerNetCents: diff.ledgerNetCents,
                ordersNetCents: diff.ordersNetCents,
                exceptionCount: diff.exceptions.length,
                status: diff.exceptions.length === 0 ? "matched" : "exceptions",
                createdAtMs: now
              }
              yield* repo.insertRun(run)
              if (diff.exceptions.length > 0) {
                const rows: ReadonlyArray<ReconciliationException> = diff.exceptions.map((draft) => ({
                  id: randomUUID(),
                  tenantId: merchant.id,
                  runId,
                  orderId: draft.orderId,
                  kind: draft.kind,
                  channelNetCents: draft.channelNetCents,
                  ledgerNetCents: draft.ledgerNetCents,
                  ordersNetCents: draft.ordersNetCents,
                  detail: draft.detail,
                  createdAtMs: now
                }))
                yield* repo.insertExceptions(rows)
              }
              yield* audit.record({
                tenantId: merchant.id,
                actorId: ctx.actor.userId,
                actorTenantId: ctx.actor.tenantId,
                action: "reconciliation.run",
                objectType: "reconciliation_run",
                objectId: runId,
                result: "success",
                requestId: ctx.requestId,
                details: {
                  businessDate: date,
                  exceptionCount: diff.exceptions.length,
                  status: run.status
                }
              })
              if (run.status === "matched") {
                yield* finance.issueSettlementForRun({
                  tenantId: merchant.id,
                  runId,
                  businessDate: date,
                  nowMs: now
                })
              }
              return run
            })
          ),
        { concurrency: 1 }
      )
    })

    const listPlatformRuns = Effect.fn("Reconciliation.listPlatformRuns")(function*(
      ctx: RequestContext,
      date: string | undefined
    ) {
      yield* authorize(audit, ctx, "reconciliation.read", {
        action: "reconciliation.list",
        objectType: "reconciliation_run",
        objectId: date ?? "platform",
        platformOnly: true
      })
      yield* validateOptionalDate(date)
      return yield* platformTx.run(
        repo.listRuns({ tenantId: undefined, businessDate: date })
      )
    })

    const getPlatformRun = Effect.fn("Reconciliation.getPlatformRun")(function*(
      ctx: RequestContext,
      runId: string
    ) {
      yield* authorize(audit, ctx, "reconciliation.read", {
        action: "reconciliation.get",
        objectType: "reconciliation_run",
        objectId: runId,
        platformOnly: true
      })
      return yield* platformTx.run(
        Effect.gen(function*() {
          const run = yield* repo.findRunById(runId)
          if (run === undefined) {
            return yield* new NotFoundError({ resource: "reconciliation_run", id: runId })
          }
          return yield* detailFor(run.tenantId, runId)
        })
      )
    })

    const listTenantRuns = Effect.fn("Reconciliation.listTenantRuns")(function*(
      ctx: RequestContext,
      date: string | undefined
    ) {
      yield* authorize(audit, ctx, "reconciliation.read", {
        action: "reconciliation.list",
        objectType: "reconciliation_run",
        objectId: ctx.tenant.id
      })
      yield* validateOptionalDate(date)
      return yield* tenantTx.run(
        ctx.tenant.id,
        repo.listRuns({ tenantId: ctx.tenant.id, businessDate: date })
      )
    })

    const getTenantRun = Effect.fn("Reconciliation.getTenantRun")(function*(
      ctx: RequestContext,
      runId: string
    ) {
      yield* authorize(audit, ctx, "reconciliation.read", {
        action: "reconciliation.get",
        objectType: "reconciliation_run",
        objectId: runId
      })
      return yield* tenantTx.run(ctx.tenant.id, detailFor(ctx.tenant.id, runId))
    })

    const exportTenant = Effect.fn("Reconciliation.exportTenant")(function*(
      ctx: RequestContext,
      tenantId: string,
      fromMs: number,
      toMs: number
    ) {
      yield* authorize(audit, ctx, "export.run", {
        action: "export.tenant",
        objectType: "tenant",
        objectId: tenantId,
        platformOnly: true
      })
      yield* validateRange(fromMs, toMs)
      return yield* platformTx.run(
        Effect.gen(function*() {
          const entities = yield* exportRepo.collect(tenantId, fromMs, toMs)
          const now = yield* Clock.currentTimeMillis
          const bundle: ExportBundle = {
            tenantId,
            fromMs,
            toMs,
            generatedAtMs: now,
            ...entities
          }
          yield* audit.record({
            tenantId,
            actorId: ctx.actor.userId,
            actorTenantId: ctx.actor.tenantId,
            action: "export.tenant",
            objectType: "tenant",
            objectId: tenantId,
            result: "success",
            requestId: ctx.requestId,
            details: { fromMs, toMs }
          })
          return bundle
        })
      )
    })

    const exportSelf = Effect.fn("Reconciliation.exportSelf")(function*(
      ctx: RequestContext,
      fromMs: number,
      toMs: number
    ) {
      yield* authorize(audit, ctx, "export.run", {
        action: "export.self",
        objectType: "tenant",
        objectId: ctx.tenant.id
      })
      yield* validateRange(fromMs, toMs)
      return yield* tenantTx.run(
        ctx.tenant.id,
        Effect.gen(function*() {
          const entities = yield* exportRepo.collect(ctx.tenant.id, fromMs, toMs)
          const now = yield* Clock.currentTimeMillis
          const bundle: ExportBundle = {
            tenantId: ctx.tenant.id,
            fromMs,
            toMs,
            generatedAtMs: now,
            ...entities
          }
          yield* audit.record({
            tenantId: ctx.tenant.id,
            actorId: ctx.actor.userId,
            actorTenantId: ctx.actor.tenantId,
            action: "export.self",
            objectType: "tenant",
            objectId: ctx.tenant.id,
            result: "success",
            requestId: ctx.requestId,
            details: { fromMs, toMs }
          })
          return bundle
        })
      )
    })

    return ReconciliationService.of({
      runDaily,
      listPlatformRuns,
      getPlatformRun,
      listTenantRuns,
      getTenantRun,
      exportTenant,
      exportSelf
    })
  })
)
