import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const defaultEvidenceDir = fileURLToPath(
  new URL("../../../docs/adr/evidence/e3-inventory-concurrency/", import.meta.url)
)

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const readRecord = (value: unknown, label: string): Record<string, unknown> => {
  if (!isRecord(value)) throw new Error(`${label}: expected object`)
  return value
}

const readArray = (value: unknown, label: string): ReadonlyArray<unknown> => {
  if (!Array.isArray(value)) throw new Error(`${label}: expected array`)
  return value
}

const readNumber = (record: Record<string, unknown>, key: string, label: string): number => {
  const value = record[key]
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${label}.${key}: expected finite number`)
  }
  return value
}

const readBoolean = (record: Record<string, unknown>, key: string, label: string): boolean => {
  const value = record[key]
  if (typeof value !== "boolean") throw new Error(`${label}.${key}: expected boolean`)
  return value
}

const readString = (record: Record<string, unknown>, key: string, label: string): string => {
  const value = record[key]
  if (typeof value !== "string") throw new Error(`${label}.${key}: expected string`)
  return value
}

const check = (condition: boolean, message: string, failures: Array<string>): void => {
  if (!condition) failures.push(message)
}

const evidenceDir = process.env["EVIDENCE_DIR"]?.trim() || defaultEvidenceDir

const summaryText = await readFile(join(evidenceDir, "summary.json"), "utf8")
const roundsText = await readFile(join(evidenceDir, "rounds.json"), "utf8")
const requestsCsv = await readFile(join(evidenceDir, "requests.csv"), "utf8")
const roundsCsv = await readFile(join(evidenceDir, "rounds.csv"), "utf8")
const summaryCsv = await readFile(join(evidenceDir, "summary.csv"), "utf8")
const summaryMd = await readFile(join(evidenceDir, "summary.md"), "utf8")
const stdoutText = await readFile(join(evidenceDir, "stdout.txt"), "utf8")

const summaryRaw: unknown = JSON.parse(summaryText)
const roundsRaw: unknown = JSON.parse(roundsText)
const summary = readRecord(summaryRaw, "summary")
const params = readRecord(summary["params"], "summary.params")
const rounds = readArray(roundsRaw, "rounds")
const aggregates = readArray(summary["aggregates"], "summary.aggregates")

const failures: Array<string> = []
const expectedStrategies: ReadonlyArray<string> = ["A", "B", "C"]
const roundsCount = readNumber(params, "rounds", "params")
const concurrency = readNumber(params, "concurrency", "params")
const warmupRounds = readNumber(params, "warmupRounds", "params")
const initialStock = readNumber(params, "initialStock", "params")
const expectedRecords = expectedStrategies.length * (roundsCount + warmupRounds)
const expectedMeasuredSamples = expectedStrategies.length * roundsCount * concurrency
const expectedWarmupSamples = expectedStrategies.length * warmupRounds * concurrency

check(initialStock === 1, `initialStock should be 1, got ${initialStock}`, failures)
check(rounds.length === expectedRecords, `rounds.json count ${rounds.length} != ${expectedRecords}`, failures)
check(aggregates.length === expectedStrategies.length, `aggregates count ${aggregates.length} != 3`, failures)

const recordsByStrategy = new Map<string, Array<Record<string, unknown>>>()
for (const [index, raw] of rounds.entries()) {
  const record = readRecord(raw, `rounds[${index}]`)
  const strategy = readString(record, "strategy", `rounds[${index}]`)
  const label = `rounds[${index}](${strategy})`
  const list = recordsByStrategy.get(strategy) ?? []
  list.push(record)
  recordsByStrategy.set(strategy, list)
  check(readNumber(record, "requests", label) === concurrency, `${label}: requests != ${concurrency}`, failures)
  check(readNumber(record, "successes", label) === 1, `${label}: successes != 1`, failures)
  check(readNumber(record, "oversoldOrders", label) === 0, `${label}: oversoldOrders != 0`, failures)
  check(readNumber(record, "errors", label) === 0, `${label}: errors != 0`, failures)
  check(!readBoolean(record, "negativeStock", label), `${label}: negativeStock`, failures)
  check(readNumber(record, "availableAfter", label) >= 0, `${label}: availableAfter < 0`, failures)
  check(readNumber(record, "orderCount", label) === 1, `${label}: orderCount != 1`, failures)
  check(readBoolean(record, "invariantOk", label), `${label}: invariantOk=false`, failures)
  const violations = readArray(record["violations"], `${label}.violations`)
  check(violations.length === 0, `${label}: violations not empty`, failures)
  if (strategy === "C") {
    check(readNumber(record, "confirmedReservations", label) === 1, `${label}: confirmedReservations != 1`, failures)
    check(readNumber(record, "activeReservations", label) === 0, `${label}: activeReservations != 0`, failures)
  } else {
    check(readNumber(record, "confirmedReservations", label) === 0, `${label}: unexpected confirmedReservations`, failures)
    check(readNumber(record, "activeReservations", label) === 0, `${label}: unexpected activeReservations`, failures)
  }
}

for (const strategy of expectedStrategies) {
  const strategyRecords = recordsByStrategy.get(strategy) ?? []
  const measured = strategyRecords.filter((record) => !readBoolean(record, "warmup", `rounds(${strategy})`))
  const warmup = strategyRecords.filter((record) => readBoolean(record, "warmup", `rounds(${strategy})`))
  check(measured.length === roundsCount, `${strategy}: measured rounds ${measured.length} != ${roundsCount}`, failures)
  check(warmup.length === warmupRounds, `${strategy}: warmup rounds ${warmup.length} != ${warmupRounds}`, failures)
}

for (const [index, raw] of aggregates.entries()) {
  const item = readRecord(raw, `aggregates[${index}]`)
  const strategy = readString(item, "strategy", `aggregates[${index}]`)
  const label = `aggregates[${index}](${strategy})`
  check(readNumber(item, "samplesMeasured", label) === roundsCount * concurrency, `${label}: samplesMeasured mismatch`, failures)
  check(readNumber(item, "totalSuccesses", label) === roundsCount, `${label}: totalSuccesses != rounds`, failures)
  check(readNumber(item, "totalOversoldOrders", label) === 0, `${label}: totalOversoldOrders != 0`, failures)
  check(readNumber(item, "totalErrors", label) === 0, `${label}: totalErrors != 0`, failures)
  check(readBoolean(item, "invariantsHold", label), `${label}: invariantsHold=false`, failures)
  check(readArray(item["invariantViolations"], `${label}.invariantViolations`).length === 0, `${label}: violations`, failures)
  const latency = readRecord(item["latency"], `${label}.latency`)
  check(readNumber(latency, "p95Ms", `${label}.latency`) > 0, `${label}: p95Ms must be > 0`, failures)
}

const requestLines = requestsCsv.trimEnd().split(/\r?\n/)
const roundLines = roundsCsv.trimEnd().split(/\r?\n/)
const aggregateLines = summaryCsv.trimEnd().split(/\r?\n/)
check(requestLines.length === 1 + expectedMeasuredSamples + expectedWarmupSamples, `requests.csv rows ${requestLines.length - 1} != ${expectedMeasuredSamples + expectedWarmupSamples}`, failures)
check(roundLines.length === 1 + expectedRecords, `rounds.csv rows ${roundLines.length - 1} != ${expectedRecords}`, failures)
check(aggregateLines.length === 1 + expectedStrategies.length, `summary.csv rows ${aggregateLines.length - 1} != 3`, failures)
check(summaryMd.length > 0, "summary.md is empty", failures)
check(stdoutText.trim().length > 0, "stdout.txt is empty", failures)

const measuredKinds = new Map<string, Map<string, number>>()
const measuredRows = requestLines.slice(1).filter((line) => line.split(",")[2] === "false")
for (const line of measuredRows) {
  const cells = line.split(",")
  const strategy = cells[0] ?? ""
  const kind = cells[4] ?? ""
  const counts = measuredKinds.get(strategy) ?? new Map<string, number>()
  counts.set(kind, (counts.get(kind) ?? 0) + 1)
  measuredKinds.set(strategy, counts)
}
check(measuredRows.length === expectedMeasuredSamples, `measured request rows ${measuredRows.length} != ${expectedMeasuredSamples}`, failures)
for (const strategy of expectedStrategies) {
  const counts = measuredKinds.get(strategy)
  check(counts !== undefined, `${strategy}: no measured request rows`, failures)
  if (counts !== undefined) {
    check((counts.get("success") ?? 0) === roundsCount, `${strategy}: success samples != ${roundsCount}`, failures)
    const others = (counts.get("sold_out") ?? 0) + (counts.get("conflict") ?? 0) + (counts.get("error") ?? 0)
    check(others === roundsCount * (concurrency - 1), `${strategy}: non-success samples mismatch`, failures)
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`FAIL: ${failure}`)
  process.exitCode = 1
} else {
  console.log(`verify ok: records=${rounds.length} measuredSamples=${measuredRows.length} warmupSamples=${expectedWarmupSamples} strategies=${expectedStrategies.join(",")}`)
}
