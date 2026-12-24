import { createHmac, timingSafeEqual } from "node:crypto"
import { Clock, Effect, Layer, Redacted } from "effect"
import { AppConfig } from "../config/AppConfig.ts"
import { InvalidSignatureError, PaymentError } from "../domain/errors.ts"
import { MockPaymentChannel, PaymentGateway } from "../application/orders.ts"
import { canonicalCallbackJson, type CallbackEventType, type CallbackPayload } from "../domain/payments.ts"

const hmacHex = (secret: string, message: string): string =>
  createHmac("sha256", secret).update(message, "utf8").digest("hex")

const safeEqualHex = (expected: string, actual: string): boolean => {
  const expectedBuffer = Buffer.from(expected, "utf8")
  const actualBuffer = Buffer.from(actual, "utf8")
  if (expectedBuffer.length !== actualBuffer.length) return false
  return timingSafeEqual(expectedBuffer, actualBuffer)
}

const callbackSpecs: ReadonlyArray<{
  readonly suffix: string
  readonly type: CallbackEventType
}> = [
  { suffix: "created", type: "payment.created" },
  { suffix: "paid", type: "payment.paid" },
  { suffix: "captured", type: "payment.captured" }
]

const PaymentGatewayLive = Layer.effect(
  PaymentGateway,
  Effect.gen(function*() {
    const config = yield* AppConfig
    const secret = Redacted.value(config.paymentWebhookSecret)

    const createPayment: PaymentGateway["Service"]["createPayment"] = (input) => {
      if (config.paymentProvider !== "mock") {
        return Effect.fail(new PaymentError({ message: `unsupported payment provider: ${config.paymentProvider}` }))
      }
      return Effect.succeed({ providerPaymentId: `mockpay_${input.paymentId}` })
    }

    const refund: PaymentGateway["Service"]["refund"] = (input) =>
      Effect.succeed({ providerRefundId: `mockref_${input.refundId}` })

    const verifyCallback: PaymentGateway["Service"]["verifyCallback"] = (payload, signature) => {
      if (signature === undefined || signature.length === 0) {
        return Effect.fail(new InvalidSignatureError({ message: "missing signature" }))
      }
      const expected = hmacHex(secret, canonicalCallbackJson(payload))
      if (!safeEqualHex(expected, signature)) {
        return Effect.fail(new InvalidSignatureError({ message: "bad signature" }))
      }
      return Effect.void
    }

    return PaymentGateway.of({
      provider: "mock",
      createPayment,
      refund,
      verifyCallback
    })
  })
)

const MockPaymentChannelLive = Layer.effect(
  MockPaymentChannel,
  Effect.gen(function*() {
    const config = yield* AppConfig
    const secret = Redacted.value(config.paymentWebhookSecret)

    const buildPaymentCallbacks: MockPaymentChannel["Service"]["buildPaymentCallbacks"] = (input) =>
      Effect.gen(function*() {
        const nowMs = yield* Clock.currentTimeMillis
        const items: Array<{ readonly payload: CallbackPayload; readonly signature: string }> = []
        for (const spec of callbackSpecs) {
          const payload: CallbackPayload = {
            eventId: `evt_${input.paymentId}_${spec.suffix}`,
            idempotencyKey: `idem_${input.paymentId}_${spec.suffix}`,
            tenantId: input.tenantId,
            paymentId: input.paymentId,
            providerPaymentId: input.providerPaymentId,
            type: spec.type,
            amountCents: input.amountCents,
            occurredAtMs: nowMs
          }
          items.push({ payload, signature: hmacHex(secret, canonicalCallbackJson(payload)) })
        }
        return items
      })

    return MockPaymentChannel.of({ buildPaymentCallbacks })
  })
)

export const MockPaymentsLive = Layer.merge(PaymentGatewayLive, MockPaymentChannelLive)
