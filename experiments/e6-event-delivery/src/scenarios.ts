import { Effect } from "effect"
import { SqlClient, type SqlError } from "effect/sql"
import { runBaselineAfterCommit, runBaselineInTransaction } from "./baseline.ts"
import {
  BACKOFF_BASE_MS,
  BUSINESS_CONCURRENCY,
  DISPATCH_BATCH_SIZE,
  DISPATCH_POLL_MS,
  DISPATCH_WORKERS,
  DRAIN_POLL_MS,
  MAX_ATTEMPTS
} from "./config.ts"
import {
  readAttemptDistribution,
  readConsistency,
  readEffectsSummary,
  readLatencyRows,
  readOutboxInvariants,
  readOutboxLogCounts,
  readProviderCalls,
  readReplayedDeliveredCount,
  readReplayDistribution,
  readStatusCounts,
  summarizeLatency,
  type ConsistencyMetrics,
  type EffectsSummary,
  type LatencyStats,
  type OutboxInvariantMetrics,
  type ProviderCallBreakdown
} from "./metrics.ts"
import {
  dispatchUntilIdle,
  insertPaidOrderWithOutbox,
  redriveDeadLetters,
  replayAllDelivered,
  startDispatcher,
  type DispatchOptions
} from "./outbox.ts"
import { MockProvider } from "./provider.ts"

export type ScenarioName = "baseline-in-tx" | "baseline-after-commit" | "outbox"

export interface BaselineRoundResult {
  readonly scenario: ScenarioName
  readonly sampleSize: number
  readonly dbWriteFailures: number
  readonly consistency: ConsistencyMetrics
  readonly providerCalls: ProviderCallBreakdown
  readonly providerEffects: EffectsSummary
}

export interface FullReplayProbeResult {
  readonly replayedEvents: number
  readonly providerCallsDelta: number
  readonly dedupedDelta: number
  readonly appliedDelta: number
  readonly failedBeforeDelta: number
  readonly failedAfterDelta: number
  readonly newEffectsDelta: number
  readonly uniqueEffectsBefore: number
  readonly uniqueEffectsAfter: number
  readonly statusAfterReplay: Record<string, number>
  readonly lostEventsAfterReplay: number
  readonly duplicateSideEffectsAfterReplay: number
}

export interface OutboxRoundResult {
  readonly scenario: "outbox"
  readonly sampleSize: number
  readonly dbWriteFailures: number
  readonly consistency: ConsistencyMetrics
  readonly providerCalls: ProviderCallBreakdown
  readonly providerEffects: EffectsSummary
  readonly outbox: {
    readonly invariantsAfterBusinessWrites: OutboxInvariantMetrics
    readonly statusAfterFirstDrain: Record<string, number>
    readonly deadLettered: number
    readonly manualReviewParked: number
    readonly redriven: number
    readonly statusAfterRedrive: Record<string, number>
    readonly finalDeadLetter: number
    readonly recoveredViaRedrive: number
    readonly attemptsAfterRedrive: Record<string, number>
    readonly replayDistributionAfterRedrive: Record<string, number>
    readonly attemptLogBeforeFullReplay: Record<string, number>
    readonly latency: Record<string, LatencyStats>
    readonly fullReplay: FullReplayProbeResult
  }
}

export type RoundResult = BaselineRoundResult | OutboxRoundResult

export const dispatchOptions = (faultsEnabled: boolean): DispatchOptions => ({
  workers: DISPATCH_WORKERS,
  batchSize: DISPATCH_BATCH_SIZE,
  pollMs: DISPATCH_POLL_MS,
  drainPollMs: DRAIN_POLL_MS,
  backoffBaseMs: BACKOFF_BASE_MS,
  faultsEnabled
})

export const runBaselineScenario = (
  scenario: "baseline-in-tx" | "baseline-after-commit",
  sampleSize: number
): Effect.Effect<BaselineRoundResult, SqlError.SqlError, SqlClient.SqlClient | MockProvider> =>
  Effect.gen(function*() {
    const options = { sampleSize, concurrency: BUSINESS_CONCURRENCY }
    const run = scenario === "baseline-in-tx" ? runBaselineInTransaction(options) : runBaselineAfterCommit(options)
    const runResult = yield* run
    const consistency = yield* readConsistency(sampleSize)
    const providerCalls = yield* readProviderCalls
    const providerEffects = yield* readEffectsSummary
    return {
      scenario,
      sampleSize,
      dbWriteFailures: runResult.dbWriteFailures,
      consistency,
      providerCalls,
      providerEffects
    }
  })

export const runOutboxScenario = (
  sampleSize: number
): Effect.Effect<OutboxRoundResult, SqlError.SqlError, SqlClient.SqlClient | MockProvider> =>
  Effect.gen(function*() {
    const indices = Array.from({ length: sampleSize }, (_, index) => index)
    const dispatcher = yield* startDispatcher(dispatchOptions(true))
    const writes = yield* Effect.forEach(
      indices,
      (index) =>
        insertPaidOrderWithOutbox({
          index,
          orderId: `ord-${index}`,
          eventId: `evt-${index}`,
          amountCents: 1000 + index,
          maxAttempts: MAX_ATTEMPTS
        }),
      { concurrency: BUSINESS_CONCURRENCY }
    )
    const dbWriteFailures = writes.filter((write) => write.dbRetried).length

    const invariantsAfterBusinessWrites = yield* readOutboxInvariants
    yield* dispatcher.stopWhenIdle
    const statusAfterFirstDrain = yield* readStatusCounts
    const deadLettered = statusAfterFirstDrain["dead_letter"] ?? 0

    const redriven = yield* redriveDeadLetters
    yield* dispatchUntilIdle(dispatchOptions(false))
    const statusAfterRedrive = yield* readStatusCounts
    const recoveredViaRedrive = yield* readReplayedDeliveredCount

    const consistency = yield* readConsistency(sampleSize)
    const providerCalls = yield* readProviderCalls
    const providerEffects = yield* readEffectsSummary
    const attemptsAfterRedrive = yield* readAttemptDistribution
    const replayDistributionAfterRedrive = yield* readReplayDistribution
    const attemptLogBeforeFullReplay = yield* readOutboxLogCounts
    const latencyRows = yield* readLatencyRows
    const latency = summarizeLatency(latencyRows)

    const effectsBefore = yield* readEffectsSummary
    const callsBefore = yield* readProviderCalls
    const replayedEvents = yield* replayAllDelivered
    yield* dispatchUntilIdle(dispatchOptions(false))
    const callsAfter = yield* readProviderCalls
    const effectsAfter = yield* readEffectsSummary
    const statusAfterReplay = yield* readStatusCounts
    const consistencyAfterReplay = yield* readConsistency(sampleSize)

    const fullReplay: FullReplayProbeResult = {
      replayedEvents,
      providerCallsDelta: callsAfter.total - callsBefore.total,
      dedupedDelta: callsAfter.deduped - callsBefore.deduped,
      appliedDelta: callsAfter.applied - callsBefore.applied,
      failedBeforeDelta: callsAfter.failedBefore - callsBefore.failedBefore,
      failedAfterDelta: callsAfter.failedAfter - callsBefore.failedAfter,
      newEffectsDelta: effectsAfter.total - effectsBefore.total,
      uniqueEffectsBefore: effectsBefore.total,
      uniqueEffectsAfter: effectsAfter.total,
      statusAfterReplay,
      lostEventsAfterReplay: consistencyAfterReplay.lostEvents,
      duplicateSideEffectsAfterReplay: consistencyAfterReplay.duplicateSideEffects
    }

    return {
      scenario: "outbox",
      sampleSize,
      dbWriteFailures,
      consistency,
      providerCalls,
      providerEffects,
      outbox: {
        invariantsAfterBusinessWrites,
        statusAfterFirstDrain,
        deadLettered,
        manualReviewParked: deadLettered,
        redriven,
        statusAfterRedrive,
        finalDeadLetter: statusAfterRedrive["dead_letter"] ?? 0,
        recoveredViaRedrive,
        attemptsAfterRedrive,
        replayDistributionAfterRedrive,
        attemptLogBeforeFullReplay,
        latency,
        fullReplay
      }
    }
  })
