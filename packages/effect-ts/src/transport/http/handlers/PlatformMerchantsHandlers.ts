import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { CatalogService } from "../../../application/catalog.ts"
import { AuthService } from "../../../application/identity.ts"
import { OnboardingService } from "../../../application/onboarding.ts"
import type { ProductStatus } from "../../../domain/catalog.ts"
import type { ApplicationStatus } from "../../../domain/onboarding.ts"
import { Api } from "../Api.ts"
import { parseEnumFilter } from "../query.ts"
import { annotateRequest, handleApi, readRequestMeta } from "../request.ts"

const applicationStatuses: ReadonlyArray<ApplicationStatus> = ["pending", "approved", "rejected"]
const productStatuses: ReadonlyArray<ProductStatus> = ["draft", "pending_review", "approved", "rejected"]

export const PlatformMerchantsHandlers = HttpApiBuilder.group(
  Api,
  "platformMerchants",
  Effect.fn(function*(handlers) {
    const auth = yield* AuthService
    const onboarding = yield* OnboardingService
    const catalog = yield* CatalogService

    return handlers.handleAll({
      listApplications: ({ request, query }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: true })
              const status = yield* parseEnumFilter(query.status, applicationStatuses, "status")
              const applications = yield* onboarding.listApplications(ctx, status)
              return { applications }
            })
          )
        )
      },
      approveApplication: ({ request, params, payload }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: true })
              return yield* onboarding.approveApplication(ctx, params.id, payload)
            })
          )
        )
      },
      rejectApplication: ({ request, params, payload }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: true })
              return yield* onboarding.rejectApplication(ctx, params.id, payload)
            })
          )
        )
      },
      listMerchants: ({ request }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: true })
              const merchants = yield* onboarding.listMerchants(ctx)
              return { merchants }
            })
          )
        )
      },
      updateQualification: ({ request, params, payload }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: true })
              return yield* onboarding.updateQualification(ctx, params.tenantId, payload)
            })
          )
        )
      },
      listPlatformProducts: ({ request, query }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: true })
              const status = yield* parseEnumFilter(query.status, productStatuses, "status")
              const products = yield* catalog.listPlatformProducts(ctx, status)
              return { products }
            })
          )
        )
      },
      reviewProduct: ({ request, params, payload }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: true })
              return yield* catalog.reviewProduct(ctx, params.id, payload)
            })
          )
        )
      }
    })
  })
)
