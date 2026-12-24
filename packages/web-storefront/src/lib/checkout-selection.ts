import { isRecord, type CartCoupon, type CartGroup } from "@fox-mall/web-core"

export type CouponSelection = Readonly<Record<string, string>>

const STORAGE_KEY = "fox-mall.storefront.coupon-selection"

export const readCouponSelection = (): CouponSelection => {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY)
    if (raw === null) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return {}
    const entries: Array<[string, string]> = []
    for (const [tenantId, code] of Object.entries(parsed)) {
      if (typeof code === "string" && code.length > 0) entries.push([tenantId, code])
    }
    return Object.fromEntries(entries)
  } catch {
    return {}
  }
}

export const writeCouponSelection = (selection: CouponSelection): void => {
  try {
    const entries = Object.entries(selection).filter((entry) => entry[1].length > 0)
    if (entries.length === 0) {
      window.sessionStorage.removeItem(STORAGE_KEY)
      return
    }
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)))
  } catch {
    return
  }
}

export const clearCouponSelection = (): void => {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    return
  }
}

export const selectedCouponForGroup = (
  group: CartGroup,
  selection: CouponSelection
): CartCoupon | undefined => {
  if (!group.couponsEnabled) return undefined
  const code = selection[group.tenantId]
  if (code === undefined) return undefined
  const coupon = group.coupons.find((candidate) => candidate.code === code)
  if (coupon === undefined || !coupon.eligible) return undefined
  return coupon
}

export const setGroupCoupon = (
  selection: CouponSelection,
  tenantId: string,
  code: string | undefined
): CouponSelection => {
  const next: Record<string, string> = { ...selection }
  if (code === undefined) {
    delete next[tenantId]
  } else {
    next[tenantId] = code
  }
  return next
}

export const effectiveCouponSelection = (
  groups: ReadonlyArray<CartGroup>,
  selection: CouponSelection
): CouponSelection => {
  const entries: Array<[string, string]> = []
  for (const group of groups) {
    const coupon = selectedCouponForGroup(group, selection)
    if (coupon !== undefined) entries.push([group.tenantId, coupon.code])
  }
  return Object.fromEntries(entries)
}

export const groupDiscountCents = (group: CartGroup, selection: CouponSelection): number => {
  const coupon = selectedCouponForGroup(group, selection)
  return coupon === undefined ? 0 : coupon.applicableDiscountCents
}

export const groupPayableCents = (group: CartGroup, selection: CouponSelection): number =>
  Math.max(group.subtotalCents - groupDiscountCents(group, selection), 0)
