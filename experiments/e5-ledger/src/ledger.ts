export const ACCOUNTS = [
  "user_payment",
  "platform_commission",
  "merchant_receivable",
  "refund",
] as const

export type Account = (typeof ACCOUNTS)[number]

export type Direction = "debit" | "credit"

export type Entry = {
  readonly account: Account
  readonly direction: Direction
  readonly amount: number
}

export type TransactionKind = "payment" | "refund" | "refund_timeout"

export type Transaction = {
  readonly id: number
  readonly orderId: string
  readonly kind: TransactionKind
  readonly entries: readonly Entry[]
}

export type AccountBalance = {
  readonly debit: number
  readonly credit: number
}

export type LedgerConfig = {
  readonly commissionBps: number
}

export type OrderLedgerState = {
  readonly orderId: string
  readonly amountPaid: number
  readonly commissionBps: number
  readonly commissionOriginal: number
  readonly merchantOriginal: number
  readonly refunded: number
  readonly commissionReversed: number
  readonly merchantReversed: number
}

export type Ledger = {
  readonly config: LedgerConfig
  readonly balances: Readonly<Record<Account, AccountBalance>>
  readonly orders: Readonly<Record<string, OrderLedgerState>>
  readonly transactions: readonly Transaction[]
}

export type RefundRequest =
  | { readonly mode: "partial"; readonly amount: number }
  | { readonly mode: "full" }
  | { readonly mode: "timeout" }

export type LedgerError =
  | { readonly _tag: "InvalidCommissionBps"; readonly commissionBps: number }
  | { readonly _tag: "InvalidOrderId"; readonly orderId: string }
  | { readonly _tag: "InvalidAmount"; readonly field: "payment" | "refund"; readonly amount: number }
  | { readonly _tag: "OrderAlreadyExists"; readonly orderId: string }
  | { readonly _tag: "OrderNotFound"; readonly orderId: string }
  | { readonly _tag: "NothingToRefund"; readonly orderId: string }
  | { readonly _tag: "RefundExceedsRefundable"; readonly orderId: string; readonly requested: number; readonly refundable: number }
  | { readonly _tag: "TooFewEntries"; readonly count: number }
  | { readonly _tag: "InvalidEntry"; readonly index: number; readonly reason: string }
  | { readonly _tag: "UnbalancedTransaction"; readonly kind: TransactionKind; readonly debitTotal: bigint; readonly creditTotal: bigint }
  | { readonly _tag: "BalanceOverflow"; readonly account: Account; readonly direction: Direction }
  | { readonly _tag: "OrderInvariantViolation"; readonly detail: string }

export type Result<A, E> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly error: E }

const MAX_COMMISSION_BPS = 10_000

function ok<A>(value: A): Result<A, never> {
  return { ok: true, value }
}

function fail<E>(error: E): Result<never, E> {
  return { ok: false, error }
}

export function isSafePositiveInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0
}

export function isAccount(value: string): value is Account {
  switch (value) {
    case "user_payment":
    case "platform_commission":
    case "merchant_receivable":
    case "refund":
      return true
    default:
      return false
  }
}

export function isDirection(value: string): value is Direction {
  return value === "debit" || value === "credit"
}

export function commissionFor(amount: number, commissionBps: number): number {
  return Number((BigInt(amount) * BigInt(commissionBps)) / 10_000n)
}

export function proportionalFloor(total: number, numerator: number, denominator: number): number {
  return Number((BigInt(total) * BigInt(numerator)) / BigInt(denominator))
}

function emptyBalances(): Record<Account, AccountBalance> {
  return {
    user_payment: { debit: 0, credit: 0 },
    platform_commission: { debit: 0, credit: 0 },
    merchant_receivable: { debit: 0, credit: 0 },
    refund: { debit: 0, credit: 0 },
  }
}

export function createLedger(config: LedgerConfig): Result<Ledger, LedgerError> {
  const { commissionBps } = config
  if (!Number.isSafeInteger(commissionBps) || commissionBps < 0 || commissionBps > MAX_COMMISSION_BPS) {
    return fail({ _tag: "InvalidCommissionBps", commissionBps })
  }
  return ok({
    config: { commissionBps },
    balances: emptyBalances(),
    orders: {},
    transactions: [],
  })
}

function postTransaction(
  ledger: Ledger,
  orderId: string,
  kind: TransactionKind,
  entries: readonly Entry[],
): Result<Ledger, LedgerError> {
  if (entries.length < 2) {
    return fail({ _tag: "TooFewEntries", count: entries.length })
  }

  const nextBalances: Record<Account, AccountBalance> = {
    user_payment: { ...ledger.balances.user_payment },
    platform_commission: { ...ledger.balances.platform_commission },
    merchant_receivable: { ...ledger.balances.merchant_receivable },
    refund: { ...ledger.balances.refund },
  }

  let debitTotal = 0n
  let creditTotal = 0n

  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index]
    if (entry === undefined) {
      return fail({ _tag: "InvalidEntry", index, reason: "missing" })
    }
    if (!isAccount(entry.account)) {
      return fail({ _tag: "InvalidEntry", index, reason: "account" })
    }
    if (!isDirection(entry.direction)) {
      return fail({ _tag: "InvalidEntry", index, reason: "direction" })
    }
    if (!isSafePositiveInteger(entry.amount)) {
      return fail({ _tag: "InvalidEntry", index, reason: "amount" })
    }

    if (entry.direction === "debit") {
      debitTotal += BigInt(entry.amount)
    } else {
      creditTotal += BigInt(entry.amount)
    }

    const current = nextBalances[entry.account]
    const updated: AccountBalance =
      entry.direction === "debit"
        ? { debit: current.debit + entry.amount, credit: current.credit }
        : { debit: current.debit, credit: current.credit + entry.amount }

    if (!Number.isSafeInteger(updated.debit) || !Number.isSafeInteger(updated.credit)) {
      return fail({ _tag: "BalanceOverflow", account: entry.account, direction: entry.direction })
    }
    nextBalances[entry.account] = updated
  }

  if (debitTotal !== creditTotal) {
    return fail({ _tag: "UnbalancedTransaction", kind, debitTotal, creditTotal })
  }

  const transaction: Transaction = {
    id: ledger.transactions.length + 1,
    orderId,
    kind,
    entries: [...entries],
  }

  return ok({
    ...ledger,
    balances: nextBalances,
    transactions: [...ledger.transactions, transaction],
  })
}

export function postPayment(ledger: Ledger, orderId: string, amount: number): Result<Ledger, LedgerError> {
  if (orderId.trim().length === 0) {
    return fail({ _tag: "InvalidOrderId", orderId })
  }
  if (!isSafePositiveInteger(amount)) {
    return fail({ _tag: "InvalidAmount", field: "payment", amount })
  }
  if (ledger.orders[orderId] !== undefined) {
    return fail({ _tag: "OrderAlreadyExists", orderId })
  }

  const commissionOriginal = commissionFor(amount, ledger.config.commissionBps)
  const merchantOriginal = amount - commissionOriginal

  const entries: Entry[] = [{ account: "user_payment", direction: "debit", amount }]
  if (commissionOriginal > 0) {
    entries.push({ account: "platform_commission", direction: "credit", amount: commissionOriginal })
  }
  if (merchantOriginal > 0) {
    entries.push({ account: "merchant_receivable", direction: "credit", amount: merchantOriginal })
  }

  const posted = postTransaction(ledger, orderId, "payment", entries)
  if (!posted.ok) {
    return posted
  }

  const order: OrderLedgerState = {
    orderId,
    amountPaid: amount,
    commissionBps: ledger.config.commissionBps,
    commissionOriginal,
    merchantOriginal,
    refunded: 0,
    commissionReversed: 0,
    merchantReversed: 0,
  }

  return ok({
    ...posted.value,
    orders: { ...posted.value.orders, [orderId]: order },
  })
}

function resolveRefundAmount(
  orderId: string,
  remaining: number,
  request: RefundRequest,
): Result<number, LedgerError> {
  switch (request.mode) {
    case "partial": {
      if (!isSafePositiveInteger(request.amount)) {
        return fail({ _tag: "InvalidAmount", field: "refund", amount: request.amount })
      }
      if (request.amount > remaining) {
        return fail({
          _tag: "RefundExceedsRefundable",
          orderId,
          requested: request.amount,
          refundable: remaining,
        })
      }
      return ok(request.amount)
    }
    case "full":
    case "timeout":
      return ok(remaining)
  }
}

export function postRefund(ledger: Ledger, orderId: string, request: RefundRequest): Result<Ledger, LedgerError> {
  const order = ledger.orders[orderId]
  if (order === undefined) {
    return fail({ _tag: "OrderNotFound", orderId })
  }

  const remaining = order.amountPaid - order.refunded
  if (remaining <= 0) {
    return fail({ _tag: "NothingToRefund", orderId })
  }

  const resolved = resolveRefundAmount(orderId, remaining, request)
  if (!resolved.ok) {
    return resolved
  }
  const refundAmount = resolved.value

  const cumulativeCommissionReversal = proportionalFloor(
    order.refunded + refundAmount,
    order.commissionOriginal,
    order.amountPaid,
  )
  const commissionReversal = cumulativeCommissionReversal - order.commissionReversed
  const merchantReversal = refundAmount - commissionReversal

  if (commissionReversal < 0 || commissionReversal > order.commissionOriginal - order.commissionReversed) {
    return fail({ _tag: "OrderInvariantViolation", detail: "commission reversal out of range" })
  }
  if (merchantReversal < 0 || merchantReversal > order.merchantOriginal - order.merchantReversed) {
    return fail({ _tag: "OrderInvariantViolation", detail: "merchant reversal out of range" })
  }

  const entries: Entry[] = []
  if (commissionReversal > 0) {
    entries.push({ account: "platform_commission", direction: "debit", amount: commissionReversal })
  }
  if (merchantReversal > 0) {
    entries.push({ account: "merchant_receivable", direction: "debit", amount: merchantReversal })
  }
  entries.push({ account: "refund", direction: "credit", amount: refundAmount })

  const kind: TransactionKind = request.mode === "timeout" ? "refund_timeout" : "refund"
  const posted = postTransaction(ledger, orderId, kind, entries)
  if (!posted.ok) {
    return posted
  }

  const updatedOrder: OrderLedgerState = {
    ...order,
    refunded: order.refunded + refundAmount,
    commissionReversed: order.commissionReversed + commissionReversal,
    merchantReversed: order.merchantReversed + merchantReversal,
  }

  return ok({
    ...posted.value,
    orders: { ...posted.value.orders, [orderId]: updatedOrder },
  })
}

export function netBalance(balance: AccountBalance): number {
  return balance.debit - balance.credit
}

export function accountNet(ledger: Ledger, account: Account): number {
  return netBalance(ledger.balances[account])
}
