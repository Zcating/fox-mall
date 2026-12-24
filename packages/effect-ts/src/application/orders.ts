import { Context, type Effect } from "effect"
import type { AppError } from "../domain/errors.ts"
import type { RequestContext } from "../domain/identity.ts"
import type {
  AddCartItemInput,
  CartView,
  CheckoutInput,
  Order,
  OrderStatus,
  OrderView,
  PayInput,
  RefundResult,
  RequestRefundInput
} from "../domain/orders.ts"
import type { DeliverOrderInput } from "../domain/commerce.ts"
import type {
  CallbackPayload,
  CallbackResult,
  MockConfirmResult,
  Payment
} from "../domain/payments.ts"

export class CartService extends Context.Service<
  CartService,
  {
    getOrCreateCart(ctx: RequestContext): Effect.Effect<CartView, AppError>
    getCart(ctx: RequestContext, cartId: string): Effect.Effect<CartView, AppError>
    addItem(ctx: RequestContext, cartId: string, input: AddCartItemInput): Effect.Effect<CartView, AppError>
    checkout(ctx: RequestContext, cartId: string, input: CheckoutInput): Effect.Effect<Order, AppError>
  }
>()("effect-ts/application/CartService") {}

export class OrderService extends Context.Service<
  OrderService,
  {
    getOrder(ctx: RequestContext, orderId: string): Effect.Effect<OrderView, AppError>
    listMyOrders(
      ctx: RequestContext,
      filter: { readonly status: OrderStatus | undefined; readonly limit: number }
    ): Effect.Effect<ReadonlyArray<Order>, AppError>
    listTenantOrders(
      ctx: RequestContext,
      filter: { readonly status: OrderStatus | undefined; readonly limit: number }
    ): Effect.Effect<ReadonlyArray<Order>, AppError>
    deliverOrder(ctx: RequestContext, orderId: string, input: DeliverOrderInput): Effect.Effect<OrderView, AppError>
    cancelOrder(ctx: RequestContext, orderId: string): Effect.Effect<OrderView, AppError>
  }
>()("effect-ts/application/OrderService") {}

export class PaymentService extends Context.Service<
  PaymentService,
  {
    initiatePayment(ctx: RequestContext, orderId: string, input: PayInput): Effect.Effect<Payment, AppError>
    handleCallback(input: {
      readonly provider: string
      readonly payload: CallbackPayload
      readonly signature: string | undefined
    }): Effect.Effect<CallbackResult, AppError>
    confirmMockPayment(ctx: RequestContext, paymentId: string): Effect.Effect<MockConfirmResult, AppError>
  }
>()("effect-ts/application/PaymentService") {}

export class RefundService extends Context.Service<
  RefundService,
  {
    requestRefund(ctx: RequestContext, orderId: string, input: RequestRefundInput): Effect.Effect<RefundResult, AppError>
  }
>()("effect-ts/application/RefundService") {}

export class PaymentGateway extends Context.Service<
  PaymentGateway,
  {
    readonly provider: string
    createPayment(input: {
      readonly tenantId: string
      readonly paymentId: string
      readonly orderId: string
      readonly amountCents: number
      readonly currency: string
      readonly idempotencyKey: string
    }): Effect.Effect<{ readonly providerPaymentId: string }, AppError>
    refund(input: {
      readonly tenantId: string
      readonly paymentId: string
      readonly providerPaymentId: string
      readonly refundId: string
      readonly amountCents: number
      readonly idempotencyKey: string
    }): Effect.Effect<{ readonly providerRefundId: string }, AppError>
    verifyCallback(
      payload: CallbackPayload,
      signature: string | undefined
    ): Effect.Effect<void, AppError>
  }
>()("effect-ts/application/PaymentGateway") {}

export class MockPaymentChannel extends Context.Service<
  MockPaymentChannel,
  {
    buildPaymentCallbacks(input: {
      readonly tenantId: string
      readonly paymentId: string
      readonly providerPaymentId: string
      readonly orderId: string
      readonly amountCents: number
      readonly currency: string
    }): Effect.Effect<
      ReadonlyArray<{ readonly payload: CallbackPayload; readonly signature: string }>,
      AppError
    >
  }
>()("effect-ts/application/MockPaymentChannel") {}
