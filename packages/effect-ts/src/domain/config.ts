import { Schema } from "effect"

export const SettingKey = Schema.Literals([
  "commission_bps",
  "settlement_cycle",
  "refund_policy",
  "coupon_rules"
])
export type SettingKey = typeof SettingKey.Type

export const CommissionBps = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 10000 }))
export type CommissionBps = typeof CommissionBps.Type

export const SettlementCycle = Schema.Literals(["T+0", "T+1", "weekly"])
export type SettlementCycle = typeof SettlementCycle.Type

export const RefundPolicy = Schema.Struct({
  allowPartialRefund: Schema.Boolean,
  restockOnFullRefund: Schema.Boolean,
  restockOnPartialRefund: Schema.Boolean,
  fulfillmentTimeoutSeconds: Schema.Number.check(Schema.isGreaterThanOrEqualTo(0)),
  paymentTimeoutSeconds: Schema.Number.check(Schema.isGreaterThanOrEqualTo(0))
})
export type RefundPolicy = typeof RefundPolicy.Type

export const CouponRule = Schema.Struct({
  code: Schema.String,
  minSubtotalCents: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  discountCents: Schema.Int.check(Schema.isGreaterThan(0)),
  validUntilMs: Schema.Number
})
export type CouponRule = typeof CouponRule.Type

export const CouponRules = Schema.Struct({
  enabled: Schema.Boolean,
  coupons: Schema.Array(CouponRule)
})
export type CouponRules = typeof CouponRules.Type

export const settingValueSchemas = {
  commission_bps: CommissionBps,
  settlement_cycle: SettlementCycle,
  refund_policy: RefundPolicy,
  coupon_rules: CouponRules
} as const

export const EffectiveConfig = Schema.Struct({
  commissionBps: CommissionBps,
  settlementCycle: SettlementCycle,
  refundPolicy: RefundPolicy,
  couponRules: CouponRules
})
export type EffectiveConfig = typeof EffectiveConfig.Type

export const SettingEntry = Schema.Struct({
  key: SettingKey,
  value: Schema.Unknown
})
export type SettingEntry = typeof SettingEntry.Type

export const DEFAULT_CONFIG: EffectiveConfig = {
  commissionBps: 500,
  settlementCycle: "T+1",
  refundPolicy: {
    allowPartialRefund: true,
    restockOnFullRefund: true,
    restockOnPartialRefund: false,
    fulfillmentTimeoutSeconds: 86400,
    paymentTimeoutSeconds: 1800
  },
  couponRules: {
    enabled: true,
    coupons: [
      {
        code: "WELCOME",
        minSubtotalCents: 5000,
        discountCents: 500,
        validUntilMs: 4102444800000
      }
    ]
  }
}

export const defaultSettingEntries = (): ReadonlyArray<{ readonly key: SettingKey; readonly value: unknown }> => [
  { key: "commission_bps", value: DEFAULT_CONFIG.commissionBps },
  { key: "settlement_cycle", value: DEFAULT_CONFIG.settlementCycle },
  { key: "refund_policy", value: DEFAULT_CONFIG.refundPolicy },
  { key: "coupon_rules", value: DEFAULT_CONFIG.couponRules }
]

export const settingValueSchema = (key: string) => {
  switch (key) {
    case "commission_bps":
      return { key: "commission_bps" as const, schema: CommissionBps }
    case "settlement_cycle":
      return { key: "settlement_cycle" as const, schema: SettlementCycle }
    case "refund_policy":
      return { key: "refund_policy" as const, schema: RefundPolicy }
    case "coupon_rules":
      return { key: "coupon_rules" as const, schema: CouponRules }
    default:
      return undefined
  }
}

export type SettingError =
  | { readonly _tag: "invalid_value"; readonly key: SettingKey; readonly message: string }
  | { readonly _tag: "invalid_key"; readonly key: string }

export const decodeSettingValue = (
  key: string,
  value: unknown
):
  | { readonly ok: true; readonly key: SettingKey; readonly value: unknown }
  | { readonly ok: false; readonly error: SettingError } => {
  const found = settingValueSchema(key)
  if (found === undefined) {
    return { ok: false, error: { _tag: "invalid_key", key } }
  }
  return Schema.decodeUnknownExit(found.schema)(value).pipe((exit) => {
    if (exit._tag === "Failure") {
      return {
        ok: false as const,
        error: { _tag: "invalid_value" as const, key: found.key, message: String(exit.cause) }
      }
    }
    return { ok: true as const, key: found.key, value: exit.value }
  })
}

export const couponDiscount = (
  rules: CouponRules,
  code: string | undefined,
  subtotalCents: number,
  nowMs: number
):
  | { readonly ok: true; readonly discountCents: number; readonly code: string | null }
  | { readonly ok: false; readonly reason: string } => {
  if (code === undefined || code.length === 0) {
    return { ok: true, discountCents: 0, code: null }
  }
  if (!rules.enabled) {
    return { ok: false, reason: "coupon_disabled" }
  }
  const normalized = code.toUpperCase()
  const rule = rules.coupons.find((candidate) => candidate.code.toUpperCase() === normalized)
  if (rule === undefined) {
    return { ok: false, reason: "coupon_not_found" }
  }
  if (subtotalCents < rule.minSubtotalCents) {
    return { ok: false, reason: "coupon_threshold_not_met" }
  }
  if (nowMs >= rule.validUntilMs) {
    return { ok: false, reason: "coupon_expired" }
  }
  const discountCents = Math.min(rule.discountCents, Math.max(subtotalCents - 1, 0))
  return { ok: true, discountCents, code: rule.code }
}

const DAY_MS = 86_400_000

export const parseBusinessDate = (date: string): { readonly startMs: number; readonly endMs: number } | undefined => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (match === null) return undefined
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const startMs = Date.UTC(year, month - 1, day)
  const check = new Date(startMs)
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return undefined
  }
  return { startMs, endMs: startMs + DAY_MS }
}

export const formatBusinessDate = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

export const nextSettlementDate = (cycle: SettlementCycle, businessDate: string): string => {
  const range = parseBusinessDate(businessDate)
  if (range === undefined) return businessDate
  if (cycle === "T+0") return businessDate
  if (cycle === "T+1") return formatBusinessDate(range.startMs + DAY_MS)
  let cursor = range.startMs + DAY_MS
  while (new Date(cursor).getUTCDay() !== 1) {
    cursor += DAY_MS
  }
  return formatBusinessDate(cursor)
}

export interface SettlementPreview {
  readonly settlementCycle: SettlementCycle
  readonly businessDate: string
  readonly nextSettlementDate: string
  readonly merchantNetCents: number
  readonly commissionCents: number
  readonly refundCents: number
}

export const buildSettlementPreview = (input: {
  readonly cycle: SettlementCycle
  readonly businessDate: string
  readonly merchantNetCents: number
  readonly commissionCents: number
  readonly refundCents: number
}): SettlementPreview => ({
  settlementCycle: input.cycle,
  businessDate: input.businessDate,
  nextSettlementDate: nextSettlementDate(input.cycle, input.businessDate),
  merchantNetCents: input.merchantNetCents,
  commissionCents: input.commissionCents,
  refundCents: input.refundCents
})
