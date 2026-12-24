import { assert, it } from "@effect/vitest"
import { Clock, Duration, Effect, Fiber } from "effect"
import { TestClock } from "effect/testing"
import { backoffDelayMs, decideAfterFailure, sleepBackoff } from "../src/backoff.ts"

it("computes exponential backoff and dead-letter decision", () => {
  assert.strictEqual(backoffDelayMs(1, 25), 25)
  assert.strictEqual(backoffDelayMs(2, 25), 50)
  assert.strictEqual(backoffDelayMs(3, 25), 100)
  assert.deepStrictEqual(decideAfterFailure(1, 3, 25), { kind: "retry", delayMs: 25 })
  assert.deepStrictEqual(decideAfterFailure(2, 3, 25), { kind: "retry", delayMs: 50 })
  assert.deepStrictEqual(decideAfterFailure(3, 3, 25), { kind: "dead_letter", delayMs: 0 })
})

it.effect("retry backoff sleeps advance deterministically on TestClock", () =>
  Effect.gen(function*() {
    const startedAt = yield* Clock.currentTimeMillis
    const timestamps: Array<number> = []
    const fiber = yield* Effect.gen(function*() {
      for (const attempt of [1, 2, 3]) {
        yield* sleepBackoff(attempt, 25)
        const now = yield* Clock.currentTimeMillis
        timestamps.push(now - startedAt)
      }
    }).pipe(Effect.forkChild)

    yield* TestClock.adjust(Duration.millis(25))
    yield* TestClock.adjust(Duration.millis(50))
    yield* TestClock.adjust(Duration.millis(100))
    yield* Fiber.join(fiber)
    assert.deepStrictEqual(timestamps, [25, 75, 175])
  })
)
