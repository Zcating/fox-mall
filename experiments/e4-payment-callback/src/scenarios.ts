import { Clock, Effect, Schema } from "effect"
import { TestClock } from "effect/testing"
import { CallbackPayload, PaymentEventType } from "./domain/payment.ts"
import type { PaymentStatus } from "./domain/payment.ts"
import { ShipmentRequestedPayload } from "./domain/outbox.ts"
import { AppLive } from "./layers.ts"
import { LedgerRepository } from "./repository/LedgerRepository.ts"
import { OutboxRepository } from "./repository/OutboxRepository.ts"
import { PaymentRepository } from "./repository/PaymentRepository.ts"
import { OutboxRelay } from "./service/OutboxRelay.ts"
import type { RelayAttemptResult } from "./service/OutboxRelay.ts"
import { PaymentService } from "./service/PaymentService.ts"
import type { CallbackResult } from "./service/PaymentService.ts"
import { badSignatureProbe, SignatureVerifier } from "./service/SignatureVerifier.ts"
import { ShipmentProvider } from "./service/ShipmentProvider.ts"

export const CALLBACK_SECRET = "e4-callback-secret"
export const COMMISSION_BPS = 500
export const START_TIME = Date.UTC(2026, 11, 24, 0, 0, 0)
export const ORDER_AMOUNT_MINOR = 10_000
export const ORDER_ID = "ord_e4_0001"
export const MERCHANT_ID = "mch_e4_0001"
export const CURRENCY = "CNY"

export const APP_OPTIONS = { callbackSecret: CALLBACK_SECRET, commissionBps: COMMISSION_BPS }

const provideApp = <A, E>(
  effect: Effect.Effect<
    A,
    E,
    | PaymentService
    | SignatureVerifier
    | OutboxRelay
    | ShipmentProvider
    | PaymentRepository
    | LedgerRepository
    | OutboxRepository
  >
) => effect.pipe(Effect.provide(AppLive(APP_OPTIONS)))

const makePayload = (
  paymentId: string,
  eventId: string,
  type: PaymentEventType,
  amountMinor: number,
  idempotencyKey = `idem_${eventId}`
): CallbackPayload => ({
  eventId,
  idempotencyKey,
  paymentId,
  type,
  amountMinor
})

const sendCallback = (
  service: PaymentService["Service"],
  verifier: SignatureVerifier["Service"],
  payload: CallbackPayload
) => {
  const raw = JSON.stringify(payload)
  return service.handleCallback(raw, verifier.sign(raw))
}

const readLedger = Effect.fnUntraced(function*(paymentId: string) {
  const ledger = yield* LedgerRepository
  const transactions = yield* ledger.listTransactions(paymentId)
  const entries = yield* ledger.listEntries(paymentId)
  const debitTotal = entries
    .filter((entry) => entry.direction === "debit")
    .reduce((sum, entry) => sum + entry.amountMinor, 0)
  const creditTotal = entries
    .filter((entry) => entry.direction === "credit")
    .reduce((sum, entry) => sum + entry.amountMinor, 0)
  return {
    transactionCount: transactions.length,
    entryCount: entries.length,
    debitTotal,
    creditTotal,
    balanced: debitTotal === creditTotal,
    transactions,
    entries
  }
})

const readSideEffectCounts = Effect.fnUntraced(function*(paymentId: string) {
  const payments = yield* PaymentRepository
  const outbox = yield* OutboxRepository
  const payment = yield* payments.findPayment(paymentId)
  const callbacks = yield* payments.listCallbacks(paymentId)
  const transitions = yield* payments.listTransitions(paymentId)
  const ledger = yield* readLedger(paymentId)
  const outboxEvents = yield* outbox.listOutbox(paymentId)
  const shipments = yield* outbox.listShipments(paymentId)
  return {
    status: payment?.status ?? null,
    updatedAt: payment?.updatedAt ?? null,
    callbacks: callbacks.length,
    transitions: transitions.length,
    ledgerTransactions: ledger.transactionCount,
    ledgerEntries: ledger.entryCount,
    ledgerBalanced: ledger.balanced,
    outboxEvents: outboxEvents.length,
    shipments: shipments.length
  }
})

export const runDuplicateScenario = (runs = 100) =>
  provideApp(
    Effect.gen(function*() {
      yield* TestClock.setTime(START_TIME)
      const service = yield* PaymentService
      const verifier = yield* SignatureVerifier
      const payments = yield* PaymentRepository
      const outbox = yield* OutboxRepository
      const relay = yield* OutboxRelay
      const paymentId = "pay_dup_100"

      yield* service.openPayment({
        paymentId,
        orderId: ORDER_ID,
        merchantId: MERCHANT_ID,
        amountMinor: ORDER_AMOUNT_MINOR,
        currency: CURRENCY
      })
      const created = yield* sendCallback(
        service,
        verifier,
        makePayload(paymentId, "evt_dup_created", "created", ORDER_AMOUNT_MINOR)
      )
      const paid = yield* sendCallback(
        service,
        verifier,
        makePayload(paymentId, "evt_dup_paid", "paid", ORDER_AMOUNT_MINOR)
      )
      const capturedPayload = makePayload(paymentId, "evt_dup_captured", "captured", ORDER_AMOUNT_MINOR)
      const capturedRaw = JSON.stringify(capturedPayload)
      const capturedSignature = verifier.sign(capturedRaw)
      const responses = yield* Effect.all(
        Array.from({ length: runs }, () => service.handleCallback(capturedRaw, capturedSignature)),
        { concurrency: runs }
      )

      const outcomeCounts: Record<string, number> = {}
      for (const response of responses) {
        const key = response.kind === "accepted" ? `accepted:${response.outcome}` : response.kind
        outcomeCounts[key] = (outcomeCounts[key] ?? 0) + 1
      }
      const relayTick = yield* relay.tick()
      const payment = yield* payments.findPayment(paymentId)
      const callbacks = yield* payments.listCallbacks(paymentId)
      const transitions = yield* payments.listTransitions(paymentId)
      const ledger = yield* readLedger(paymentId)
      const outboxEvents = yield* outbox.listOutbox(paymentId)
      const shipments = yield* outbox.listShipments(paymentId)

      const appliedResponse = responses.find(
        (response): response is Extract<CallbackResult, { kind: "accepted" }> =>
          response.kind === "accepted" && response.outcome === "applied"
      )

      return {
        runs,
        seedOutcomes: {
          created: created.kind === "accepted" ? created.outcome : created.kind,
          paid: paid.kind === "accepted" ? paid.outcome : paid.kind
        },
        outcomeCounts,
        acceptedApplied: outcomeCounts["accepted:applied"] ?? 0,
        appliedEventIds: appliedResponse?.appliedEventIds ?? [],
        paymentState: payment?.status ?? null,
        callbacksStored: callbacks.length,
        callbacks: callbacks.map((callback) => ({
          eventId: callback.eventId,
          eventType: callback.eventType,
          applyState: callback.applyState,
          receivedAt: callback.receivedAt,
          settledAt: callback.settledAt
        })),
        transitions: transitions.map((transition) => ({
          fromStatus: transition.fromStatus,
          toStatus: transition.toStatus,
          triggerEventId: transition.triggerEventId,
          appliedAt: transition.appliedAt
        })),
        stateTrail: transitions.map(
          (transition) => `${transition.fromStatus}->${transition.toStatus}(${transition.triggerEventId})`
        ),
        shipmentsCount: shipments.length,
        shipments,
        relayTick: {
          dueCount: relayTick.dueCount,
          deliveredCount: relayTick.deliveredCount,
          failedCount: relayTick.failedCount,
          results: relayTick.results
        },
        ledgerTransactionCount: ledger.transactionCount,
        ledgerEntryCount: ledger.entryCount,
        ledgerDebitTotal: ledger.debitTotal,
        ledgerCreditTotal: ledger.creditTotal,
        ledgerBalanced: ledger.balanced,
        ledger,
        outboxEventsCount: outboxEvents.length,
        outbox: outboxEvents.map((event) => ({
          id: event.id,
          eventKey: event.eventKey,
          topic: event.topic,
          status: event.status,
          attempts: event.attempts,
          deliveredAt: event.deliveredAt,
          createdAt: event.createdAt,
          availableAt: event.availableAt
        }))
      }
    })
  )

export const runBadSignatureScenario = (forgedAttempts = 5) =>
  provideApp(
    Effect.gen(function*() {
      yield* TestClock.setTime(START_TIME)
      const service = yield* PaymentService
      const verifier = yield* SignatureVerifier
      const paymentId = "pay_bad_sig"

      yield* service.openPayment({
        paymentId,
        orderId: ORDER_ID,
        merchantId: MERCHANT_ID,
        amountMinor: ORDER_AMOUNT_MINOR,
        currency: CURRENCY
      })
      const before = yield* readSideEffectCounts(paymentId)

      const probes: Array<{ probe: string; rejected: boolean; errorTag: string | null }> = []
      for (let index = 0; index < forgedAttempts; index += 1) {
        const payload = makePayload(paymentId, `evt_forged_${index}`, "paid", ORDER_AMOUNT_MINOR)
        const raw = JSON.stringify(payload)
        const outcome = yield* service.handleCallback(raw, badSignatureProbe(raw)).pipe(
          Effect.match({
            onFailure: (error) => ({ probe: "wrong_secret", rejected: true, errorTag: error._tag }),
            onSuccess: () => ({ probe: "wrong_secret", rejected: false, errorTag: null })
          })
        )
        probes.push(outcome)
      }

      const tamperedPayload = makePayload(paymentId, "evt_tampered_body", "paid", ORDER_AMOUNT_MINOR)
      const tamperedRaw = JSON.stringify(tamperedPayload)
      const originalSignature = verifier.sign(tamperedRaw)
      const alteredBody = tamperedRaw.replace('"amountMinor":10000', '"amountMinor":9999')
      const tamperedOutcome = yield* service.handleCallback(alteredBody, originalSignature).pipe(
        Effect.match({
          onFailure: (error) => ({ probe: "tampered_body", rejected: true, errorTag: error._tag }),
          onSuccess: () => ({ probe: "tampered_body", rejected: false, errorTag: null })
        })
      )
      probes.push(tamperedOutcome)

      const after = yield* readSideEffectCounts(paymentId)
      const errorCounts: Record<string, number> = {}
      for (const probe of probes) {
        const key = probe.errorTag ?? "accepted"
        errorCounts[key] = (errorCounts[key] ?? 0) + 1
      }
      const sideEffectDelta = {
        callbacks: after.callbacks - before.callbacks,
        transitions: after.transitions - before.transitions,
        ledgerTransactions: after.ledgerTransactions - before.ledgerTransactions,
        ledgerEntries: after.ledgerEntries - before.ledgerEntries,
        outboxEvents: after.outboxEvents - before.outboxEvents,
        shipments: after.shipments - before.shipments
      }

      return {
        forgedAttempts,
        tamperedAttempts: 1,
        totalAttempts: probes.length,
        rejectedCount: probes.filter((probe) => probe.rejected).length,
        errorCounts,
        probes,
        stateBefore: before,
        stateAfter: after,
        stateChanged: before.status !== after.status || before.updatedAt !== after.updatedAt,
        sideEffectDelta,
        totalSideEffectsBefore:
          before.callbacks + before.transitions + before.ledgerTransactions + before.outboxEvents + before.shipments,
        totalSideEffectsAfter:
          after.callbacks + after.transitions + after.ledgerTransactions + after.outboxEvents + after.shipments
      }
    })
  )

interface ArrivalRecord {
  readonly step: string
  readonly eventId: string
  readonly type: PaymentEventType
  readonly kind: CallbackResult["kind"]
  readonly outcome: string
  readonly paymentState: PaymentStatus
  readonly appliedEventIds: ReadonlyArray<string>
}

const toArrival = (step: string, payload: CallbackPayload, result: CallbackResult): ArrivalRecord => {
  if (result.kind === "accepted") {
    return {
      step,
      eventId: payload.eventId,
      type: payload.type,
      kind: result.kind,
      outcome: result.outcome,
      paymentState: result.paymentState,
      appliedEventIds: result.appliedEventIds
    }
  }
  return {
    step,
    eventId: payload.eventId,
    type: payload.type,
    kind: result.kind,
    outcome: "duplicate",
    paymentState: result.paymentState,
    appliedEventIds: []
  }
}

export const runOutOfOrderScenario = () =>
  provideApp(
    Effect.gen(function*() {
      yield* TestClock.setTime(START_TIME)
      const service = yield* PaymentService
      const verifier = yield* SignatureVerifier
      const payments = yield* PaymentRepository
      const outbox = yield* OutboxRepository
      const relay = yield* OutboxRelay
      const paymentId = "pay_out_of_order"

      yield* service.openPayment({
        paymentId,
        orderId: ORDER_ID,
        merchantId: MERCHANT_ID,
        amountMinor: ORDER_AMOUNT_MINOR,
        currency: CURRENCY
      })

      const arrivals: Array<ArrivalRecord> = []
      const deliver = (step: string, payload: CallbackPayload) =>
        Effect.gen(function*() {
          const result = yield* sendCallback(service, verifier, payload)
          arrivals.push(toArrival(step, payload, result))
        })

      const refundedPayload = makePayload(paymentId, "evt_ooo_refunded", "refunded", ORDER_AMOUNT_MINOR)
      const capturedPayload = makePayload(paymentId, "evt_ooo_captured", "captured", ORDER_AMOUNT_MINOR)
      const paidPayload = makePayload(paymentId, "evt_ooo_paid", "paid", ORDER_AMOUNT_MINOR)
      const createdPayload = makePayload(paymentId, "evt_ooo_created", "created", ORDER_AMOUNT_MINOR)

      yield* deliver("1_refund_before_paid", refundedPayload)
      yield* deliver("2_captured_before_created", capturedPayload)
      yield* deliver("3_duplicate_captured_while_buffered", capturedPayload)
      yield* deliver("4_paid_before_created", paidPayload)
      yield* deliver("5_created_triggers_cascade", createdPayload)
      yield* deliver(
        "6_stale_paid_after_final",
        makePayload(paymentId, "evt_ooo_stale_paid", "paid", ORDER_AMOUNT_MINOR)
      )
      yield* deliver("7_duplicate_captured_after_final", capturedPayload)

      const relayTick = yield* relay.tick()
      const payment = yield* payments.findPayment(paymentId)
      const callbacks = yield* payments.listCallbacks(paymentId)
      const transitions = yield* payments.listTransitions(paymentId)
      const ledger = yield* readLedger(paymentId)
      const outboxEvents = yield* outbox.listOutbox(paymentId)
      const shipments = yield* outbox.listShipments(paymentId)

      return {
        paymentId,
        arrivals,
        finalState: payment?.status ?? null,
        transitions: transitions.map((transition) => ({
          fromStatus: transition.fromStatus,
          toStatus: transition.toStatus,
          triggerEventId: transition.triggerEventId,
          appliedAt: transition.appliedAt
        })),
        stateTrail: transitions.map(
          (transition) => `${transition.fromStatus}->${transition.toStatus}(${transition.triggerEventId})`
        ),
        callbacks: callbacks.map((callback) => ({
          eventId: callback.eventId,
          eventType: callback.eventType,
          applyState: callback.applyState,
          settledAt: callback.settledAt
        })),
        shipmentsCount: shipments.length,
        shipments,
        relayTick: {
          dueCount: relayTick.dueCount,
          deliveredCount: relayTick.deliveredCount,
          failedCount: relayTick.failedCount,
          results: relayTick.results
        },
        ledgerTransactionCount: ledger.transactionCount,
        ledgerEntryCount: ledger.entryCount,
        ledgerDebitTotal: ledger.debitTotal,
        ledgerCreditTotal: ledger.creditTotal,
        ledgerBalanced: ledger.balanced,
        ledger,
        outboxEventsCount: outboxEvents.length,
        outbox: outboxEvents.map((event) => ({
          id: event.id,
          eventKey: event.eventKey,
          status: event.status,
          attempts: event.attempts,
          deliveredAt: event.deliveredAt
        }))
      }
    })
  )

export const runProviderOutageScenario = (outageMinutes = 30) =>
  provideApp(
    Effect.gen(function*() {
      yield* TestClock.setTime(START_TIME)
      const service = yield* PaymentService
      const verifier = yield* SignatureVerifier
      const relay = yield* OutboxRelay
      const provider = yield* ShipmentProvider
      const payments = yield* PaymentRepository
      const outbox = yield* OutboxRepository
      const paymentId = "pay_provider_outage"

      const outageEndMs = START_TIME + outageMinutes * 60_000
      yield* provider.failUntil(outageEndMs)

      yield* service.openPayment({
        paymentId,
        orderId: ORDER_ID,
        merchantId: MERCHANT_ID,
        amountMinor: ORDER_AMOUNT_MINOR,
        currency: CURRENCY
      })
      yield* sendCallback(service, verifier, makePayload(paymentId, "evt_outage_created", "created", ORDER_AMOUNT_MINOR))
      yield* sendCallback(service, verifier, makePayload(paymentId, "evt_outage_paid", "paid", ORDER_AMOUNT_MINOR))
      yield* sendCallback(
        service,
        verifier,
        makePayload(paymentId, "evt_outage_captured", "captured", ORDER_AMOUNT_MINOR)
      )

      const beforeOutbox = yield* outbox.listOutbox(paymentId)
      const beforeShipments = yield* outbox.listShipments(paymentId)
      const beforeLedger = yield* readLedger(paymentId)

      const tickAndRecord = (label: string) =>
        Effect.gen(function*() {
          const now = yield* Clock.currentTimeMillis
          const result = yield* relay.tick()
          return {
            label,
            nowMs: now,
            elapsedMs: now - START_TIME,
            dueCount: result.dueCount,
            deliveredCount: result.deliveredCount,
            failedCount: result.failedCount,
            results: result.results
          }
        })

      interface TickRecord {
        readonly label: string
        readonly nowMs: number
        readonly elapsedMs: number
        readonly dueCount: number
        readonly deliveredCount: number
        readonly failedCount: number
        readonly results: ReadonlyArray<RelayAttemptResult>
      }

      const ticks: Array<TickRecord> = []
      ticks.push(yield* tickAndRecord("t+0m"))
      yield* TestClock.adjust("1 minute")
      ticks.push(yield* tickAndRecord("t+1m"))
      yield* TestClock.adjust("2 minutes")
      ticks.push(yield* tickAndRecord("t+3m"))
      yield* TestClock.adjust("4 minutes")
      ticks.push(yield* tickAndRecord("t+7m"))
      yield* TestClock.adjust("8 minutes")
      ticks.push(yield* tickAndRecord("t+15m"))
      yield* TestClock.adjust("15 minutes")

      const statsBeforeRecovery = yield* provider.stats
      const outboxAtRecovery = yield* outbox.listOutbox(paymentId)
      const shipmentsAtRecovery = yield* outbox.listShipments(paymentId)

      ticks.push(yield* tickAndRecord("t+30m"))

      const nowAfter = yield* Clock.currentTimeMillis
      const statsAfterDelivery = yield* provider.stats
      const outboxAfter = yield* outbox.listOutbox(paymentId)
      const shipmentsAfter = yield* outbox.listShipments(paymentId)
      const payment = yield* payments.findPayment(paymentId)
      const ledgerAfter = yield* readLedger(paymentId)
      const outboxRow = outboxAfter[0]
      const attempts =
        outboxRow === undefined ? [] : yield* outbox.listAttempts(outboxRow.id)

      const redelivery = yield* Effect.gen(function*() {
        if (outboxRow === undefined) {
          return null
        }
        const parsed: unknown = JSON.parse(outboxRow.payload)
        const payload = Schema.decodeUnknownSync(ShipmentRequestedPayload)(parsed)
        const receipt = yield* provider.deliver({
          outboxId: outboxRow.id,
          eventKey: outboxRow.eventKey,
          payload
        })
        const shipmentsAfterRedelivery = yield* outbox.listShipments(paymentId)
        const statsAfterRedelivery = yield* provider.stats
        const ledgerAfterRedelivery = yield* readLedger(paymentId)
        return {
          receipt,
          shipmentsAfterRedelivery: shipmentsAfterRedelivery.length,
          statsAfterRedelivery,
          ledgerTransactionCountAfterRedelivery: ledgerAfterRedelivery.transactionCount
        }
      })

      return {
        paymentId,
        outageMinutes,
        outageStartMs: START_TIME,
        outageEndMs,
        adjustScheduleMinutes: [1, 2, 4, 8, 15],
        totalAdjustedMinutes: 30,
        beforeDelivery: {
          nowMs: START_TIME,
          paymentState: (yield* payments.findPayment(paymentId))?.status ?? null,
          shipmentsCount: beforeShipments.length,
          outbox: beforeOutbox.map((event) => ({
            id: event.id,
            eventKey: event.eventKey,
            status: event.status,
            attempts: event.attempts,
            availableAt: event.availableAt,
            deliveredAt: event.deliveredAt
          })),
          ledgerTransactionCount: beforeLedger.transactionCount,
          ledgerBalanced: beforeLedger.balanced
        },
        ticks,
        outboxAtRecovery: outboxAtRecovery.map((event) => ({
          status: event.status,
          attempts: event.attempts,
          availableAt: event.availableAt,
          deliveredAt: event.deliveredAt,
          lastError: event.lastError
        })),
        shipmentsAtRecovery: shipmentsAtRecovery.length,
        providerStatsBeforeRecovery: statsBeforeRecovery,
        providerStatsAfterDelivery: statsAfterDelivery,
        final: {
          nowMs: nowAfter,
          elapsedMs: nowAfter - START_TIME,
          paymentState: payment?.status ?? null,
          shipmentsCount: shipmentsAfter.length,
          shipments: shipmentsAfter,
          outbox: outboxAfter.map((event) => ({
            status: event.status,
            attempts: event.attempts,
            availableAt: event.availableAt,
            deliveredAt: event.deliveredAt,
            lastError: event.lastError
          })),
          attempts: attempts.map((attempt) => ({
            attemptNo: attempt.attemptNo,
            attemptedAtMs: attempt.attemptedAt,
            elapsedMs: attempt.attemptedAt - START_TIME,
            result: attempt.result,
            error: attempt.error
          })),
          deliveryAttemptCount: attempts.length,
          ledgerTransactionCount: ledgerAfter.transactionCount,
          ledgerEntryCount: ledgerAfter.entryCount,
          ledgerBalanced: ledgerAfter.balanced,
          ledger: ledgerAfter
        },
        redelivery
      }
    })
  )
