import { Context, type Effect } from "effect"
import type { AppError } from "../domain/errors.ts"
import type { RequestContext } from "../domain/identity.ts"
import type {
  CustomerAddress,
  CustomerAddressInput,
  CustomerFavorite,
  CustomerReview,
  CreateRefundRequestInput,
  CreateReviewInput,
  RefundRequest,
  StorefrontActivityDetail,
  StorefrontActivityList,
  StorefrontCart,
  StorefrontCheckoutInput,
  StorefrontCheckoutResult,
  StorefrontHome,
  StorefrontOrderView,
  StorefrontProductDetail,
  StorefrontProductList,
  StorefrontShopDetail,
  StorefrontShopList,
  ProductListQuery
} from "../domain/commerce.ts"
import type { OrderStatus, PayInput } from "../domain/orders.ts"
import type { MockConfirmResult, Payment } from "../domain/payments.ts"

export class PublicStorefrontService extends Context.Service<
  PublicStorefrontService,
  {
    home(): Effect.Effect<StorefrontHome, AppError>
    categories(): Effect.Effect<StorefrontHome["categories"], AppError>
    listProducts(query: ProductListQuery): Effect.Effect<StorefrontProductList, AppError>
    getProduct(productId: string, page: number, pageSize: number): Effect.Effect<StorefrontProductDetail, AppError>
    listShops(): Effect.Effect<StorefrontShopList, AppError>
    getShop(slug: string): Effect.Effect<StorefrontShopDetail, AppError>
    listActivities(): Effect.Effect<StorefrontActivityList, AppError>
    getActivity(id: string): Effect.Effect<StorefrontActivityDetail, AppError>
  }
>()("effect-ts/application/PublicStorefrontService") {}

export class CustomerProfileService extends Context.Service<
  CustomerProfileService,
  {
    listAddresses(ctx: RequestContext): Effect.Effect<ReadonlyArray<CustomerAddress>, AppError>
    createAddress(ctx: RequestContext, input: CustomerAddressInput): Effect.Effect<CustomerAddress, AppError>
    updateAddress(ctx: RequestContext, id: string, input: CustomerAddressInput): Effect.Effect<CustomerAddress, AppError>
    deleteAddress(ctx: RequestContext, id: string): Effect.Effect<void, AppError>
    setDefaultAddress(ctx: RequestContext, id: string): Effect.Effect<CustomerAddress, AppError>
    listFavorites(ctx: RequestContext): Effect.Effect<ReadonlyArray<StorefrontProductList["items"][number]>, AppError>
    addFavorite(ctx: RequestContext, productId: string): Effect.Effect<CustomerFavorite, AppError>
    removeFavorite(ctx: RequestContext, productId: string): Effect.Effect<void, AppError>
    createReview(
      ctx: RequestContext,
      tenantId: string,
      orderId: string,
      itemId: string,
      input: CreateReviewInput
    ): Effect.Effect<CustomerReview, AppError>
  }
>()("effect-ts/application/CustomerProfileService") {}

export class StorefrontCartService extends Context.Service<
  StorefrontCartService,
  {
    getCart(ctx: RequestContext): Effect.Effect<StorefrontCart, AppError>
    addItem(ctx: RequestContext, skuId: string, qty: number): Effect.Effect<StorefrontCart, AppError>
    updateItem(ctx: RequestContext, skuId: string, qty: number): Effect.Effect<StorefrontCart, AppError>
    removeItem(ctx: RequestContext, skuId: string): Effect.Effect<StorefrontCart, AppError>
    checkout(ctx: RequestContext, input: StorefrontCheckoutInput): Effect.Effect<StorefrontCheckoutResult, AppError>
  }
>()("effect-ts/application/StorefrontCartService") {}

export class StorefrontOrderService extends Context.Service<
  StorefrontOrderService,
  {
    listOrders(
      ctx: RequestContext,
      filter: { readonly status: OrderStatus | undefined; readonly limit: number }
    ): Effect.Effect<ReadonlyArray<StorefrontOrderView>, AppError>
    getOrder(ctx: RequestContext, tenantId: string, orderId: string): Effect.Effect<StorefrontOrderView, AppError>
    cancelOrder(ctx: RequestContext, tenantId: string, orderId: string): Effect.Effect<StorefrontOrderView, AppError>
    confirmReceipt(ctx: RequestContext, tenantId: string, orderId: string): Effect.Effect<StorefrontOrderView, AppError>
    payOrder(ctx: RequestContext, tenantId: string, orderId: string, input: PayInput): Effect.Effect<Payment, AppError>
    confirmMockPayment(ctx: RequestContext, tenantId: string, paymentId: string): Effect.Effect<MockConfirmResult, AppError>
    createRefundRequest(
      ctx: RequestContext,
      tenantId: string,
      orderId: string,
      input: CreateRefundRequestInput
    ): Effect.Effect<RefundRequest, AppError>
    listRefundRequests(ctx: RequestContext): Effect.Effect<ReadonlyArray<RefundRequest>, AppError>
  }
>()("effect-ts/application/StorefrontOrderService") {}
