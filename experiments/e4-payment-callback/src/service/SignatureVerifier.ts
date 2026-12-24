import { Context, Layer } from "effect"
import { createHmac, timingSafeEqual } from "node:crypto"

export const hmacSign = (secret: string, rawBody: string): string =>
  createHmac("sha256", secret).update(rawBody).digest("hex")

const signaturesMatch = (expected: string, received: string): boolean => {
  const expectedBytes = Buffer.from(expected, "utf8")
  const receivedBytes = Buffer.from(received, "utf8")
  if (expectedBytes.length !== receivedBytes.length) {
    return false
  }
  return timingSafeEqual(expectedBytes, receivedBytes)
}

export class SignatureVerifier extends Context.Service<
  SignatureVerifier,
  {
    readonly sign: (rawBody: string) => string
    readonly verify: (rawBody: string, signature: string) => boolean
  }
>()("e4-payment-callback/SignatureVerifier") {}

export const SignatureVerifierLive = (secret: string) =>
  Layer.succeed(
    SignatureVerifier,
    SignatureVerifier.of({
      sign: (rawBody) => hmacSign(secret, rawBody),
      verify: (rawBody, signature) => signaturesMatch(hmacSign(secret, rawBody), signature)
    })
  )

export const badSignatureProbe = (rawBody: string): string => hmacSign("wrong-secret", rawBody)
