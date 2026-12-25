import {
  formatCents,
  formatDate,
  messageOfError,
  type StorefrontCouponOffer,
  type StorefrontPromoView
} from "@fox-mall/web-core"

const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  coupon_already_claimed: "已领取过该优惠券，可在「我的优惠券」中查看。",
  coupon_sold_out: "优惠券已领完，下次早点来哦。",
  campaign_inactive: "活动未开始或已结束。",
  already_joined: "已参加该拼团，无需重复参团。",
  group_buy_closed: "该拼团已结束或已成团。",
  coupon_already_used: "优惠券已被使用。",
  customer_role_required: "请先登录消费者账号。"
}

export const promoErrorMessage = (error: unknown): string => {
  const raw = messageOfError(error)
  const index = raw.indexOf(":")
  if (index <= 0) return raw
  const code = raw.slice(0, index).trim()
  const detail = raw.slice(index + 1).trim()
  const mapped = ERROR_MESSAGES[code]
  if (mapped !== undefined) return mapped
  return detail.length > 0 ? detail : raw
}

export const couponRuleLabel = (rule: StorefrontCouponOffer["rule"]): string => {
  const threshold = rule.thresholdCents ?? 0
  if (rule.discountCents !== undefined && rule.discountCents !== null) {
    return threshold > 0
      ? `满 ${formatCents(threshold)} 减 ${formatCents(rule.discountCents)}`
      : `无门槛减 ${formatCents(rule.discountCents)}`
  }
  if (rule.discountBps !== undefined && rule.discountBps !== null) {
    const zhe = (10000 - rule.discountBps) / 1000
    const zheLabel = Number.isInteger(zhe) ? String(zhe) : zhe.toFixed(1)
    return threshold > 0
      ? `满 ${formatCents(threshold)} 享 ${zheLabel} 折`
      : `无门槛享 ${zheLabel} 折`
  }
  if (rule.priceCents !== undefined && rule.priceCents !== null) {
    return `活动价 ${formatCents(rule.priceCents)}`
  }
  return "优惠券"
}

export const couponEndLabel = (endAtMs: number | string): string => {
  const ms = typeof endAtMs === "number" ? endAtMs : Number.NaN
  return Number.isFinite(ms) ? `有效期至 ${formatDate(ms)}` : "长期有效"
}

export const groupBuyStatusLabel = (status: string): string => {
  switch (status) {
    case "open":
      return "拼团中"
    case "formed":
      return "已成团"
    case "closed":
      return "已结束"
    case "failed":
      return "未成团"
    default:
      return "拼团中"
  }
}

export const hasPromoContent = (
  view: StorefrontPromoView | undefined
): view is StorefrontPromoView =>
  view !== undefined &&
  (view.badges.length > 0 || view.coupons.length > 0 || view.groupBuys.length > 0)
