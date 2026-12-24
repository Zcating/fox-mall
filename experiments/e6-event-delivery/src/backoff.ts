import { Effect } from "effect"

export const backoffDelayMs = (attempt: number, baseMs: number): number => baseMs * 2 ** Math.max(0, attempt - 1)

export type RetryDecision =
  | { readonly kind: "retry"; readonly delayMs: number }
  | { readonly kind: "dead_letter"; readonly delayMs: 0 }

export const decideAfterFailure = (attempt: number, maxAttempts: number, baseMs: number): RetryDecision =>
  attempt >= maxAttempts
    ? { kind: "dead_letter", delayMs: 0 }
    : { kind: "retry", delayMs: backoffDelayMs(attempt, baseMs) }

export const sleepBackoff = (attempt: number, baseMs: number): Effect.Effect<void> =>
  Effect.sleep(backoffDelayMs(attempt, baseMs))
