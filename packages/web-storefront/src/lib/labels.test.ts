import { expect, test } from "bun:test"
import {
  bannerHref,
  canCancelOrder,
  canConfirmReceipt,
  canPayOrder,
  canRequestRefund,
  canReviewOrder,
  couponIneligibleReason,
  formatAddress,
  orderStatusLabels,
  orderStatusTone
} from "./labels"
import { parseProductListSearch } from "./search"

test("storefront order labels cover every backend state", () => {
  expect(Object.keys(orderStatusLabels)).toHaveLength(9)
  expect(Object.keys(orderStatusTone)).toHaveLength(9)
  expect(orderStatusLabels.shipped).toBe("已发货")
  expect(orderStatusLabels.completed).toBe("已完成")
  expect(orderStatusLabels.refunding).toBe("退款中")
})

test("storefront order capabilities follow the closed-loop state machine", () => {
  expect(canPayOrder("pending_payment")).toBe(true)
  expect(canPayOrder("paid")).toBe(false)
  expect(canCancelOrder("created")).toBe(true)
  expect(canCancelOrder("paid")).toBe(false)
  expect(canConfirmReceipt("shipped")).toBe(true)
  expect(canConfirmReceipt("completed")).toBe(false)
  expect(canRequestRefund("paid")).toBe(true)
  expect(canRequestRefund("fulfilling")).toBe(true)
  expect(canRequestRefund("shipped")).toBe(true)
  expect(canRequestRefund("completed")).toBe(true)
  expect(canRequestRefund("pending_payment")).toBe(false)
  expect(canRequestRefund("refunded")).toBe(false)
  expect(canReviewOrder("completed")).toBe(true)
  expect(canReviewOrder("shipped")).toBe(false)
})

test("coupon ineligibility reasons map to friendly Chinese copy", () => {
  expect(couponIneligibleReason("coupon_threshold_not_met")).toBe("当前商品金额未达到使用门槛")
  expect(couponIneligibleReason("coupon_expired")).toBe("优惠券已过期")
  expect(couponIneligibleReason(null)).toBe("当前订单不满足使用条件")
  expect(couponIneligibleReason("coupon_other_vendor_code")).toBe("当前订单不满足使用条件")
  const reasons: ReadonlyArray<string | null> = [
    "coupon_threshold_not_met",
    "coupon_expired",
    null,
    "coupon_other_vendor_code"
  ]
  for (const reason of reasons) {
    expect(couponIneligibleReason(reason)).not.toMatch(/[a-z]+_[a-z_]+/)
  }
})

test("banner links resolve to storefront routes", () => {
  expect(bannerHref({ linkType: "none", linkTarget: "x" })).toBeUndefined()
  expect(bannerHref({ linkType: "category", linkTarget: "cat-general" })).toBe("/products?category=cat-general")
  expect(bannerHref({ linkType: "product", linkTarget: "prod 1" })).toBe("/products/prod%201")
  expect(bannerHref({ linkType: "shop", linkTarget: "star-mart" })).toBe("/shops/star-mart")
  expect(bannerHref({ linkType: "search", linkTarget: "手机" })).toBe(`/products?q=${encodeURIComponent("手机")}`)
  expect(bannerHref({ linkType: "shop", linkTarget: null })).toBeUndefined()
})

test("address formatting joins region and recipient", () => {
  expect(
    formatAddress({
      recipientName: "张三",
      phone: "13800000000",
      province: "浙江省",
      city: "杭州市",
      district: "西湖区",
      detail: "文三路 1 号"
    })
  ).toBe("浙江省杭州市西湖区文三路 1 号（张三 13800000000）")
})

test("product list search parsing drops empty and invalid values", () => {
  expect(parseProductListSearch({})).toEqual({})
  expect(parseProductListSearch({ category: " cat ", q: "", page: "2" })).toEqual({
    category: "cat",
    page: 2
  })
  expect(parseProductListSearch({ page: "0", sort: "sales", minPrice: 100 })).toEqual({ sort: "sales" })
})
