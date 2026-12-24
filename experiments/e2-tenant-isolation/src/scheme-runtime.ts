import { Effect, ManagedRuntime } from "effect"
import type { Pool } from "pg"
import {
  OrdersService,
  tenantLayer
} from "./domain.ts"
import type {
  DbError,
  OrdersServiceShape,
  OrderRow
} from "./domain.ts"
import type { TenantId } from "./domain.ts"
import { AppOmissionServiceLive, AppOrdersServiceLive, OmissionService } from "./app-scheme.ts"
import { RlsOrdersServiceLive } from "./rls-scheme.ts"

export type SchemeKind = "rls" | "app"

export const withOrders = <A>(
  run: (service: OrdersServiceShape) => Effect.Effect<A, DbError, TenantId>
): Effect.Effect<A, DbError, OrdersService | TenantId> =>
  Effect.gen(function* () {
    const service = yield* OrdersService
    return yield* run(service)
  })

export class SchemeRuntime {
  readonly kind: SchemeKind
  readonly pool: Pool
  private readonly runtime: ManagedRuntime.ManagedRuntime<OrdersService, never>

  constructor(kind: SchemeKind, pool: Pool) {
    this.kind = kind
    this.pool = pool
    const layer = kind === "rls" ? RlsOrdersServiceLive(pool) : AppOrdersServiceLive(pool)
    this.runtime = ManagedRuntime.make(layer)
  }

  run<A>(
    tenantId: string,
    program: Effect.Effect<A, DbError, OrdersService | TenantId>
  ): Promise<A> {
    const request = Effect.provide(program, tenantLayer(tenantId))
    return this.runtime.runPromise(request)
  }

  dispose(): Promise<void> {
    return this.runtime.dispose()
  }
}

export class OmissionRuntime {
  private readonly runtime: ManagedRuntime.ManagedRuntime<OmissionService, never>

  constructor(pool: Pool) {
    this.runtime = ManagedRuntime.make(AppOmissionServiceLive(pool))
  }

  listRecent(limit: number): Promise<ReadonlyArray<OrderRow>> {
    return this.runtime.runPromise(
      Effect.gen(function* () {
        const service = yield* OmissionService
        return yield* service.listRecentWithoutTenantFilter(limit)
      })
    )
  }

  dispose(): Promise<void> {
    return this.runtime.dispose()
  }
}
