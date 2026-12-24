import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { AuthService } from "../../../application/identity.ts"
import { PaymentService } from "../../../application/orders.ts"
import { Api } from "../Api.ts"
import { annotateRequest, handleApi, readRequestMeta } from "../request.ts"

export const PaymentsHandlers = HttpApiBuilder.group(
  Api,
  "payments",
  Effect.fn(function*(handlers) {
    const auth = yield* AuthService
    const payments = yield* PaymentService

    return handlers
      .handle("callback", ({ request, params, payload }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          payload.tenantId,
          undefined,
          handleApi(
            payments.handleCallback({
              provider: params.provider,
              payload,
              signature: meta.signature
            })
          )
        )
      })
      .handle("confirmMock", ({ request, params }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
              return yield* payments.confirmMockPayment(ctx, params.paymentId)
            })
          )
        )
      })
  })
)
