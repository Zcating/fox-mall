import { MAX_ATTEMPTS } from "./config.ts"

export const FAULT_CYCLE = 20

export type ProviderFault = "none" | "fail_before" | "fail_after"

export type FaultCategory =
  | "clean"
  | "db_failure_once"
  | "provider_fail_before_once"
  | "provider_timeout_after_effect_once"
  | "provider_outage_persistent"

export const faultSlot = (index: number): number => ((index % FAULT_CYCLE) + FAULT_CYCLE) % FAULT_CYCLE

export const shouldFailDbWrite = (index: number): boolean => faultSlot(index) === 1

export const faultCategory = (index: number): FaultCategory => {
  const slot = faultSlot(index)
  if (slot === 0) return "provider_outage_persistent"
  if (slot === 1) return "db_failure_once"
  if (slot >= 2 && slot <= 5) return "provider_fail_before_once"
  if (slot === 6 || slot === 7) return "provider_timeout_after_effect_once"
  return "clean"
}

export const providerFault = (index: number, attempt: number): ProviderFault => {
  const slot = faultSlot(index)
  if (slot === 0) return attempt <= MAX_ATTEMPTS ? "fail_before" : "none"
  if (slot >= 2 && slot <= 5) return attempt === 1 ? "fail_before" : "none"
  if (slot === 6 || slot === 7) return attempt === 1 ? "fail_after" : "none"
  return "none"
}

export const benchmarkIndex = (eventId: string): number => {
  const parts = eventId.split("-")
  const suffix = parts[parts.length - 1]
  if (suffix === undefined) return -1
  const parsed = Number(suffix)
  return Number.isInteger(parsed) ? parsed : -1
}
