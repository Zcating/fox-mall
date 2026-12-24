import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { AuthService } from "../../../application/identity.ts"
import { OnboardingService } from "../../../application/onboarding.ts"
import { Api } from "../Api.ts"
import { annotateRequest, handleApi, readRequestMeta } from "../request.ts"

export const OnboardingHandlers = HttpApiBuilder.group(
  Api,
  "onboarding",
  Effect.fn(function*(handlers) {
    const auth = yield* AuthService
    const onboarding = yield* OnboardingService

    return handlers.handleAll({
      apply: ({ request, payload }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(meta, undefined, undefined, handleApi(onboarding.apply(payload)))
      },
      getApplication: ({ request, params }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
              return yield* onboarding.getApplication(ctx, params.id)
            })
          )
        )
      }
    })
  })
)
