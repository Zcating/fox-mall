import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import type { SqlError } from "effect/sql"
import type { PaymentEventType, PaymentRow, PaymentStatus } from "../domain/payment.ts"

export type CallbackApplyState = "buffered" | "applied" | "stale"

export interface CallbackRow {
  readonly eventId: string
  readonly idempotencyKey: string
  readonly paymentId: string
  readonly eventType: PaymentEventType
  readonly amountMinor: number
  readonly payloadHash: string
  readonly applyState: CallbackApplyState
  readonly receivedAt: number
  readonly settledAt: number | null
}

export interface StateTransitionRow {
  readonly fromStatus: PaymentStatus
  readonly toStatus: PaymentStatus
  readonly triggerEventId: string
  readonly appliedAt: number
}

export interface CreatePaymentRow {
  readonly paymentId: string
  readonly orderId: string
  readonly merchantId: string
  readonly amountMinor: number
  readonly commissionMinor: number
  readonly currency: string
  readonly now: number
}

export interface InsertCallbackRow {
  readonly eventId: string
  readonly idempotencyKey: string
  readonly paymentId: string
  readonly eventType: PaymentEventType
  readonly amountMinor: number
  readonly payloadHash: string
  readonly applyState: CallbackApplyState
  readonly receivedAt: number
  readonly settledAt: number | null
}

export class PaymentRepository extends Context.Service<
  PaymentRepository,
  {
    readonly withTransaction: <A, E, R>(
      effect: Effect.Effect<A, E, R>
    ) => Effect.Effect<A, E | SqlError.SqlError, R>
    readonly createPayment: (row: CreatePaymentRow) => Effect.Effect<void, SqlError.SqlError>
    readonly findPayment: (paymentId: string) => Effect.Effect<
      PaymentRow | undefined,
      SqlError.SqlError
    >
    readonly findPaymentForUpdate: (paymentId: string) => Effect.Effect<
      PaymentRow | undefined,
      SqlError.SqlError
    >
    readonly findCallback: (eventId: string) => Effect.Effect<CallbackRow | undefined, SqlError.SqlError>
    readonly findCallbackByIdempotencyKey: (
      idempotencyKey: string
    ) => Effect.Effect<CallbackRow | undefined, SqlError.SqlError>
    readonly findBufferedCallback: (
      paymentId: string,
      eventType: PaymentEventType
    ) => Effect.Effect<CallbackRow | undefined, SqlError.SqlError>
    readonly insertCallback: (row: InsertCallbackRow) => Effect.Effect<boolean, SqlError.SqlError>
    readonly markCallbackApplied: (eventId: string, now: number) => Effect.Effect<void, SqlError.SqlError>
    readonly transitionPayment: (input: {
      readonly paymentId: string
      readonly from: PaymentStatus
      readonly to: PaymentStatus
      readonly triggerEventId: string
      readonly now: number
    }) => Effect.Effect<boolean, SqlError.SqlError>
    readonly listCallbacks: (paymentId: string) => Effect.Effect<ReadonlyArray<CallbackRow>, SqlError.SqlError>
    readonly listTransitions: (
      paymentId: string
    ) => Effect.Effect<ReadonlyArray<StateTransitionRow>, SqlError.SqlError>
  }
>()("e4-payment-callback/PaymentRepository") {}

const paymentFields = `
  payment_id AS "paymentId",
  order_id AS "orderId",
  merchant_id AS "merchantId",
  amount_minor AS "amountMinor",
  commission_minor AS "commissionMinor",
  currency,
  status,
  created_at AS "createdAt",
  updated_at AS "updatedAt"
`

const callbackFields = `
  event_id AS "eventId",
  idempotency_key AS "idempotencyKey",
  payment_id AS "paymentId",
  event_type AS "eventType",
  amount_minor AS "amountMinor",
  payload_hash AS "payloadHash",
  apply_state AS "applyState",
  received_at AS "receivedAt",
  settled_at AS "settledAt"
`

export const PaymentRepositoryLive = Layer.effect(
  PaymentRepository,
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient

    const findPayment = Effect.fnUntraced(function*(paymentId: string) {
      const rows = yield* sql<PaymentRow>`
        SELECT ${sql.unsafe(paymentFields)} FROM payments WHERE payment_id = ${paymentId}
      `
      return rows[0]
    })

    const findPaymentForUpdate = Effect.fnUntraced(function*(paymentId: string) {
      const rows = yield* sql<PaymentRow>`
        SELECT ${sql.unsafe(paymentFields)} FROM payments WHERE payment_id = ${paymentId} FOR UPDATE
      `
      return rows[0]
    })

    const findCallback = Effect.fnUntraced(function*(eventId: string) {
      const rows = yield* sql<CallbackRow>`
        SELECT ${sql.unsafe(callbackFields)} FROM payment_callbacks WHERE event_id = ${eventId}
      `
      return rows[0]
    })

    const findCallbackByIdempotencyKey = Effect.fnUntraced(function*(idempotencyKey: string) {
      const rows = yield* sql<CallbackRow>`
        SELECT ${sql.unsafe(callbackFields)} FROM payment_callbacks WHERE idempotency_key = ${idempotencyKey}
      `
      return rows[0]
    })

    const findBufferedCallback = Effect.fnUntraced(function*(paymentId: string, eventType: PaymentEventType) {
      const rows = yield* sql<CallbackRow>`
        SELECT ${sql.unsafe(callbackFields)}
        FROM payment_callbacks
        WHERE payment_id = ${paymentId} AND event_type = ${eventType} AND apply_state = 'buffered'
        ORDER BY seq ASC
        LIMIT 1
      `
      return rows[0]
    })

    const createPayment = Effect.fnUntraced(function*(row: CreatePaymentRow) {
      yield* sql`
        INSERT INTO payments (
          payment_id, order_id, merchant_id, amount_minor, commission_minor,
          currency, status, created_at, updated_at
        ) VALUES (
          ${row.paymentId}, ${row.orderId}, ${row.merchantId}, ${row.amountMinor}, ${row.commissionMinor},
          ${row.currency}, 'initiated', ${row.now}, ${row.now}
        )
      `
    })

    const insertCallback = Effect.fnUntraced(function*(row: InsertCallbackRow) {
      const inserted = yield* sql<{ readonly eventId: string }>`
        INSERT INTO payment_callbacks (
          event_id, idempotency_key, payment_id, event_type, amount_minor,
          payload_hash, apply_state, received_at, settled_at
        ) VALUES (
          ${row.eventId}, ${row.idempotencyKey}, ${row.paymentId}, ${row.eventType}, ${row.amountMinor},
          ${row.payloadHash}, ${row.applyState}, ${row.receivedAt}, ${row.settledAt}
        )
        ON CONFLICT DO NOTHING
        RETURNING event_id AS "eventId"
      `
      return inserted.length > 0
    })

    const markCallbackApplied = Effect.fnUntraced(function*(eventId: string, now: number) {
      yield* sql`
        UPDATE payment_callbacks
        SET apply_state = 'applied', settled_at = ${now}
        WHERE event_id = ${eventId}
      `
    })

    const transitionPayment = Effect.fnUntraced(function*(input: {
      readonly paymentId: string
      readonly from: PaymentStatus
      readonly to: PaymentStatus
      readonly triggerEventId: string
      readonly now: number
    }) {
      const updated = yield* sql<{ readonly paymentId: string }>`
        UPDATE payments
        SET status = ${input.to}, updated_at = ${input.now}
        WHERE payment_id = ${input.paymentId} AND status = ${input.from}
        RETURNING payment_id AS "paymentId"
      `
      if (updated.length === 0) {
        return false
      }
      yield* sql`
        INSERT INTO payment_state_transitions (
          payment_id, from_status, to_status, trigger_event_id, applied_at
        ) VALUES (
          ${input.paymentId}, ${input.from}, ${input.to}, ${input.triggerEventId}, ${input.now}
        )
      `
      return true
    })

    const listCallbacks = Effect.fnUntraced(function*(paymentId: string) {
      return yield* sql<CallbackRow>`
        SELECT ${sql.unsafe(callbackFields)}
        FROM payment_callbacks
        WHERE payment_id = ${paymentId}
        ORDER BY seq ASC
      `
    })

    const listTransitions = Effect.fnUntraced(function*(paymentId: string) {
      return yield* sql<StateTransitionRow>`
        SELECT
          from_status AS "fromStatus",
          to_status AS "toStatus",
          trigger_event_id AS "triggerEventId",
          applied_at AS "appliedAt"
        FROM payment_state_transitions
        WHERE payment_id = ${paymentId}
        ORDER BY id ASC
      `
    })

    return PaymentRepository.of({
      withTransaction: (effect) => sql.withTransaction(effect),
      createPayment,
      findPayment,
      findPaymentForUpdate,
      findCallback,
      findCallbackByIdempotencyKey,
      findBufferedCallback,
      insertCallback,
      markCallbackApplied,
      transitionPayment,
      listCallbacks,
      listTransitions
    })
  })
)
