import { NodeServices } from "@effect/platform-node"
import { PgClient } from "@effect/sql-pg"
import { assert, it } from "@effect/vitest"
import { Effect, Layer, Redacted } from "effect"
import { SqlClient } from "effect/sql"
import { postgresUrl, startPostgresContainer } from "../src/postgres.ts"
import { makeMockProviderLayer, MockProvider } from "../src/provider.ts"
import { resetSchema } from "../src/schema.ts"
import { runBaselineScenario, runOutboxScenario } from "../src/scenarios.ts"

const withPostgres = <A, E>(
  run: (
    url: string
  ) => Effect.Effect<A, E, SqlClient.SqlClient | MockProvider>
): Effect.Effect<A, E | Error> =>
  Effect.gen(function*() {
    const container = yield* Effect.acquireRelease(
      Effect.promise(() => startPostgresContainer()),
      (running) => Effect.promise(() => running.stop())
    )
    const url = postgresUrl(container)
    const TestLive = Layer.mergeAll(
      PgClient.layer({ url: Redacted.make(url), applicationName: "e6-test-business", maxConnections: 40 }),
      makeMockProviderLayer(Redacted.make(url), 0),
      NodeServices.layer
    )
    return yield* run(url).pipe(Effect.provide(TestLive))
  }).pipe(Effect.scoped)

it.live(
  "outbox keeps exactly-once side effects under provider faults, DB rollback, redrive and full replay",
  () =>
    withPostgres((_url) =>
      Effect.gen(function*() {
        yield* resetSchema()
        const result = yield* runOutboxScenario(40)

        assert.strictEqual(result.dbWriteFailures, 2)
        assert.strictEqual(result.consistency.ordersCommitted, 40)
        assert.strictEqual(result.consistency.ordersNotCommitted, 0)
        assert.strictEqual(result.consistency.lostEvents, 0)
        assert.strictEqual(result.consistency.duplicateSideEffects, 0)
        assert.strictEqual(result.consistency.orphanSideEffects, 0)
        assert.strictEqual(result.consistency.inconsistentIds, 0)
        assert.strictEqual(result.consistency.sideEffectRows, 40)
        assert.strictEqual(result.providerEffects.total, 40)
        assert.strictEqual(result.providerCalls.failedBefore, 14)
        assert.strictEqual(result.providerCalls.failedAfter, 4)
        assert.strictEqual(result.providerCalls.deduped, 4)
        assert.strictEqual(result.providerCalls.applied, 36)
        assert.strictEqual(result.outbox.invariantsAfterBusinessWrites.ordersWithoutOutbox, 0)
        assert.strictEqual(result.outbox.invariantsAfterBusinessWrites.outboxWithoutOrders, 0)
        assert.strictEqual(result.outbox.invariantsAfterBusinessWrites.duplicateOutboxPerOrder, 0)
        assert.strictEqual(result.outbox.deadLettered, 2)
        assert.strictEqual(result.outbox.manualReviewParked, 2)
        assert.strictEqual(result.outbox.redriven, 2)
        assert.strictEqual(result.outbox.recoveredViaRedrive, 2)
        assert.strictEqual(result.outbox.finalDeadLetter, 0)
        assert.strictEqual(result.outbox.statusAfterRedrive["delivered"], 40)
        assert.strictEqual(result.outbox.attemptLogBeforeFullReplay["retry_scheduled"], 16)
        assert.strictEqual(result.outbox.attemptLogBeforeFullReplay["dead_lettered"], 2)
        assert.strictEqual(result.outbox.attemptLogBeforeFullReplay["redriven"], 2)
        assert.strictEqual(result.outbox.attemptLogBeforeFullReplay["delivered"], 40)
        assert.strictEqual(result.outbox.fullReplay.replayedEvents, 40)
        assert.strictEqual(result.outbox.fullReplay.dedupedDelta, 40)
        assert.strictEqual(result.outbox.fullReplay.newEffectsDelta, 0)
        assert.strictEqual(result.outbox.fullReplay.uniqueEffectsAfter, 40)
        assert.strictEqual(result.outbox.fullReplay.lostEventsAfterReplay, 0)
        assert.strictEqual(result.outbox.fullReplay.duplicateSideEffectsAfterReplay, 0)
        assert.strictEqual(result.outbox.latency["overall"]?.count, 40)
        assert.strictEqual(result.outbox.latency["parkedAndRedriven"]?.count, 2)
      })
    ),
  120000
)

it.live(
  "direct baselines lose events, duplicate side effects or leave orphan side effects",
  () =>
    withPostgres((_url) =>
      Effect.gen(function*() {
        yield* resetSchema()
        const afterCommit = yield* runBaselineScenario("baseline-after-commit", 40)
        assert.strictEqual(afterCommit.consistency.ordersCommitted, 38)
        assert.strictEqual(afterCommit.consistency.ordersNotCommitted, 2)
        assert.strictEqual(afterCommit.consistency.lostEvents, 2)
        assert.strictEqual(afterCommit.consistency.duplicateSideEffects, 4)
        assert.strictEqual(afterCommit.consistency.orphanSideEffects, 0)
        assert.strictEqual(afterCommit.consistency.inconsistentIds, 6)
        assert.strictEqual(afterCommit.consistency.sideEffectRows, 40)

        yield* resetSchema()
        const inTx = yield* runBaselineScenario("baseline-in-tx", 40)
        assert.strictEqual(inTx.consistency.ordersCommitted, 36)
        assert.strictEqual(inTx.consistency.ordersNotCommitted, 4)
        assert.strictEqual(inTx.consistency.lostEvents, 0)
        assert.strictEqual(inTx.consistency.duplicateSideEffects, 4)
        assert.strictEqual(inTx.consistency.orphanOrderIds, 2)
        assert.strictEqual(inTx.consistency.orphanSideEffects, 2)
        assert.strictEqual(inTx.consistency.inconsistentIds, 6)
        assert.strictEqual(inTx.consistency.sideEffectRows, 42)
      })
    ),
  120000
)
