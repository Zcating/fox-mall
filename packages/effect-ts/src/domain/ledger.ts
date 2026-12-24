import { Schema } from "effect"

export const LedgerAccount = Schema.Literals([
  "user_payment",
  "platform_commission",
  "merchant_receivable",
  "merchant_balance",
  "merchant_payout",
  "refund"
])
export type LedgerAccount = typeof LedgerAccount.Type

export const LedgerDirection = Schema.Literals(["debit", "credit"])
export type LedgerDirection = typeof LedgerDirection.Type

export const LedgerTransactionKind = Schema.Literals([
  "payment",
  "refund",
  "settlement",
  "withdrawal"
])
export type LedgerTransactionKind = typeof LedgerTransactionKind.Type

export const LedgerTransaction = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  kind: LedgerTransactionKind,
  orderId: Schema.String,
  paymentId: Schema.String,
  refundId: Schema.NullOr(Schema.String),
  amountCents: Schema.Int,
  idempotencyKey: Schema.String,
  createdAtMs: Schema.Number
})
export type LedgerTransaction = typeof LedgerTransaction.Type

export const LedgerEntry = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  transactionId: Schema.String,
  account: LedgerAccount,
  direction: LedgerDirection,
  amountCents: Schema.Int,
  createdAtMs: Schema.Number
})
export type LedgerEntry = typeof LedgerEntry.Type

export interface LedgerEntryDraft {
  readonly account: LedgerAccount
  readonly direction: LedgerDirection
  readonly amountCents: number
}

export interface PaymentSplit {
  readonly commissionCents: number
  readonly receivableCents: number
  readonly entries: ReadonlyArray<LedgerEntryDraft>
}

export interface RefundReversalInput {
  readonly paidCents: number
  readonly commissionCents: number
  readonly refundedCents: number
  readonly refundedCommissionCents: number
  readonly refundedReceivableCents: number
  readonly refundAmountCents: number
}

export interface RefundReversal {
  readonly refundCents: number
  readonly commissionReversalCents: number
  readonly receivableReversalCents: number
  readonly entries: ReadonlyArray<LedgerEntryDraft>
}

export const isPositiveAmount = (value: number): boolean =>
  Number.isSafeInteger(value) && value > 0

export const isValidCommissionBps = (value: number): boolean =>
  Number.isInteger(value) && value >= 0 && value <= 10000

export const paymentEntries = (
  amountCents: number,
  commissionBps: number
): PaymentSplit | undefined => {
  if (!isPositiveAmount(amountCents) || !isValidCommissionBps(commissionBps)) return undefined
  const commissionCents = Number(
    (BigInt(amountCents) * BigInt(commissionBps)) / BigInt(10000)
  )
  const receivableCents = amountCents - commissionCents
  const entries: Array<LedgerEntryDraft> = [
    { account: "user_payment", direction: "debit", amountCents }
  ]
  if (receivableCents > 0) {
    entries.push({ account: "merchant_receivable", direction: "credit", amountCents: receivableCents })
  }
  if (commissionCents > 0) {
    entries.push({ account: "platform_commission", direction: "credit", amountCents: commissionCents })
  }
  return { commissionCents, receivableCents, entries }
}

export const refundReversal = (input: RefundReversalInput): RefundReversal | undefined => {
  if (!isPositiveAmount(input.refundAmountCents)) return undefined
  if (!Number.isSafeInteger(input.paidCents) || input.paidCents <= 0) return undefined
  if (!Number.isSafeInteger(input.commissionCents) || input.commissionCents < 0) return undefined
  if (input.commissionCents > input.paidCents) return undefined
  const receivableOriginal = input.paidCents - input.commissionCents
  if (
    input.refundedCents < 0 ||
    input.refundAmountCents > input.paidCents - input.refundedCents
  ) {
    return undefined
  }
  if (
    input.refundedCommissionCents < 0 ||
    input.refundedReceivableCents < 0 ||
    input.refundedCommissionCents + input.refundedReceivableCents !== input.refundedCents
  ) {
    return undefined
  }
  const cumulativeRefunded = input.refundedCents + input.refundAmountCents
  const targetCommission = Number(
    (BigInt(input.commissionCents) * BigInt(cumulativeRefunded)) / BigInt(input.paidCents)
  )
  const targetReceivable = cumulativeRefunded - targetCommission
  const commissionReversalCents = targetCommission - input.refundedCommissionCents
  const receivableReversalCents = targetReceivable - input.refundedReceivableCents
  if (commissionReversalCents < 0 || receivableReversalCents < 0) return undefined
  if (commissionReversalCents > input.commissionCents - input.refundedCommissionCents) return undefined
  if (receivableReversalCents > receivableOriginal - input.refundedReceivableCents) return undefined
  const entries: Array<LedgerEntryDraft> = []
  if (commissionReversalCents > 0) {
    entries.push({
      account: "platform_commission",
      direction: "debit",
      amountCents: commissionReversalCents
    })
  }
  if (receivableReversalCents > 0) {
    entries.push({
      account: "merchant_receivable",
      direction: "debit",
      amountCents: receivableReversalCents
    })
  }
  entries.push({
    account: "refund",
    direction: "credit",
    amountCents: input.refundAmountCents
  })
  return {
    refundCents: input.refundAmountCents,
    commissionReversalCents,
    receivableReversalCents,
    entries
  }
}

export const entriesBalanced = (entries: ReadonlyArray<LedgerEntryDraft>): boolean => {
  if (entries.length < 2) return false
  let debit = 0
  let credit = 0
  for (const entry of entries) {
    if (!isPositiveAmount(entry.amountCents)) return false
    if (entry.direction === "debit") debit += entry.amountCents
    else credit += entry.amountCents
  }
  return debit === credit && debit > 0
}

export interface LedgerBalances {
  readonly userPayment: number
  readonly platformCommission: number
  readonly merchantReceivable: number
  readonly merchantBalance: number
  readonly merchantPayout: number
  readonly refund: number
}

export const balancesFromEntries = (
  entries: ReadonlyArray<Pick<LedgerEntry, "account" | "direction" | "amountCents">>
): LedgerBalances => {
  let userPayment = 0
  let platformCommission = 0
  let merchantReceivable = 0
  let merchantBalance = 0
  let merchantPayout = 0
  let refund = 0
  for (const entry of entries) {
    const signed = entry.direction === "debit" ? entry.amountCents : -entry.amountCents
    switch (entry.account) {
      case "user_payment":
        userPayment += signed
        break
      case "platform_commission":
        platformCommission += signed
        break
      case "merchant_receivable":
        merchantReceivable += signed
        break
      case "merchant_balance":
        merchantBalance += signed
        break
      case "merchant_payout":
        merchantPayout += signed
        break
      case "refund":
        refund += signed
        break
    }
  }
  return { userPayment, platformCommission, merchantReceivable, merchantBalance, merchantPayout, refund }
}

export const settlementPosting = (amountCents: number): ReadonlyArray<LedgerEntryDraft> | undefined => {
  if (!isPositiveAmount(amountCents)) return undefined
  return [
    { account: "merchant_receivable", direction: "debit", amountCents },
    { account: "merchant_balance", direction: "credit", amountCents }
  ]
}

export const withdrawalPosting = (amountCents: number): ReadonlyArray<LedgerEntryDraft> | undefined => {
  if (!isPositiveAmount(amountCents)) return undefined
  return [
    { account: "merchant_balance", direction: "debit", amountCents },
    { account: "merchant_payout", direction: "credit", amountCents }
  ]
}

export const creditBalance = (signedBalance: number): number => -signedBalance

export const ledgerInvariantsHold = (entries: ReadonlyArray<Pick<LedgerEntry, "account" | "direction" | "amountCents">>): boolean => {
  const balances = balancesFromEntries(entries)
  if (balances.userPayment < 0 || balances.refund > 0) return false
  if (balances.platformCommission > 0 || balances.merchantBalance > 0 || balances.merchantPayout > 0) {
    return false
  }
  if (
    balances.userPayment +
      balances.platformCommission +
      balances.merchantReceivable +
      balances.merchantBalance +
      balances.merchantPayout +
      balances.refund !==
    0
  ) {
    return false
  }
  let debit = 0
  let credit = 0
  for (const entry of entries) {
    if (!Number.isSafeInteger(entry.amountCents) || entry.amountCents <= 0) return false
    if (entry.direction === "debit") debit += entry.amountCents
    else credit += entry.amountCents
  }
  return debit === credit
}
