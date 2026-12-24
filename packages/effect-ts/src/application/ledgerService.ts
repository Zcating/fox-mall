import { randomUUID } from "node:crypto"
import { Clock, Context, Effect, Layer } from "effect"
import { ValidationError, type AppError } from "../domain/errors.ts"
import {
  type LedgerBalances,
  type LedgerEntry,
  type LedgerEntryDraft,
  type LedgerTransaction,
  type LedgerTransactionKind,
  balancesFromEntries,
  entriesBalanced
} from "../domain/ledger.ts"
import { LedgerRepo } from "./ports.ts"

export interface PostLedgerInput {
  readonly tenantId: string
  readonly kind: LedgerTransactionKind
  readonly orderId: string
  readonly paymentId: string
  readonly refundId: string | null
  readonly amountCents: number
  readonly idempotencyKey: string
  readonly entries: ReadonlyArray<LedgerEntryDraft>
}

export class LedgerService extends Context.Service<
  LedgerService,
  {
    post(input: PostLedgerInput): Effect.Effect<{ readonly transaction: LedgerTransaction; readonly entries: ReadonlyArray<LedgerEntry>; readonly created: boolean }, AppError>
    balances(tenantId: string): Effect.Effect<LedgerBalances, AppError>
  }
>()("effect-ts/application/LedgerService") {}

export const LedgerServiceLive = Layer.effect(
  LedgerService,
  Effect.gen(function*() {
    const repo = yield* LedgerRepo

    const post = Effect.fn("Ledger.post")(function*(input: PostLedgerInput) {
      if (!entriesBalanced(input.entries) || input.amountCents <= 0) {
        return yield* new ValidationError({ message: "ledger entries must balance and amount must be positive" })
      }
      const existing = yield* repo.findTransactionByIdempotency(input.tenantId, input.idempotencyKey)
      if (existing !== undefined) {
        const existingEntries = yield* repo.listEntries(input.tenantId, existing.id)
        return { transaction: existing, entries: existingEntries, created: false }
      }
      const nowMs = yield* Clock.currentTimeMillis
      const transactionId = randomUUID()
      const transaction: LedgerTransaction = {
        id: transactionId,
        tenantId: input.tenantId,
        kind: input.kind,
        orderId: input.orderId,
        paymentId: input.paymentId,
        refundId: input.refundId,
        amountCents: input.amountCents,
        idempotencyKey: input.idempotencyKey,
        createdAtMs: nowMs
      }
      const entries: ReadonlyArray<LedgerEntry> = input.entries.map((entry) => ({
        id: randomUUID(),
        tenantId: input.tenantId,
        transactionId,
        account: entry.account,
        direction: entry.direction,
        amountCents: entry.amountCents,
        createdAtMs: nowMs
      }))
      yield* repo.insertTransaction(transaction)
      yield* repo.insertEntries(entries)
      return { transaction, entries, created: true }
    })

    const balances = Effect.fn("Ledger.balances")(function*(tenantId: string) {
      const entries = yield* repo.listEntries(tenantId, undefined)
      return balancesFromEntries(entries)
    })

    return LedgerService.of({ post, balances })
  })
)
