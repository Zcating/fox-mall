import { Context, type Effect } from "effect"
import type { AppError } from "../domain/errors.ts"
import type { RequestContext } from "../domain/identity.ts"
import type { ExportBundle, ReconciliationDetail, ReconciliationRun } from "../domain/reconciliation.ts"

export class ReconciliationService extends Context.Service<
  ReconciliationService,
  {
    runDaily(ctx: RequestContext, date: string): Effect.Effect<ReadonlyArray<ReconciliationRun>, AppError>
    listPlatformRuns(
      ctx: RequestContext,
      date: string | undefined
    ): Effect.Effect<ReadonlyArray<ReconciliationRun>, AppError>
    getPlatformRun(ctx: RequestContext, runId: string): Effect.Effect<ReconciliationDetail, AppError>
    listTenantRuns(
      ctx: RequestContext,
      date: string | undefined
    ): Effect.Effect<ReadonlyArray<ReconciliationRun>, AppError>
    getTenantRun(ctx: RequestContext, runId: string): Effect.Effect<ReconciliationDetail, AppError>
    exportTenant(
      ctx: RequestContext,
      tenantId: string,
      fromMs: number,
      toMs: number
    ): Effect.Effect<ExportBundle, AppError>
    exportSelf(
      ctx: RequestContext,
      fromMs: number,
      toMs: number
    ): Effect.Effect<ExportBundle, AppError>
  }
>()("effect-ts/application/ReconciliationService") {}
