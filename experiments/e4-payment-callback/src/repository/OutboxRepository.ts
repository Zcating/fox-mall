import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import type { SqlError } from "effect/sql"

export type DeliveryResult = "delivered" | "duplicate_ignored" | "failed"

export interface OutboxRow {
  readonly id: number
  readonly eventKey: string
  readonly topic: string
  readonly aggregateId: string
  readonly payload: string
  readonly createdAt: number
  readonly availableAt: number
  readonly attempts: number
  readonly status: "pending" | "delivered"
  readonly deliveredAt: number | null
  readonly lastError: string | null
}

export interface DeliveryAttemptRow {
  readonly id: number
  readonly outboxId: number
  readonly attemptNo: number
  readonly attemptedAt: number
  readonly result: DeliveryResult
  readonly error: string | null
}

export interface ShipmentRow {
  readonly shipmentId: string
  readonly paymentId: string
  readonly orderId: string
  readonly outboxId: number
  readonly createdAt: number
}

export class OutboxRepository extends Context.Service<
  OutboxRepository,
  {
    readonly insertOutbox: (input: {
      readonly eventKey: string
      readonly topic: string
      readonly aggregateId: string
      readonly payload: string
      readonly now: number
      readonly availableAt: number
    }) => Effect.Effect<boolean, SqlError.SqlError>
    readonly listDue: (now: number) => Effect.Effect<ReadonlyArray<OutboxRow>, SqlError.SqlError>
    readonly listOutbox: (aggregateId: string) => Effect.Effect<ReadonlyArray<OutboxRow>, SqlError.SqlError>
    readonly markDelivered: (id: number, now: number) => Effect.Effect<void, SqlError.SqlError>
    readonly markFailed: (
      id: number,
      nextAvailableAt: number,
      error: string
    ) => Effect.Effect<void, SqlError.SqlError>
    readonly recordAttempt: (input: {
      readonly outboxId: number
      readonly attemptNo: number
      readonly attemptedAt: number
      readonly result: DeliveryResult
      readonly error: string | null
    }) => Effect.Effect<void, SqlError.SqlError>
    readonly listAttempts: (outboxId: number) => Effect.Effect<ReadonlyArray<DeliveryAttemptRow>, SqlError.SqlError>
    readonly createShipmentIfAbsent: (input: {
      readonly shipmentId: string
      readonly paymentId: string
      readonly orderId: string
      readonly outboxId: number
      readonly now: number
    }) => Effect.Effect<"created" | "existing", SqlError.SqlError>
    readonly listShipments: (paymentId: string) => Effect.Effect<ReadonlyArray<ShipmentRow>, SqlError.SqlError>
  }
>()("e4-payment-callback/OutboxRepository") {}

const outboxFields = `
  id,
  event_key AS "eventKey",
  topic,
  aggregate_id AS "aggregateId",
  payload,
  created_at AS "createdAt",
  available_at AS "availableAt",
  attempts,
  status,
  delivered_at AS "deliveredAt",
  last_error AS "lastError"
`

const attemptFields = `
  id,
  outbox_id AS "outboxId",
  attempt_no AS "attemptNo",
  attempted_at AS "attemptedAt",
  result,
  error
`

const shipmentFields = `
  shipment_id AS "shipmentId",
  payment_id AS "paymentId",
  order_id AS "orderId",
  outbox_id AS "outboxId",
  created_at AS "createdAt"
`

export const OutboxRepositoryLive = Layer.effect(
  OutboxRepository,
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient

    const insertOutbox = Effect.fnUntraced(function*(input: {
      readonly eventKey: string
      readonly topic: string
      readonly aggregateId: string
      readonly payload: string
      readonly now: number
      readonly availableAt: number
    }) {
      const inserted = yield* sql<{ readonly id: number }>`
        INSERT INTO outbox_events (
          event_key, topic, aggregate_id, payload, created_at, available_at, attempts, status
        ) VALUES (
          ${input.eventKey}, ${input.topic}, ${input.aggregateId}, ${input.payload},
          ${input.now}, ${input.availableAt}, 0, 'pending'
        )
        ON CONFLICT (event_key) DO NOTHING
        RETURNING id
      `
      return inserted.length > 0
    })

    const listDue = Effect.fnUntraced(function*(now: number) {
      return yield* sql<OutboxRow>`
        SELECT ${sql.unsafe(outboxFields)}
        FROM outbox_events
        WHERE status = 'pending' AND available_at <= ${now}
        ORDER BY id ASC
      `
    })

    const listOutbox = Effect.fnUntraced(function*(aggregateId: string) {
      return yield* sql<OutboxRow>`
        SELECT ${sql.unsafe(outboxFields)}
        FROM outbox_events
        WHERE aggregate_id = ${aggregateId}
        ORDER BY id ASC
      `
    })

    const markDelivered = Effect.fnUntraced(function*(id: number, now: number) {
      yield* sql`
        UPDATE outbox_events
        SET status = 'delivered', delivered_at = ${now}, attempts = attempts + 1, last_error = NULL
        WHERE id = ${id}
      `
    })

    const markFailed = Effect.fnUntraced(function*(id: number, nextAvailableAt: number, error: string) {
      yield* sql`
        UPDATE outbox_events
        SET attempts = attempts + 1, available_at = ${nextAvailableAt}, last_error = ${error}
        WHERE id = ${id} AND status = 'pending'
      `
    })

    const recordAttempt = Effect.fnUntraced(function*(input: {
      readonly outboxId: number
      readonly attemptNo: number
      readonly attemptedAt: number
      readonly result: DeliveryResult
      readonly error: string | null
    }) {
      yield* sql`
        INSERT INTO outbox_delivery_attempts (outbox_id, attempt_no, attempted_at, result, error)
        VALUES (${input.outboxId}, ${input.attemptNo}, ${input.attemptedAt}, ${input.result}, ${input.error})
      `
    })

    const listAttempts = Effect.fnUntraced(function*(outboxId: number) {
      return yield* sql<DeliveryAttemptRow>`
        SELECT ${sql.unsafe(attemptFields)}
        FROM outbox_delivery_attempts
        WHERE outbox_id = ${outboxId}
        ORDER BY id ASC
      `
    })

    const createShipmentIfAbsent = Effect.fnUntraced(function*(input: {
      readonly shipmentId: string
      readonly paymentId: string
      readonly orderId: string
      readonly outboxId: number
      readonly now: number
    }) {
      const inserted = yield* sql<{ readonly shipmentId: string }>`
        INSERT INTO shipments (shipment_id, payment_id, order_id, outbox_id, created_at)
        VALUES (${input.shipmentId}, ${input.paymentId}, ${input.orderId}, ${input.outboxId}, ${input.now})
        ON CONFLICT (payment_id) DO NOTHING
        RETURNING shipment_id AS "shipmentId"
      `
      if (inserted.length > 0) {
        return "created"
      }
      return "existing"
    })

    const listShipments = Effect.fnUntraced(function*(paymentId: string) {
      return yield* sql<ShipmentRow>`
        SELECT ${sql.unsafe(shipmentFields)}
        FROM shipments
        WHERE payment_id = ${paymentId}
        ORDER BY created_at ASC, shipment_id ASC
      `
    })

    return OutboxRepository.of({
      insertOutbox,
      listDue,
      listOutbox,
      markDelivered,
      markFailed,
      recordAttempt,
      listAttempts,
      createShipmentIfAbsent,
      listShipments
    })
  })
)
