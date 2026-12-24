import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { AuthService } from "../../../application/identity.ts"
import { Api } from "../Api.ts"
import { annotateRequest, handleApi, readRequestMeta } from "../request.ts"

export const AuthHandlers = HttpApiBuilder.group(
  Api,
  "auth",
  Effect.fn(function*(handlers) {
    const auth = yield* AuthService

    return handlers.handleAll({
      login: ({ payload }) => handleApi(auth.login(payload)),
      registerCustomer: ({ request, payload }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(auth.registerCustomer(meta, payload))
        )
      },
      me: ({ request }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
              return ctx.actor
            })
          )
        )
      }
    })
  })
)
