import { fileURLToPath } from "node:url"

export interface BenchParams {
  readonly rounds: number
  readonly concurrency: number
  readonly warmupRounds: number
  readonly maxAttempts: number
  readonly poolMax: number
  readonly initialStock: number
  readonly postgresImage: string
  readonly outDir: string
}

const readInt = (name: string, fallback: number, min: number): number => {
  const raw = process.env[name]
  if (raw === undefined || raw.trim() === "") return fallback
  const value = Number(raw)
  if (!Number.isInteger(value) || value < min) {
    throw new Error(`invalid ${name}: ${raw}`)
  }
  return value
}

const defaultOutDir = fileURLToPath(
  new URL("../../../docs/adr/evidence/e3-inventory-concurrency/", import.meta.url)
)

export const readParams = (): BenchParams => {
  const concurrency = readInt("CONCURRENCY", 100, 2)
  const poolMax = readInt("POOL_MAX", 100, 2)
  if (poolMax < concurrency) {
    throw new Error(`POOL_MAX (${poolMax}) must be >= CONCURRENCY (${concurrency})`)
  }
  return {
    rounds: readInt("ROUNDS", 10, 1),
    concurrency,
    warmupRounds: readInt("WARMUP_ROUNDS", 1, 0),
    maxAttempts: readInt("MAX_ATTEMPTS", 5, 1),
    poolMax,
    initialStock: readInt("INITIAL_STOCK", 1, 1),
    postgresImage: process.env["POSTGRES_IMAGE"]?.trim() || "postgres:16.13-alpine",
    outDir: process.env["OUT_DIR"]?.trim() || defaultOutDir
  }
}
