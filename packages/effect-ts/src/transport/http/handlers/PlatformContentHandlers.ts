import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { AuthService } from "../../../application/identity.ts"
import { StorefrontAdminService } from "../../../application/commerce.ts"
import type { AppError } from "../../../domain/errors.ts"
import type { RequestContext } from "../../../domain/identity.ts"
import { Api } from "../Api.ts"
import type { ApiError } from "../errors.ts"
import { annotateRequest, handleApi, readRequestMeta } from "../request.ts"

export const PlatformContentHandlers = HttpApiBuilder.group(
  Api,
  "platformContent",
  Effect.fn(function*(handlers) {
    const auth = yield* AuthService
    const admin = yield* StorefrontAdminService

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
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: true })
              return yield* effect(ctx)
            })
          )
        )
      })

    return handlers.handleAll({
      listCategories: ({ request }) =>
        run(request, (ctx) => Effect.map(admin.listCategories(ctx), (categories) => ({ categories: [...categories] }))),
      createCategory: ({ request, payload }) => run(request, (ctx) => admin.createCategory(ctx, payload)),
      updateCategory: ({ request, params, payload }) =>
        run(request, (ctx) => admin.updateCategory(ctx, params.id, payload)),
      deleteCategory: ({ request, params }) =>
        run(request, (ctx) => Effect.as(admin.deleteCategory(ctx, params.id), { ok: true })),
      listBanners: ({ request }) =>
        run(request, (ctx) => Effect.map(admin.listBanners(ctx), (banners) => ({ banners: [...banners] }))),
      createBanner: ({ request, payload }) => run(request, (ctx) => admin.createBanner(ctx, payload)),
      updateBanner: ({ request, params, payload }) =>
        run(request, (ctx) => admin.updateBanner(ctx, params.id, payload)),
      deleteBanner: ({ request, params }) =>
        run(request, (ctx) => Effect.as(admin.deleteBanner(ctx, params.id), { ok: true })),
      listRecommendationSlots: ({ request }) =>
        run(request, (ctx) =>
          Effect.map(admin.listRecommendationSlots(ctx), (slots) => ({ slots: [...slots] }))
        ),
      createRecommendationSlot: ({ request, payload }) =>
        run(request, (ctx) => admin.createRecommendationSlot(ctx, payload)),
      updateRecommendationSlot: ({ request, params, payload }) =>
        run(request, (ctx) => admin.updateRecommendationSlot(ctx, params.id, payload)),
      deleteRecommendationSlot: ({ request, params }) =>
        run(request, (ctx) => Effect.as(admin.deleteRecommendationSlot(ctx, params.id), { ok: true })),
      listActivitySections: ({ request }) =>
        run(request, (ctx) =>
          Effect.map(admin.listActivitySections(ctx), (sections) => ({ sections: [...sections] }))
        ),
      createActivitySection: ({ request, payload }) =>
        run(request, (ctx) => admin.createActivitySection(ctx, payload)),
      updateActivitySection: ({ request, params, payload }) =>
        run(request, (ctx) => admin.updateActivitySection(ctx, params.id, payload)),
      deleteActivitySection: ({ request, params }) =>
        run(request, (ctx) => Effect.as(admin.deleteActivitySection(ctx, params.id), { ok: true }))
    })
  })
)
