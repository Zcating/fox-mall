import {
  ACCOUNTS,
  commissionFor,
  isAccount,
  isDirection,
  isSafePositiveInteger,
  type Account,
  type Ledger,
} from "./ledger.ts"

export type InvariantCheck = {
  readonly invariant: string
  readonly passed: boolean
  readonly detail: string
}

export type InvariantViolation = {
  readonly invariant: string
  readonly detail: string
}

function bigintIfSafe(value: number): bigint | null {
  return Number.isSafeInteger(value) ? BigInt(value) : null
}

export function checkLedgerInvariants(ledger: Ledger): readonly InvariantCheck[] {
  const checks: InvariantCheck[] = []
  const add = (invariant: string, passed: boolean, detail = ""): void => {
    checks.push({ invariant, passed, detail: passed ? "ok" : detail })
  }

  for (let index = 0; index < ledger.transactions.length; index++) {
    const tx = ledger.transactions[index]
    if (tx === undefined) {
      add("transaction_entries_valid", false, `missing transaction index=${index}`)
      add("transaction_debit_equals_credit", false, `missing transaction index=${index}`)
      add("transaction_id_sequential", false, `missing transaction index=${index}`)
      continue
    }

    let entriesValid = tx.entries.length >= 2 && tx.orderId.length > 0
    let entriesDetail = entriesValid ? "" : `orderId=${tx.orderId} entryCount=${tx.entries.length}`
    let amountsSafe = true
    let debit = 0n
    let credit = 0n

    for (const entry of tx.entries) {
      const entryValid =
        isAccount(entry.account) &&
        isDirection(entry.direction) &&
        isSafePositiveInteger(entry.amount)
      if (!entryValid) {
        entriesValid = false
        entriesDetail = `invalid entry account=${String(entry.account)} direction=${String(entry.direction)} amount=${String(entry.amount)}`
      }
      if (!Number.isSafeInteger(entry.amount) || entry.amount <= 0) {
        amountsSafe = false
        continue
      }
      if (entry.direction === "debit") {
        debit += BigInt(entry.amount)
      } else if (entry.direction === "credit") {
        credit += BigInt(entry.amount)
      }
    }

    add("transaction_entries_valid", entriesValid, entriesDetail)
    add(
      "transaction_debit_equals_credit",
      amountsSafe && debit > 0n && debit === credit,
      `tx=${tx.id} kind=${tx.kind} debit=${debit.toString()} credit=${credit.toString()}`,
    )
    add("transaction_id_sequential", tx.id === index + 1, `tx.id=${tx.id} expected=${index + 1}`)
  }

  let balancesSafe = true
  for (const account of ACCOUNTS) {
    const balance = ledger.balances[account]
    if (
      !Number.isSafeInteger(balance.debit) ||
      balance.debit < 0 ||
      !Number.isSafeInteger(balance.credit) ||
      balance.credit < 0
    ) {
      balancesSafe = false
    }
  }
  add("balances_are_safe_integers", balancesSafe, "all account debit/credit totals must be non-negative safe integers")

  const recomputed: Record<Account, { debit: bigint; credit: bigint }> = {
    user_payment: { debit: 0n, credit: 0n },
    platform_commission: { debit: 0n, credit: 0n },
    merchant_receivable: { debit: 0n, credit: 0n },
    refund: { debit: 0n, credit: 0n },
  }
  let recomputeOk = true
  for (const tx of ledger.transactions) {
    for (const entry of tx.entries) {
      if (
        !isAccount(entry.account) ||
        !isDirection(entry.direction) ||
        !isSafePositiveInteger(entry.amount)
      ) {
        recomputeOk = false
        continue
      }
      const bucket = recomputed[entry.account]
      if (entry.direction === "debit") {
        bucket.debit += BigInt(entry.amount)
      } else {
        bucket.credit += BigInt(entry.amount)
      }
    }
  }
  let balancesMatch = balancesSafe && recomputeOk
  if (balancesMatch) {
    for (const account of ACCOUNTS) {
      const balance = ledger.balances[account]
      const sum = recomputed[account]
      if (BigInt(balance.debit) !== sum.debit || BigInt(balance.credit) !== sum.credit) {
        balancesMatch = false
      }
    }
  }
  add("balances_match_transactions", balancesMatch, "stored balances must equal sums of transaction entries")

  const netByAccount: Partial<Record<Account, bigint>> = {}
  let netsValid = true
  let netSum = 0n
  for (const account of ACCOUNTS) {
    const balance = ledger.balances[account]
    const debit = bigintIfSafe(balance.debit)
    const credit = bigintIfSafe(balance.credit)
    if (debit === null || credit === null) {
      netsValid = false
      continue
    }
    const net = debit - credit
    netByAccount[account] = net
    netSum += net
  }
  add("global_net_balance_sum_zero", netsValid && netSum === 0n, `netSum=${netSum.toString()}`)

  const userPaymentNet = netByAccount.user_payment
  const commissionNet = netByAccount.platform_commission
  const receivableNet = netByAccount.merchant_receivable
  const refundNet = netByAccount.refund
  const commissionOutstanding =
    commissionNet === undefined ? undefined : -commissionNet
  const receivableOutstanding =
    receivableNet === undefined ? undefined : -receivableNet
  const unrefundedPayment =
    userPaymentNet === undefined || refundNet === undefined
      ? undefined
      : userPaymentNet + refundNet
  const equationPassed =
    commissionOutstanding !== undefined &&
    receivableOutstanding !== undefined &&
    unrefundedPayment !== undefined &&
    commissionOutstanding + receivableOutstanding === unrefundedPayment
  add(
    "commission_plus_receivable_equals_unrefunded_payment",
    equationPassed,
    `commissionOutstanding=${String(commissionOutstanding)} receivableOutstanding=${String(receivableOutstanding)} unrefundedPayment=${String(unrefundedPayment)}`,
  )

  const signNormsPassed =
    userPaymentNet !== undefined &&
    commissionNet !== undefined &&
    receivableNet !== undefined &&
    refundNet !== undefined &&
    userPaymentNet >= 0n &&
    commissionNet <= 0n &&
    receivableNet <= 0n &&
    refundNet <= 0n
  add("account_sign_norms", signNormsPassed, "user_payment net >= 0; commission/receivable/refund credit-normal net <= 0")

  let ordersSafe = true
  let totalPaid = 0n
  let totalRefunded = 0n
  let totalCommissionOriginal = 0n
  let totalMerchantOriginal = 0n
  let totalCommissionReversed = 0n
  let totalMerchantReversed = 0n

  for (const order of Object.values(ledger.orders)) {
    const orderNumbers = [
      order.amountPaid,
      order.commissionBps,
      order.commissionOriginal,
      order.merchantOriginal,
      order.refunded,
      order.commissionReversed,
      order.merchantReversed,
    ]
    const numbersSafe = orderNumbers.every(Number.isSafeInteger)
    if (!numbersSafe) {
      ordersSafe = false
    }
    const orderDetail = `order=${order.orderId} paid=${order.amountPaid} refunded=${order.refunded} commissionOriginal=${order.commissionOriginal} merchantOriginal=${order.merchantOriginal}`

    add("order_amounts_are_safe_integers", numbersSafe, orderDetail)

    const originalSplit =
      numbersSafe &&
      order.amountPaid > 0 &&
      order.commissionOriginal >= 0 &&
      order.merchantOriginal >= 0 &&
      order.commissionOriginal + order.merchantOriginal === order.amountPaid
    add("order_original_split_equals_paid", originalSplit, orderDetail)

    const refundWithin = numbersSafe && order.refunded >= 0 && order.refunded <= order.amountPaid
    add("order_refund_within_collected", refundWithin, orderDetail)

    const reversalsWithin =
      numbersSafe &&
      order.commissionReversed >= 0 &&
      order.commissionReversed <= order.commissionOriginal &&
      order.merchantReversed >= 0 &&
      order.merchantReversed <= order.merchantOriginal
    add(
      "order_reversals_within_original",
      reversalsWithin,
      `order=${order.orderId} commissionReversed=${order.commissionReversed} merchantReversed=${order.merchantReversed}`,
    )

    const reversalsMatch =
      numbersSafe && order.commissionReversed + order.merchantReversed === order.refunded
    add("order_reversals_equal_refunded", reversalsMatch, orderDetail)

    const rateMatches =
      numbersSafe &&
      order.amountPaid > 0 &&
      order.commissionBps >= 0 &&
      order.commissionBps <= 10_000 &&
      commissionFor(order.amountPaid, order.commissionBps) === order.commissionOriginal
    add("order_commission_matches_rate", rateMatches, orderDetail)

    if (numbersSafe) {
      totalPaid += BigInt(order.amountPaid)
      totalRefunded += BigInt(order.refunded)
      totalCommissionOriginal += BigInt(order.commissionOriginal)
      totalMerchantOriginal += BigInt(order.merchantOriginal)
      totalCommissionReversed += BigInt(order.commissionReversed)
      totalMerchantReversed += BigInt(order.merchantReversed)
    }
  }

  add(
    "ledger_refunds_within_collected",
    ordersSafe && totalRefunded <= totalPaid,
    `totalRefunded=${totalRefunded.toString()} totalPaid=${totalPaid.toString()}`,
  )

  const aggregatesMatch =
    ordersSafe &&
    userPaymentNet !== undefined &&
    commissionNet !== undefined &&
    receivableNet !== undefined &&
    refundNet !== undefined &&
    userPaymentNet === totalPaid &&
    refundNet === -totalRefunded &&
    commissionNet === -(totalCommissionOriginal - totalCommissionReversed) &&
    receivableNet === -(totalMerchantOriginal - totalMerchantReversed)
  add(
    "accounts_match_order_aggregates",
    aggregatesMatch,
    `paid=${totalPaid.toString()} refunded=${totalRefunded.toString()} commissionNet=${String(commissionNet)} receivableNet=${String(receivableNet)}`,
  )

  return checks
}

export function verifyLedger(ledger: Ledger): readonly InvariantViolation[] {
  return checkLedgerInvariants(ledger)
    .filter((check) => !check.passed)
    .map((check) => ({ invariant: check.invariant, detail: check.detail }))
}
