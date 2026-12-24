import { Effect } from "effect"
import { ApiBadRequest } from "../errors.ts"
import { parseLimit } from "../query.ts"

export const parsePositiveInt = (
  value: string | undefined,
  field: string
): Effect.Effect<number | undefined, ApiBadRequest> => {
  if (value === undefined || value.length === 0) return Effect.succeed(undefined)
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return Effect.fail(new ApiBadRequest({ message: `invalid ${field}: ${value}` }))
  }
  return Effect.succeed(parsed)
}

export const parsePage = (page: string | undefined, pageSize: string | undefined) => {
  const pageNumber = Math.max(1, Math.floor(Number(page ?? "1")) || 1)
  const size = parseLimit(pageSize, 12, 50)
  return { page: pageNumber, pageSize: size }
}
