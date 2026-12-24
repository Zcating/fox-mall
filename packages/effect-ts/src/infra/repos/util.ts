import { Effect } from "effect"
import { SqlError } from "effect/sql"
import { ConflictError } from "../../domain/errors.ts"

export const parseJson = (text: string): unknown => JSON.parse(text)

export const toJsonText = (value: unknown): string => JSON.stringify(value)

export const isUniqueViolation = (error: unknown): boolean =>
  error instanceof SqlError.SqlError && error.reason._tag === "UniqueViolation"

export const mapUniqueViolation = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  message: string
): Effect.Effect<A, E | ConflictError, R> =>
  Effect.mapError(effect, (error) =>
    isUniqueViolation(error) ? new ConflictError({ message }) : error
  )
