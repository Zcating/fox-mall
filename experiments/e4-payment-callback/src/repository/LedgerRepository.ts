import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import type { SqlError } from "effect/sql"
import type {
  LedgerAccount,
  LedgerDirection,
  LedgerEntryInput,
  LedgerTransactionKind
} from "../domain/ledger.ts"

export interface LedgerTransactionRow {
  readonly id: number
  readonly paymentId: string
  readonly kind: LedgerTransactionKind
  readonly idempotencyKey: string
  readonly amountMinor: number
  readonly occurredAt: number
}

export interface LedgerEntryRow {
  readonly id: number
  readonly transactionId: number
  readonly account: LedgerAccount
  readonly direction: LedgerDirection
  readonly amountMinor: number
}

export interface RecordTransactionInput {
  readonly paymentId: string
  readonly kind: LedgerTransactionKind
  readonly idempotencyKey: string
  readonly amountMinor: number
  readonly entries: ReadonlyArray<LedgerEntryInput>
  readonly occurredAt: number
}

export class LedgerRepository extends Context.Service<
  LedgerRepository,
  {
    readonly recordTransaction: (input: RecordTransactionInput) => Effect.Effect<boolean, SqlError.SqlError>
    readonly listTransactions: (
      paymentId: string
    ) => Effect.Effect<ReadonlyArray<LedgerTransactionRow>, SqlError.SqlError>
    readonly listEntries: (paymentId: string) => Effect.Effect<ReadonlyArray<LedgerEntryRow>, SqlError.SqlError>
  }
>()("e4-payment-callback/LedgerRepository") {}

export const LedgerRepositoryLive = Layer.effect(
  LedgerRepository,
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient

    const recordTransaction = Effect.fnUntraced(function*(input: RecordTransactionInput) {
      const inserted = yield* sql<{ readonly id: number }>`
        INSERT INTO ledger_transactions (
          payment_id, kind, idempotency_key, amount_minor, occurred_at
        ) VALUES (
          ${input.paymentId}, ${input.kind}, ${input.idempotencyKey}, ${input.amountMinor}, ${input.occurredAt}
        )
        ON CONFLICT DO NOTHING
        RETURNING id
      `
      const transactionId = inserted[0]?.id
      if (transactionId === undefined) {
        return false
      }
      for (const entry of input.entries) {
        yield* sql`
          INSERT INTO ledger_entries (transaction_id, account, direction, amount_minor)
          VALUES (${transactionId}, ${entry.account}, ${entry.direction}, ${entry.amountMinor})
        `
      }
      return true
    })

    const listTransactions = Effect.fnUntraced(function*(paymentId: string) {
      return yield* sql<LedgerTransactionRow>`
        SELECT
          id,
          payment_id AS "paymentId",
          kind,
          idempotency_key AS "idempotencyKey",
          amount_minor AS "amountMinor",
          occurred_at AS "occurredAt"
        FROM ledger_transactions
        WHERE payment_id = ${paymentId}
        ORDER BY id ASC
      `
    })

    const listEntries = Effect.fnUntraced(function*(paymentId: string) {
      return yield* sql<LedgerEntryRow>`
        SELECT
          e.id,
          e.transaction_id AS "transactionId",
          e.account,
          e.direction,
          e.amount_minor AS "amountMinor"
        FROM ledger_entries e
        INNER JOIN ledger_transactions t ON t.id = e.transaction_id
        WHERE t.payment_id = ${paymentId}
        ORDER BY e.id ASC
      `
    })

    return LedgerRepository.of({ recordTransaction, listTransactions, listEntries })
  })
)
