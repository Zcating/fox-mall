import { describe, it } from "@effect/vitest"
import { Clock, Effect } from "effect"
import { TestClock } from "effect/testing"
import assert from "node:assert/strict"
import { AppLive } from "../src/layers.ts"
import {
  APP_OPTIONS,
  ORDER_AMOUNT_MINOR,
  START_TIME,
  runBadSignatureScenario,
  runDuplicateScenario,
  runOutOfOrderScenario,
  runProviderOutageScenario
} from "../src/scenarios.ts"
import { OutboxRepository } from "../src/repository/OutboxRepository.ts"
import { OutboxRelay } from "../src/service/OutboxRelay.ts"
import { PaymentService } from "../src/service/PaymentService.ts"
import { ShipmentProvider } from "../src/service/ShipmentProvider.ts"
import { SignatureVerifier } from "../src/service/SignatureVerifier.ts"

describe("E4 支付回调：幂等键 + outbox + 状态机", () => {
  it.effect("1. 重复回调 100 次只产生一次发货与一次记账，其余返回幂等重复", () =>
    Effect.gen(function*() {
      const result = yield* runDuplicateScenario(100)
      assert.equal(result.runs, 100)
      assert.equal(result.acceptedApplied, 1)
      assert.equal(result.outcomeCounts["accepted:applied"], 1)
      assert.equal(result.outcomeCounts["duplicate"], 99)
      assert.equal(result.callbacksStored, 3)
      assert.equal(result.paymentState, "captured")
      assert.equal(result.shipmentsCount, 1)
      assert.equal(result.ledgerTransactionCount, 1)
      assert.equal(result.ledgerEntryCount, 3)
      assert.equal(result.ledgerDebitTotal, ORDER_AMOUNT_MINOR)
      assert.equal(result.ledgerCreditTotal, ORDER_AMOUNT_MINOR)
      assert.equal(result.ledgerBalanced, true)
      assert.equal(result.outboxEventsCount, 1)
      assert.equal(result.outbox[0]?.status, "delivered")
      assert.equal(result.relayTick.deliveredCount, 1)
      assert.deepEqual(result.stateTrail, [
        "initiated->created(evt_dup_created)",
        "created->paid(evt_dup_paid)",
        "paid->captured(evt_dup_captured)"
      ])
    })
  )

  it.effect("2. 乱序回调不非法回退，缓冲后在缺失事件到达时收敛到 refunded", () =>
    Effect.gen(function*() {
      const result = yield* runOutOfOrderScenario()
      const byStep = new Map(result.arrivals.map((arrival) => [arrival.step, arrival]))
      assert.equal(byStep.get("1_refund_before_paid")?.outcome, "buffered")
      assert.equal(byStep.get("1_refund_before_paid")?.paymentState, "initiated")
      assert.equal(byStep.get("2_captured_before_created")?.outcome, "buffered")
      assert.equal(byStep.get("3_duplicate_captured_while_buffered")?.kind, "duplicate")
      assert.equal(byStep.get("4_paid_before_created")?.outcome, "buffered")
      assert.equal(byStep.get("5_created_triggers_cascade")?.outcome, "applied")
      assert.equal(byStep.get("5_created_triggers_cascade")?.paymentState, "refunded")
      assert.deepEqual(byStep.get("5_created_triggers_cascade")?.appliedEventIds, [
        "evt_ooo_created",
        "evt_ooo_paid",
        "evt_ooo_captured",
        "evt_ooo_refunded"
      ])
      assert.equal(byStep.get("6_stale_paid_after_final")?.outcome, "stale_ignored")
      assert.equal(byStep.get("6_stale_paid_after_final")?.paymentState, "refunded")
      assert.equal(byStep.get("7_duplicate_captured_after_final")?.kind, "duplicate")
      assert.equal(result.finalState, "refunded")
      assert.deepEqual(result.stateTrail, [
        "initiated->created(evt_ooo_created)",
        "created->paid(evt_ooo_paid)",
        "paid->captured(evt_ooo_captured)",
        "captured->refunded(evt_ooo_refunded)"
      ])
      assert.equal(result.shipmentsCount, 1)
      assert.equal(result.ledgerTransactionCount, 2)
      assert.equal(result.ledgerEntryCount, 6)
      assert.equal(result.ledgerDebitTotal, ORDER_AMOUNT_MINOR * 2)
      assert.equal(result.ledgerCreditTotal, ORDER_AMOUNT_MINOR * 2)
      assert.equal(result.ledgerBalanced, true)
      assert.equal(result.outboxEventsCount, 1)
      assert.equal(result.outbox[0]?.status, "delivered")
      assert.equal(result.relayTick.deliveredCount, 1)
      assert.equal(result.callbacks.map((callback) => callback.applyState).join(","), "applied,applied,applied,applied,stale")
    })
  )

  it.effect("3. 坏签名回调全部拒绝且状态/账务/发货/outbox 均无变化", () =>
    Effect.gen(function*() {
      const result = yield* runBadSignatureScenario(5)
      assert.equal(result.totalAttempts, 6)
      assert.equal(result.rejectedCount, 6)
      assert.deepEqual(result.errorCounts, { InvalidSignature: 6 })
      assert.equal(result.stateBefore.status, "initiated")
      assert.equal(result.stateAfter.status, "initiated")
      assert.equal(result.stateChanged, false)
      assert.equal(result.totalSideEffectsBefore, 0)
      assert.equal(result.totalSideEffectsAfter, 0)
      assert.deepEqual(result.sideEffectDelta, {
        callbacks: 0,
        transitions: 0,
        ledgerTransactions: 0,
        ledgerEntries: 0,
        outboxEvents: 0,
        shipments: 0
      })
      assert.equal(result.stateAfter.ledgerBalanced, true)
    })
  )

  it.effect("4. provider 故障 30 分钟：outbox 按退避重试，TestClock 推进 30 分钟后恢复且只发货一次", () =>
    Effect.gen(function*() {
      const result = yield* runProviderOutageScenario(30)
      assert.equal(result.beforeDelivery.paymentState, "captured")
      assert.equal(result.beforeDelivery.shipmentsCount, 0)
      assert.equal(result.beforeDelivery.outbox[0]?.status, "pending")
      assert.equal(result.beforeDelivery.outbox[0]?.attempts, 0)
      assert.equal(result.beforeDelivery.ledgerTransactionCount, 1)
      assert.equal(result.beforeDelivery.ledgerBalanced, true)

      assert.equal(result.ticks.length, 6)
      assert.deepEqual(
        result.ticks.map((tick) => tick.elapsedMs),
        [0, 60_000, 3 * 60_000, 7 * 60_000, 15 * 60_000, 30 * 60_000]
      )
      assert.deepEqual(
        result.ticks.map((tick) => tick.failedCount),
        [1, 1, 1, 1, 1, 0]
      )
      assert.equal(result.ticks[5]?.deliveredCount, 1)
      assert.equal(result.ticks[5]?.results[0]?.result, "delivered")
      assert.equal(result.outboxAtRecovery[0]?.status, "pending")
      assert.equal(result.outboxAtRecovery[0]?.attempts, 5)
      assert.equal(result.outboxAtRecovery[0]?.lastError, "ProviderUnavailable")
      assert.equal(result.shipmentsAtRecovery, 0)
      assert.deepEqual(result.providerStatsBeforeRecovery, {
        calls: 5,
        accepted: 0,
        deduped: 0,
        rejectedUnavailable: 5,
        ackLost: 0
      })

      assert.equal(result.final.paymentState, "captured")
      assert.equal(result.final.shipmentsCount, 1)
      assert.equal(result.final.outbox[0]?.status, "delivered")
      assert.equal(result.final.outbox[0]?.attempts, 6)
      assert.equal(result.final.outbox[0]?.deliveredAt, START_TIME + 30 * 60_000)
      assert.equal(result.final.nowMs, START_TIME + 30 * 60_000)
      assert.equal(result.final.elapsedMs, 30 * 60_000)
      assert.equal(result.final.deliveryAttemptCount, 6)
      assert.equal(result.final.ledgerTransactionCount, 1)
      assert.equal(result.final.ledgerBalanced, true)
      assert.deepEqual(result.final.attempts.map((attempt) => attempt.error), [
        "ProviderUnavailable",
        "ProviderUnavailable",
        "ProviderUnavailable",
        "ProviderUnavailable",
        "ProviderUnavailable",
        null
      ])
      assert.deepEqual(result.providerStatsAfterDelivery, {
        calls: 6,
        accepted: 1,
        deduped: 0,
        rejectedUnavailable: 5,
        ackLost: 0
      })

      assert.equal(result.redelivery?.receipt.deduped, true)
      assert.equal(result.redelivery?.shipmentsAfterRedelivery, 1)
      assert.equal(result.redelivery?.ledgerTransactionCountAfterRedelivery, 1)
      assert.equal(result.redelivery?.statsAfterRedelivery.calls, 7)
      assert.equal(result.redelivery?.statsAfterRedelivery.deduped, 1)
    })
  )
})

describe("E4 支付回调：边界与可重入", () => {
  it.effect("outbox ack 丢失后重投，发货按 payment_id 幂等去重", () =>
    Effect.gen(function*() {
      yield* TestClock.setTime(START_TIME)
      const service = yield* PaymentService
      const verifier = yield* SignatureVerifier
      const provider = yield* ShipmentProvider
      const relay = yield* OutboxRelay
      const outbox = yield* OutboxRepository
      const paymentId = "pay_ack_lost"
      const amountMinor = ORDER_AMOUNT_MINOR

      yield* service.openPayment({
        paymentId,
        orderId: "ord_ack_lost",
        merchantId: "mch_1",
        amountMinor,
        currency: "CNY"
      })
      for (const type of ["created", "paid", "captured"] as const) {
        const raw = JSON.stringify({
          eventId: `evt_ack_${type}`,
          idempotencyKey: `idem_ack_${type}`,
          paymentId,
          type,
          amountMinor
        })
        yield* service.handleCallback(raw, verifier.sign(raw))
      }

      yield* provider.dropNextAck
      const first = yield* relay.tick()
      assert.equal(first.failedCount, 1)
      assert.equal(first.results[0]?.errorTag, "AckLost")
      const afterFirst = yield* outbox.listOutbox(paymentId)
      assert.equal(afterFirst[0]?.status, "pending")
      assert.equal(afterFirst[0]?.attempts, 1)
      assert.equal(afterFirst[0]?.lastError, "AckLost")
      assert.equal((yield* outbox.listShipments(paymentId)).length, 1)

      yield* TestClock.adjust("1 minute")
      const second = yield* relay.tick()
      assert.equal(second.deliveredCount, 1)
      assert.equal(second.results[0]?.result, "duplicate_ignored")
      const afterSecond = yield* outbox.listOutbox(paymentId)
      assert.equal(afterSecond[0]?.status, "delivered")
      assert.equal(afterSecond[0]?.attempts, 2)
      assert.equal(afterSecond[0]?.deliveredAt, START_TIME + 60_000)
      assert.equal((yield* outbox.listShipments(paymentId)).length, 1)
      const attempts = yield* outbox.listAttempts(afterSecond[0]?.id ?? 0)
      assert.deepEqual(attempts.map((attempt) => attempt.result), ["failed", "duplicate_ignored"])
      assert.deepEqual(attempts.map((attempt) => attempt.error), ["AckLost", null])
    }).pipe(Effect.provide(AppLive(APP_OPTIONS)))
  )

  it.effect("同一 idempotencyKey 不同 eventId 被拒绝且不产生副作用", () =>
    Effect.gen(function*() {
      yield* TestClock.setTime(START_TIME)
      const service = yield* PaymentService
      const verifier = yield* SignatureVerifier
      const outbox = yield* OutboxRepository
      const paymentId = "pay_key_conflict"
      const amountMinor = ORDER_AMOUNT_MINOR

      yield* service.openPayment({
        paymentId,
        orderId: "ord_key_conflict",
        merchantId: "mch_1",
        amountMinor,
        currency: "CNY"
      })
      const firstRaw = JSON.stringify({
        eventId: "evt_key_first",
        idempotencyKey: "idem_shared",
        paymentId,
        type: "created",
        amountMinor
      })
      const first = yield* service.handleCallback(firstRaw, verifier.sign(firstRaw))
      assert.equal(first.kind, "accepted")

      const secondRaw = JSON.stringify({
        eventId: "evt_key_second",
        idempotencyKey: "idem_shared",
        paymentId,
        type: "paid",
        amountMinor
      })
      const error = yield* Effect.flip(service.handleCallback(secondRaw, verifier.sign(secondRaw)))
      assert.equal(error._tag, "IdempotencyConflict")
      const events = yield* outbox.listOutbox(paymentId)
      assert.equal(events.length, 0)
      assert.equal((yield* outbox.listShipments(paymentId)).length, 0)
      assert.equal(yield* Clock.currentTimeMillis, START_TIME)
    }).pipe(Effect.provide(AppLive(APP_OPTIONS)))
  )
})
