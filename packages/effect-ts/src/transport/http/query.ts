import { Effect } from "effect"
import { ApiBadRequest } from "./errors.ts"

export const parseLimit = (value: string | undefined, fallback: number, max: number): number => {
  if (value === undefined || value.length === 0) return fallback
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed <= 0) return fallback
  return Math.min(parsed, max)
}

export const parseEnumFilter = <T extends string>(
  value: string | undefined,
  allowed: ReadonlyArray<T>,
  field: string
): Effect.Effect<T | undefined, ApiBadRequest> => {
  if (value === undefined || value.length === 0) return Effect.succeed(undefined)
  for (const candidate of allowed) {
    if (candidate === value) return Effect.succeed(candidate)
  }
  return Effect.fail(new ApiBadRequest({ message: `invalid ${field} filter: ${value}` }))
}

export const parseEpochRange = (
  from: string | undefined,
  to: string | undefined
): Effect.Effect<{ readonly fromMs: number; readonly toMs: number }, ApiBadRequest> => {
  const parse = (value: string | undefined, fallback: number, field: string): Effect.Effect<number, ApiBadRequest> => {
    if (value === undefined || value.length === 0) return Effect.succeed(fallback)
    const parsed = Number(value)
    if (!Number.isSafeInteger(parsed)) {
      return Effect.fail(new ApiBadRequest({ message: `invalid ${field}: ${value}` }))
    }
    return Effect.succeed(parsed)
  }
  return Effect.gen(function*() {
    const fromMs = yield* parse(from, 0, "from")
    const toMs = yield* parse(to, 8_640_000_000_000_000, "to")
    if (toMs <= fromMs) {
      return yield* Effect.fail(new ApiBadRequest({ message: "to must be greater than from" }))
    }
    return { fromMs, toMs }
  })
}
