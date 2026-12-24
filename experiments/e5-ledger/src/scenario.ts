import { array, boolean, constant, integer, oneof, record, type Arbitrary } from "fast-check"
import {
  createLedger,
  postPayment,
  postRefund,
  type Ledger,
  type LedgerError,
  type Result,
} from "./ledger.ts"

export const MAX_TEST_PAYMENT = 1_000_000_000

export type RefundPlan =
  | { readonly kind: "partial_ratio"; readonly ratioBps: number }
  | { readonly kind: "full" }
  | { readonly kind: "timeout" }

export type OrderPlan = {
  readonly amount: number
  readonly refunds: readonly RefundPlan[]
}

export type Scenario = {
  readonly commissionBps: number
  readonly orders: readonly OrderPlan[]
  readonly probeOverRefund: boolean
}

export type SimulationResult = {
  readonly ledger: Ledger
  readonly acceptedTransactions: number
  readonly rejectedAttempts: number
  readonly probeRejections: number
  readonly entriesPosted: number
  readonly payments: number
  readonly refunds: number
  readonly partialRefunds: number
  readonly fullRefunds: number
  readonly timeoutRefunds: number
}

const partialRefundArbitrary: Arbitrary<RefundPlan> = integer({ min: 1, max: 10_000 }).map((ratioBps: number): RefundPlan => ({ kind: "partial_ratio", ratioBps }))

const fullRefundArbitrary: Arbitrary<RefundPlan> = constant<RefundPlan>({ kind: "full" })

const timeoutRefundArbitrary: Arbitrary<RefundPlan> = constant<RefundPlan>({ kind: "timeout" })

export const refundPlanArbitrary: Arbitrary<RefundPlan> = oneof(
  partialRefundArbitrary,
  fullRefundArbitrary,
  timeoutRefundArbitrary,
)

export const orderPlanArbitrary: Arbitrary<OrderPlan> = record({
  amount: integer({ min: 1, max: MAX_TEST_PAYMENT }),
  refunds: array(refundPlanArbitrary, { minLength: 0, maxLength: 5 }),
})

export const scenarioArbitrary: Arbitrary<Scenario> = record({
  commissionBps: integer({ min: 0, max: 10_000 }),
  orders: array(orderPlanArbitrary, { minLength: 1, maxLength: 2 }),
  probeOverRefund: boolean(),
})

function requireOk(result: Result<Ledger, LedgerError>, context: string): Ledger {
  if (!result.ok) {
    throw new Error(`unexpected ledger error (${context}): ${result.error._tag}`)
  }
  return result.value
}

function lastEntryCount(ledger: Ledger): number {
  const tx = ledger.transactions.at(-1)
  if (tx === undefined) {
    throw new Error("expected transaction to be appended")
  }
  return tx.entries.length
}

function resolvePartialAmount(remaining: number, ratioBps: number): number {
  if (remaining <= 0) {
    return 0
  }
  const raw = Number((BigInt(remaining) * BigInt(ratioBps)) / 10_000n)
  if (raw <= 0) {
    return 1
  }
  return raw > remaining ? remaining : raw
}

export function simulateScenario(scenario: Scenario): SimulationResult {
  let ledger = requireOk(createLedger({ commissionBps: scenario.commissionBps }), "createLedger")

  let acceptedTransactions = 0
  let rejectedAttempts = 0
  let probeRejections = 0
  let entriesPosted = 0
  let payments = 0
  let refunds = 0
  let partialRefunds = 0
  let fullRefunds = 0
  let timeoutRefunds = 0

  for (let orderIndex = 0; orderIndex < scenario.orders.length; orderIndex++) {
    const orderPlan = scenario.orders[orderIndex]
    if (orderPlan === undefined) {
      continue
    }
    const orderId = `order-${orderIndex + 1}`

    ledger = requireOk(postPayment(ledger, orderId, orderPlan.amount), `pay ${orderId}`)
    payments += 1
    acceptedTransactions += 1
    entriesPosted += lastEntryCount(ledger)

    for (const plan of orderPlan.refunds) {
      const orderState = ledger.orders[orderId]
      if (orderState === undefined) {
        throw new Error(`missing order state ${orderId}`)
      }
      const remaining = orderState.amountPaid - orderState.refunded
      let result: Result<Ledger, LedgerError>

      if (plan.kind === "partial_ratio") {
        const amount = resolvePartialAmount(remaining, plan.ratioBps)
        result = postRefund(ledger, orderId, { mode: "partial", amount })
      } else if (plan.kind === "full") {
        result = postRefund(ledger, orderId, { mode: "full" })
      } else {
        result = postRefund(ledger, orderId, { mode: "timeout" })
      }

      if (result.ok) {
        ledger = result.value
        acceptedTransactions += 1
        entriesPosted += lastEntryCount(ledger)
        refunds += 1
        if (plan.kind === "partial_ratio") {
          partialRefunds += 1
        } else if (plan.kind === "full") {
          fullRefunds += 1
        } else {
          timeoutRefunds += 1
        }
      } else {
        rejectedAttempts += 1
        if (result.error._tag !== "NothingToRefund") {
          throw new Error(
            `unexpected refund error (${plan.kind} ${orderId}): ${result.error._tag}`,
          )
        }
      }
    }

    if (scenario.probeOverRefund) {
      const orderState = ledger.orders[orderId]
      if (orderState === undefined) {
        throw new Error(`missing order state ${orderId}`)
      }
      const remaining = orderState.amountPaid - orderState.refunded
      const requested = remaining + 1
      const probe = postRefund(ledger, orderId, { mode: "partial", amount: requested })
      if (probe.ok) {
        throw new Error(
          `over-refund probe was accepted for ${orderId} remaining=${remaining} requested=${requested}`,
        )
      }
      rejectedAttempts += 1
      probeRejections += 1
      const expectedTag = remaining === 0 ? "NothingToRefund" : "RefundExceedsRefundable"
      if (probe.error._tag !== expectedTag) {
        throw new Error(
          `over-refund probe returned ${probe.error._tag} instead of ${expectedTag} for ${orderId}`,
        )
      }
    }
  }

  return {
    ledger,
    acceptedTransactions,
    rejectedAttempts,
    probeRejections,
    entriesPosted,
    payments,
    refunds,
    partialRefunds,
    fullRefunds,
    timeoutRefunds,
  }
}
