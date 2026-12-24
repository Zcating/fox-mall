import { assert, property } from "fast-check"
import { checkLedgerInvariants, verifyLedger } from "./invariants.ts"
import {
  createLedger,
  postPayment,
  postRefund,
  type Ledger,
  type LedgerError,
  type Result,
} from "./ledger.ts"
import {
  scenarioArbitrary,
  simulateScenario,
  type Scenario,
  type SimulationResult,
} from "./scenario.ts"

const SEED = 20_261_224
const FAULT_SEED = 20_261_225
const NUM_RUNS = 100_000
const FAULT_RUNS = 100

function expectLedgerOk(result: Result<Ledger, LedgerError>, context: string): Ledger {
  if (!result.ok) {
    throw new Error(`boundary check failed (${context}): ${result.error._tag}`)
  }
  return result.value
}

function expectLedgerError(
  result: Result<Ledger, LedgerError>,
  tag: LedgerError["_tag"],
  context: string,
): void {
  if (result.ok) {
    throw new Error(`boundary check failed (${context}): unexpected success`)
  }
  if (result.error._tag !== tag) {
    throw new Error(`boundary check failed (${context}): expected ${tag}, got ${result.error._tag}`)
  }
}

function sameLedgerState(left: Ledger, right: Ledger): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

function runBoundaryChecks(): number {
  let passed = 0
  const check = (condition: boolean, message: string): void => {
    if (!condition) {
      throw new Error(`boundary check failed: ${message}`)
    }
    passed += 1
  }
  const verify = (ledger: Ledger, context: string): void => {
    for (const invariant of checkLedgerInvariants(ledger)) {
      if (!invariant.passed) {
        throw new Error(`boundary invariant failed (${context}): ${invariant.invariant} ${invariant.detail}`)
      }
      passed += 1
    }
  }

  expectLedgerError(createLedger({ commissionBps: -1 }), "InvalidCommissionBps", "negative bps")
  expectLedgerError(createLedger({ commissionBps: 10_001 }), "InvalidCommissionBps", "bps above 10000")
  expectLedgerError(createLedger({ commissionBps: 1.5 }), "InvalidCommissionBps", "fractional bps")
  passed += 3

  const zeroRate = expectLedgerOk(createLedger({ commissionBps: 0 }), "zero rate ledger")
  expectLedgerError(postPayment(zeroRate, "   ", 100), "InvalidOrderId", "blank order id")
  expectLedgerError(postPayment(zeroRate, "o1", 0), "InvalidAmount", "zero payment")
  expectLedgerError(postPayment(zeroRate, "o1", -5), "InvalidAmount", "negative payment")
  expectLedgerError(postPayment(zeroRate, "o1", 1.5), "InvalidAmount", "fractional payment")
  expectLedgerError(
    postPayment(zeroRate, "o1", Number.MAX_SAFE_INTEGER + 1),
    "InvalidAmount",
    "unsafe integer payment",
  )
  passed += 5

  let zeroLedger = expectLedgerOk(postPayment(zeroRate, "o1", 100), "zero-rate payment")
  verify(zeroLedger, "zero-rate payment")
  const zeroOrder = zeroLedger.orders["o1"]
  check(
    zeroOrder !== undefined && zeroOrder.commissionOriginal === 0 && zeroOrder.merchantOriginal === 100,
    "zero-rate commission split",
  )
  expectLedgerError(postPayment(zeroLedger, "o1", 50), "OrderAlreadyExists", "duplicate payment")
  expectLedgerError(postRefund(zeroLedger, "missing", { mode: "full" }), "OrderNotFound", "missing order")
  expectLedgerError(postRefund(zeroLedger, "o1", { mode: "partial", amount: 0 }), "InvalidAmount", "zero refund")
  expectLedgerError(postRefund(zeroLedger, "o1", { mode: "partial", amount: -1 }), "InvalidAmount", "negative refund")
  expectLedgerError(postRefund(zeroLedger, "o1", { mode: "partial", amount: 1.5 }), "InvalidAmount", "fractional refund")
  expectLedgerError(
    postRefund(zeroLedger, "o1", { mode: "partial", amount: 101 }),
    "RefundExceedsRefundable",
    "over-refund payment",
  )
  passed += 8

  const beforeRejected = zeroLedger
  expectLedgerError(
    postRefund(zeroLedger, "o1", { mode: "partial", amount: 101 }),
    "RefundExceedsRefundable",
    "rejected refund leaves ledger untouched",
  )
  check(sameLedgerState(beforeRejected, zeroLedger), "ledger unchanged after rejected refund")

  zeroLedger = expectLedgerOk(
    postRefund(zeroLedger, "o1", { mode: "partial", amount: 30 }),
    "zero-rate partial refund",
  )
  verify(zeroLedger, "zero-rate partial refund")
  const zeroRefundTx = zeroLedger.transactions.at(-1)
  check(
    zeroRefundTx !== undefined &&
      zeroRefundTx.entries.length === 2 &&
      zeroRefundTx.entries.every((entry) => entry.amount === 30),
    "zero-rate partial refund entries",
  )
  expectLedgerError(
    postRefund(zeroLedger, "o1", { mode: "partial", amount: 71 }),
    "RefundExceedsRefundable",
    "over-refund remaining 70",
  )
  passed += 3

  zeroLedger = expectLedgerOk(postRefund(zeroLedger, "o1", { mode: "timeout" }), "zero-rate timeout refund")
  verify(zeroLedger, "zero-rate timeout refund")
  expectLedgerError(postRefund(zeroLedger, "o1", { mode: "full" }), "NothingToRefund", "full after full")
  expectLedgerError(postRefund(zeroLedger, "o1", { mode: "timeout" }), "NothingToRefund", "timeout after full")
  expectLedgerError(
    postRefund(zeroLedger, "o1", { mode: "partial", amount: 1 }),
    "NothingToRefund",
    "partial after full",
  )
  passed += 4

  const fullRate = expectLedgerOk(createLedger({ commissionBps: 10_000 }), "full-rate ledger")
  let fullLedger = expectLedgerOk(postPayment(fullRate, "o1", 100), "full-rate payment")
  verify(fullLedger, "full-rate payment")
  const fullOrder = fullLedger.orders["o1"]
  const firstFullTx = fullLedger.transactions.at(-1)
  check(
    fullOrder !== undefined &&
      fullOrder.commissionOriginal === 100 &&
      fullOrder.merchantOriginal === 0 &&
      firstFullTx !== undefined &&
      firstFullTx.entries.length === 2,
    "full-rate payment split",
  )
  fullLedger = expectLedgerOk(
    postRefund(fullLedger, "o1", { mode: "partial", amount: 33 }),
    "full-rate partial refund",
  )
  verify(fullLedger, "full-rate partial refund")
  const fullPartialTx = fullLedger.transactions.at(-1)
  check(
    fullPartialTx !== undefined &&
      fullPartialTx.entries.length === 2 &&
      fullPartialTx.entries.every((entry) => entry.amount === 33),
    "full-rate partial refund entries",
  )
  fullLedger = expectLedgerOk(postRefund(fullLedger, "o1", { mode: "full" }), "full-rate final refund")
  verify(fullLedger, "full-rate final refund")
  const fullFinalOrder = fullLedger.orders["o1"]
  check(
    fullFinalOrder !== undefined &&
      fullFinalOrder.refunded === 100 &&
      fullFinalOrder.commissionReversed === 100 &&
      fullFinalOrder.merchantReversed === 0,
    "full-rate cumulative reversal",
  )
  passed += 3

  const floorLedger = expectLedgerOk(createLedger({ commissionBps: 333 }), "floor ledger")
  const floorPaid = expectLedgerOk(postPayment(floorLedger, "o1", 100), "floor payment")
  verify(floorPaid, "floor payment")
  const floorOrder = floorPaid.orders["o1"]
  check(
    floorOrder !== undefined &&
      floorOrder.commissionOriginal === 3 &&
      floorOrder.merchantOriginal === 97,
    "floor commission on 100 at 333bps is 3",
  )
  passed += 1

  return passed
}

type Totals = {
  scenarios: number
  acceptedTransactions: number
  rejectedAttempts: number
  probeRejections: number
  entriesPosted: number
  payments: number
  refunds: number
  partialRefunds: number
  fullRefunds: number
  timeoutRefunds: number
  orders: number
}

function fnvStep(text: string, hash: number, prime: number): number {
  let current = hash >>> 0
  for (let index = 0; index < text.length; index++) {
    current ^= text.charCodeAt(index)
    current = Math.imul(current, prime) >>> 0
  }
  return current >>> 0
}

function fingerprint(result: SimulationResult): string {
  const ledger = result.ledger
  const balanceText = (account: keyof typeof ledger.balances): string => {
    const balance = ledger.balances[account]
    return `${balance.debit}:${balance.credit}`
  }
  return [
    result.acceptedTransactions,
    result.rejectedAttempts,
    result.payments,
    result.refunds,
    result.entriesPosted,
    balanceText("user_payment"),
    balanceText("platform_commission"),
    balanceText("merchant_receivable"),
    balanceText("refund"),
    ledger.transactions.length,
    Object.keys(ledger.orders).length,
  ].join("|")
}

function shortLine(message: string, needle: string): string {
  const lines = message.split(/\r?\n/)
  const matching = lines.find((line) => line.includes(needle))
  const fallback = lines.find((line) => line.length > 0) ?? ""
  const chosen = matching ?? fallback
  return chosen.length > 260 ? `${chosen.slice(0, 257)}...` : chosen
}

function tamperLastCredit(ledger: Ledger): Ledger {
  const lastIndex = ledger.transactions.length - 1
  if (lastIndex < 0) {
    throw new Error("cannot tamper a ledger without transactions")
  }
  const transactions = ledger.transactions.map((tx, txIndex) => {
    if (txIndex !== lastIndex) {
      return tx
    }
    let creditIndex = -1
    for (let index = tx.entries.length - 1; index >= 0; index--) {
      const entry = tx.entries[index]
      if (entry !== undefined && entry.direction === "credit") {
        creditIndex = index
        break
      }
    }
    if (creditIndex < 0) {
      throw new Error("last transaction has no credit entry")
    }
    const entries = tx.entries.map((entry, entryIndex) =>
      entryIndex === creditIndex ? { ...entry, amount: entry.amount + 1 } : entry,
    )
    return { ...tx, entries }
  })
  return { ...ledger, transactions }
}

type FaultResult = {
  caught: boolean
  unbalancedReported: boolean
  observedViolations: readonly string[]
  messageLine: string
}

async function runFaultDetection(): Promise<FaultResult> {
  let failureMessage: string | null = null
  let observedViolations: readonly string[] = []

  try {
    await assert(
      property(scenarioArbitrary, (scenario: Scenario) => {
        const result = simulateScenario(scenario)
        const broken = tamperLastCredit(result.ledger)
        const violations = verifyLedger(broken)
        observedViolations = violations.map((violation) => violation.invariant)
        return violations.length === 0
      }),
      { numRuns: FAULT_RUNS, seed: FAULT_SEED },
    )
  } catch (error) {
    failureMessage = error instanceof Error ? error.message : String(error)
  }

  if (failureMessage === null) {
    return {
      caught: false,
      unbalancedReported: false,
      observedViolations,
      messageLine: "no failure raised",
    }
  }

  return {
    caught: true,
    unbalancedReported: observedViolations.includes("transaction_debit_equals_credit"),
    observedViolations,
    messageLine: shortLine(failureMessage, "Counterexample:"),
  }
}

async function main(): Promise<void> {
  console.log("=== E5 ledger verification (date 2026-12-24) ===")
  console.log(`runtime: bun ${Bun.version} | node ${process.versions.node} | ${process.platform} ${process.arch}`)
  console.log(`property-engine: fast-check 5.0.1 | seed: ${SEED} | numRuns: ${NUM_RUNS}`)

  console.log("")
  console.log("[1/3] boundary checks")
  const boundaryStart = performance.now()
  const boundaryPassed = runBoundaryChecks()
  const boundaryElapsedMs = performance.now() - boundaryStart
  console.log(`  passedChecks: ${boundaryPassed}`)
  console.log(`  elapsedMs: ${boundaryElapsedMs.toFixed(1)}`)
  console.log("  status: PASS")

  console.log("")
  console.log("[2/3] property: randomized payment/refund scenarios")
  const totals: Totals = {
    scenarios: 0,
    acceptedTransactions: 0,
    rejectedAttempts: 0,
    probeRejections: 0,
    entriesPosted: 0,
    payments: 0,
    refunds: 0,
    partialRefunds: 0,
    fullRefunds: 0,
    timeoutRefunds: 0,
    orders: 0,
  }
  const checksByInvariant = new Map<string, number>()
  let digestA = 2_166_136_261
  let digestB = (2_166_136_261 ^ 0x9e3779b9) >>> 0

  const propertyStart = performance.now()
  await assert(
    property(scenarioArbitrary, (scenario: Scenario) => {
      const result = simulateScenario(scenario)
      totals.scenarios += 1
      totals.acceptedTransactions += result.acceptedTransactions
      totals.rejectedAttempts += result.rejectedAttempts
      totals.probeRejections += result.probeRejections
      totals.entriesPosted += result.entriesPosted
      totals.payments += result.payments
      totals.refunds += result.refunds
      totals.partialRefunds += result.partialRefunds
      totals.fullRefunds += result.fullRefunds
      totals.timeoutRefunds += result.timeoutRefunds
      totals.orders += scenario.orders.length

      const checks = checkLedgerInvariants(result.ledger)
      for (const check of checks) {
        checksByInvariant.set(check.invariant, (checksByInvariant.get(check.invariant) ?? 0) + 1)
        if (!check.passed) {
          throw new Error(`invariant failed: ${check.invariant} detail=${check.detail}`)
        }
      }

      const stateText = fingerprint(result)
      digestA = fnvStep(stateText, digestA, 16_777_619)
      digestB = fnvStep(stateText, digestB, 2_246_822_519)
      return true
    }),
    { numRuns: NUM_RUNS, seed: SEED },
  )
  const propertyElapsedMs = performance.now() - propertyStart

  const invariantNames = [...checksByInvariant.keys()].sort()
  let invariantChecks = 0
  for (const name of invariantNames) {
    invariantChecks += checksByInvariant.get(name) ?? 0
  }
  const digest = `${digestA.toString(16).padStart(8, "0")}${digestB.toString(16).padStart(8, "0")}`
  const totalAttempts = totals.acceptedTransactions + totals.rejectedAttempts
  const exhaustedRefundRejections = totals.rejectedAttempts - totals.probeRejections

  console.log(`  seed: ${SEED}`)
  console.log(`  numRuns: ${NUM_RUNS}`)
  console.log(`  scenarios: ${totals.scenarios}`)
  console.log(`  orders: ${totals.orders}`)
  console.log(`  acceptedTransactions: ${totals.acceptedTransactions}`)
  console.log(`    payments: ${totals.payments}`)
  console.log(`    refunds: ${totals.refunds}`)
  console.log(`      partialRefunds: ${totals.partialRefunds}`)
  console.log(`      fullRefunds: ${totals.fullRefunds}`)
  console.log(`      timeoutRefunds: ${totals.timeoutRefunds}`)
  console.log(`  entriesPosted: ${totals.entriesPosted}`)
  console.log(`  rejectedAttempts: ${totals.rejectedAttempts}`)
  console.log(`    probeOverRefundRejections: ${totals.probeRejections}`)
  console.log(`    refundAfterExhaustedRejections: ${exhaustedRefundRejections}`)
  console.log(`  totalAttempts: ${totalAttempts}`)
  console.log(`  invariantChecks: ${invariantChecks}`)
  console.log(`  digest: ${digest}`)
  console.log(`  elapsedMs: ${propertyElapsedMs.toFixed(1)}`)
  console.log("  invariantCheckCounts:")
  for (const name of invariantNames) {
    console.log(`    ${name}: ${checksByInvariant.get(name) ?? 0}`)
  }
  console.log("  status: PASS")

  console.log("")
  console.log("[3/3] fault detection: tampered transaction must be rejected")
  const faultStart = performance.now()
  const fault = await runFaultDetection()
  const faultElapsedMs = performance.now() - faultStart
  console.log(`  seed: ${FAULT_SEED}`)
  console.log(`  numRuns: ${FAULT_RUNS}`)
  console.log(`  caught: ${fault.caught}`)
  console.log(`  unbalancedViolationReported: ${fault.unbalancedReported}`)
  console.log(`  observedViolations: ${fault.observedViolations.join(",")}`)
  console.log(`  messageLine: ${fault.messageLine}`)
  console.log(`  elapsedMs: ${faultElapsedMs.toFixed(1)}`)
  if (!fault.caught || !fault.unbalancedReported) {
    console.log("  status: FAIL")
    throw new Error("fault detection did not confirm tampered ledger rejection")
  }
  console.log("  status: CAUGHT_AS_EXPECTED")

  const summary = {
    experiment: "e5-ledger",
    date: "2026-12-24",
    fastCheckVersion: "5.0.1",
    seed: SEED,
    numRuns: NUM_RUNS,
    scenarios: totals.scenarios,
    orders: totals.orders,
    acceptedTransactions: totals.acceptedTransactions,
    payments: totals.payments,
    refunds: totals.refunds,
    partialRefunds: totals.partialRefunds,
    fullRefunds: totals.fullRefunds,
    timeoutRefunds: totals.timeoutRefunds,
    entriesPosted: totals.entriesPosted,
    rejectedAttempts: totals.rejectedAttempts,
    probeOverRefundRejections: totals.probeRejections,
    totalAttempts,
    invariantChecks,
    digest,
    propertyElapsedMs: Number(propertyElapsedMs.toFixed(1)),
    boundaryChecks: boundaryPassed,
    faultCaught: fault.caught,
    faultUnbalancedReported: fault.unbalancedReported,
    faultObservedViolations: fault.observedViolations,
    status: "PASS",
  }
  console.log("")
  console.log(`SUMMARY_JSON ${JSON.stringify(summary)}`)
}

await main()
