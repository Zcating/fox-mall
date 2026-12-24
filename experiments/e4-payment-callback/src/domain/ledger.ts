import { Schema } from "effect"

export const LedgerAccount = Schema.Literals(["user_payment", "merchant_receivable", "platform_commission"])
export type LedgerAccount = typeof LedgerAccount.Type

export const LedgerDirection = Schema.Literals(["debit", "credit"])
export type LedgerDirection = typeof LedgerDirection.Type

export const LedgerTransactionKind = Schema.Literals(["capture", "refund"])
export type LedgerTransactionKind = typeof LedgerTransactionKind.Type

export interface LedgerEntryInput {
  readonly account: LedgerAccount
  readonly direction: LedgerDirection
  readonly amountMinor: number
}

export const ledgerEntriesFor = (
  kind: LedgerTransactionKind,
  amountMinor: number,
  commissionMinor: number
): ReadonlyArray<LedgerEntryInput> => {
  const merchantMinor = amountMinor - commissionMinor
  if (kind === "capture") {
    const entries: ReadonlyArray<LedgerEntryInput> = [
      { account: "user_payment", direction: "debit", amountMinor },
      { account: "merchant_receivable", direction: "credit", amountMinor: merchantMinor },
      { account: "platform_commission", direction: "credit", amountMinor: commissionMinor }
    ]
    return entries.filter((entry) => entry.amountMinor > 0)
  }
  const entries: ReadonlyArray<LedgerEntryInput> = [
    { account: "merchant_receivable", direction: "debit", amountMinor: merchantMinor },
    { account: "platform_commission", direction: "debit", amountMinor: commissionMinor },
    { account: "user_payment", direction: "credit", amountMinor }
  ]
  return entries.filter((entry) => entry.amountMinor > 0)
}

export const debitTotal = (entries: ReadonlyArray<LedgerEntryInput>): number =>
  entries.filter((entry) => entry.direction === "debit").reduce((sum, entry) => sum + entry.amountMinor, 0)

export const creditTotal = (entries: ReadonlyArray<LedgerEntryInput>): number =>
  entries.filter((entry) => entry.direction === "credit").reduce((sum, entry) => sum + entry.amountMinor, 0)

export const isBalanced = (entries: ReadonlyArray<LedgerEntryInput>): boolean =>
  debitTotal(entries) === creditTotal(entries)
