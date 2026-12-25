import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { AuthService } from "../../../application/identity.ts"
import { StorefrontPromoService } from "../../../application/merchantOps.ts"
import {
  CustomerProfileService,
  PublicStorefrontService,
  StorefrontCartService,
  StorefrontOrderService
} from "../../../application/storefront.ts"
import { ForbiddenError, type AppError } from "../../../domain/errors.ts"
import type { RequestContext } from "../../../domain/identity.ts"
import type { OrderStatus } from "../../../domain/orders.ts"
import { Api } from "../Api.ts"
import { ApiBadRequest, type ApiError } from "../errors.ts"
import { parseEnumFilter } from "../query.ts"
import { annotateRequest, handleApi, readRequestMeta } from "../request.ts"
import { parsePage, parsePositiveInt } from "./parse.ts"

const productSorts = ["price_asc", "price_desc", "sales", "newest"] as const
const orderStatuses: ReadonlyArray<OrderStatus> = [
  "created",
  "pending_payment",
  "paid",
  "fulfilling",
  "shipped",
  "completed",
  "cancelled",
  "refunding",
  "refunded"
]

export const StorefrontHandlers = HttpApiBuilder.group(
  Api,
  "storefront",
  Effect.fn(function*(handlers) {
    const storefront = yield* PublicStorefrontService

    return handlers.handleAll({
      home: ({ request }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(meta, undefined, undefined, handleApi(storefront.home()))
      },
      categories: ({ request }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.map(storefront.categories(), (categories) => ({ categories: [...categories] }))
          )
        )
      },
      listProducts: ({ request, query }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const sort = query.sort === undefined || query.sort.length === 0
                ? undefined
                : yield* parseEnumFilter(query.sort, productSorts, "sort")
              const minPrice = yield* parsePositiveInt(query.minPrice, "minPrice")
              const maxPrice = yield* parsePositiveInt(query.maxPrice, "maxPrice")
              const page = Math.max(1, Math.floor(Number(query.page ?? "1")) || 1)
              const pageSize = Math.min(Math.max(Math.floor(Number(query.pageSize ?? "12")) || 12, 1), 50)
              if (minPrice !== undefined && maxPrice !== undefined && maxPrice < minPrice) {
                return yield* new ApiBadRequest({ message: "maxPrice must be >= minPrice" })
              }
              return yield* storefront.listProducts({
                category: query.category,
                q: query.q,
                sort,
                minPrice,
                maxPrice,
                page,
                pageSize
              })
            })
          )
        )
      },
      getProduct: ({ request, params, query }) => {
        const meta = readRequestMeta(request)
        const { page, pageSize } = parsePage(query.page, query.pageSize)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(storefront.getProduct(params.id, page, pageSize))
        )
      },
      listShops: ({ request }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(meta, undefined, undefined, handleApi(storefront.listShops()))
      },
      getShop: ({ request, params }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(meta, undefined, undefined, handleApi(storefront.getShop(params.slug)))
      },
      listActivities: ({ request }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(meta, undefined, undefined, handleApi(storefront.listActivities()))
      },
      getActivity: ({ request, params }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(meta, undefined, undefined, handleApi(storefront.getActivity(params.id)))
      }
    })
  })
)

export const StorefrontAuthHandlers = HttpApiBuilder.group(
  Api,
  "storefrontAuth",
  Effect.fn(function*(handlers) {
    const auth = yield* AuthService

    return handlers.handleAll({
      register: ({ request, payload }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(auth.registerStorefrontCustomer(payload, meta.requestId))
        )
      },
      login: ({ payload }) => handleApi(auth.login(payload))
    })
  })
)

export const CustomerHandlers = HttpApiBuilder.group(
  Api,
  "customer",
  Effect.fn(function*(handlers) {
    const auth = yield* AuthService
    const profile = yield* CustomerProfileService
    const cart = yield* StorefrontCartService
    const orders = yield* StorefrontOrderService

    const run = <A, E extends AppError | ApiError>(
      request: Parameters<typeof readRequestMeta>[0],
      tenantId: string | undefined,
      effect: (ctx: RequestContext) => Effect.Effect<A, E>
    ) =>
      Effect.gen(function*() {
        const meta = readRequestMeta(request)
        return yield* annotateRequest(
          meta,
          tenantId,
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
      listAddresses: ({ request }) =>
        run(request, "platform", (ctx) =>
          Effect.map(profile.listAddresses(ctx), (addresses) => ({ addresses: [...addresses] }))
        ),
      createAddress: ({ request, payload }) => run(request, "platform", (ctx) => profile.createAddress(ctx, payload)),
      updateAddress: ({ request, params, payload }) =>
        run(request, "platform", (ctx) => profile.updateAddress(ctx, params.id, payload)),
      deleteAddress: ({ request, params }) =>
        run(request, "platform", (ctx) =>
          Effect.as(profile.deleteAddress(ctx, params.id), { ok: true })
        ),
      setDefaultAddress: ({ request, params }) =>
        run(request, "platform", (ctx) => profile.setDefaultAddress(ctx, params.id)),
      listFavorites: ({ request }) =>
        run(request, "platform", (ctx) =>
          Effect.map(profile.listFavorites(ctx), (favorites) => ({ favorites: [...favorites] }))
        ),
      addFavorite: ({ request, payload }) =>
        run(request, "platform", (ctx) => profile.addFavorite(ctx, payload.productId)),
      removeFavorite: ({ request, params }) =>
        run(request, "platform", (ctx) =>
          Effect.as(profile.removeFavorite(ctx, params.productId), { ok: true })
        ),
      getCart: ({ request }) => run(request, "platform", (ctx) => cart.getCart(ctx)),
      addCartItem: ({ request, payload }) =>
        run(request, "platform", (ctx) => cart.addItem(ctx, payload.skuId, payload.qty)),
      updateCartItem: ({ request, params, payload }) =>
        run(request, "platform", (ctx) => cart.updateItem(ctx, params.skuId, payload.qty)),
      removeCartItem: ({ request, params }) =>
        run(request, "platform", (ctx) => cart.removeItem(ctx, params.skuId)),
      checkout: ({ request, payload }) =>
        run(request, "platform", (ctx) => cart.checkout(ctx, payload)),
      listOrders: ({ request, query }) =>
        run(request, "platform", (ctx) =>
          Effect.gen(function*() {
            const status = yield* parseEnumFilter(query.status, orderStatuses, "status")
            const limit = parsePositiveLimit(query.limit)
            const result = yield* orders.listOrders(ctx, { status, limit })
            return { orders: [...result] }
          })
        ),
      getOrder: ({ request, params }) =>
        run(request, params.tenantId, (ctx) => orders.getOrder(ctx, params.tenantId, params.orderId)),
      payOrder: ({ request, params, payload }) =>
        run(request, params.tenantId, (ctx) =>
          orders.payOrder(ctx, params.tenantId, params.orderId, payload)
        ),
      confirmMockPayment: ({ request, params }) =>
        run(request, params.tenantId, (ctx) =>
          orders.confirmMockPayment(ctx, params.tenantId, params.paymentId)
        ),
      cancelOrder: ({ request, params }) =>
        run(request, params.tenantId, (ctx) =>
          orders.cancelOrder(ctx, params.tenantId, params.orderId)
        ),
      confirmReceipt: ({ request, params }) =>
        run(request, params.tenantId, (ctx) =>
          orders.confirmReceipt(ctx, params.tenantId, params.orderId)
        ),
      createRefundRequest: ({ request, params, payload }) =>
        run(request, params.tenantId, (ctx) =>
          orders.createRefundRequest(ctx, params.tenantId, params.orderId, payload)
        ),
      listRefundRequests: ({ request }) =>
        run(request, "platform", (ctx) =>
          Effect.map(orders.listRefundRequests(ctx), (refundRequests) => ({
            refundRequests: [...refundRequests]
          }))
        ),
      createReview: ({ request, params, payload }) =>
        run(request, params.tenantId, (ctx) =>
          profile.createReview(ctx, params.tenantId, params.orderId, params.itemId, payload)
        )
    })
  })
)

export const StorefrontPromoHandlers = HttpApiBuilder.group(
  Api,
  "storefrontPromo",
  Effect.fn(function*(handlers) {
    const auth = yield* AuthService
    const promos = yield* StorefrontPromoService

    const run = <A, E extends AppError | ApiError>(
      request: Parameters<typeof readRequestMeta>[0],
      effect: (ctx: RequestContext) => Effect.Effect<A, E>
    ) =>
      Effect.gen(function*() {
        const meta = readRequestMeta(request)
        return yield* annotateRequest(
          meta,
          "platform",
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
      getPromos: ({ request }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(meta, undefined, undefined, handleApi(promos.getPromos(undefined)))
      },
      getMyPromos: ({ request }) =>
        run(request, (ctx) =>
          ctx.actor.roles.includes("customer")
            ? promos.getPromos(ctx.actor.userId)
            : Effect.fail(new ForbiddenError({ message: "customer_role_required (promo.mine)" }))
        ),
      claimCoupon: ({ request, payload }) => run(request, (ctx) => promos.claimCoupon(ctx, payload)),
      joinGroupBuy: ({ request, payload }) => run(request, (ctx) => promos.joinGroupBuy(ctx, payload))
    })
  })
)

const parsePositiveLimit = (limit: string | undefined): number => {
  const parsed = Number(limit ?? "50")
  if (!Number.isFinite(parsed) || parsed <= 0) return 50
  return Math.min(Math.floor(parsed), 100)
}
