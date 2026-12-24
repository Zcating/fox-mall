import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { AuthService } from "../../../application/identity.ts"
import { FinanceService } from "../../../application/finance.ts"
import type { SettlementStatus, WithdrawalStatus } from "../../../domain/finance.ts"
import type { AppError } from "../../../domain/errors.ts"
import type { RequestContext } from "../../../domain/identity.ts"
import { Api } from "../Api.ts"
import type { ApiError } from "../errors.ts"
import { parseEnumFilter } from "../query.ts"
import { annotateRequest, handleApi, readRequestMeta } from "../request.ts"

const settlementStatuses: ReadonlyArray<SettlementStatus> = ["pending", "confirmed"]
const withdrawalStatuses: ReadonlyArray<WithdrawalStatus> = ["requested", "paid", "rejected"]

export const MerchantFinanceHandlers = HttpApiBuilder.group(
  Api,
  "merchantFinance",
  Effect.fn(function*(handlers) {
    const auth = yield* AuthService
    const finance = yield* FinanceService

    const run = <A, E extends AppError | ApiError>(
      request: Parameters<typeof readRequestMeta>[0],
      effect: (ctx: RequestContext) => Effect.Effect<A, E>
    ) =>
      Effect.gen(function*() {
        const meta = readRequestMeta(request)
        return yield* annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
              return yield* effect(ctx)
            })
          )
        )
      })

    return handlers.handleAll({
      getBalance: ({ request }) => run(request, (ctx) => finance.merchantBalance(ctx)),
      listSettlements: ({ request, query }) =>
        run(request, (ctx) =>
          Effect.gen(function*() {
            const status = yield* parseEnumFilter(query.status, settlementStatuses, "status")
            const settlements = yield* finance.listMerchantSettlements(ctx, { status })
            return { settlements: [...settlements] }
          })
        ),
      listWithdrawals: ({ request, query }) =>
        run(request, (ctx) =>
          Effect.gen(function*() {
            const status = yield* parseEnumFilter(query.status, withdrawalStatuses, "status")
            const withdrawals = yield* finance.listMerchantWithdrawals(ctx, { status })
            return { withdrawals: [...withdrawals] }
          })
        ),
      createWithdrawal: ({ request, payload }) =>
        run(request, (ctx) => finance.requestWithdrawal(ctx, payload))
    })
  })
)
