import type { BadgeProps, CustomerOrder, CustomerRefundRequest, StorefrontBanner } from "@fox-mall/web-core"

export type BadgeTone = NonNullable<BadgeProps["variant"]>
export type OrderStatus = CustomerOrder["order"]["status"]
export type RefundRequestStatus = CustomerRefundRequest["status"]
export type ShipmentStatus = NonNullable<CustomerOrder["shipment"]>["status"]

export const orderStatusLabels: Readonly<Record<OrderStatus, string>> = {
  created: "已创建",
  pending_payment: "待支付",
  paid: "已支付",
  fulfilling: "待发货",
  shipped: "已发货",
  completed: "已完成",
  cancelled: "已取消",
  refunding: "退款中",
  refunded: "已退款"
}

export const orderStatusTone: Readonly<Record<OrderStatus, BadgeTone>> = {
  created: "outline",
  pending_payment: "warning",
  paid: "info",
  fulfilling: "info",
  shipped: "info",
  completed: "success",
  cancelled: "secondary",
  refunding: "warning",
  refunded: "secondary"
}

export const refundRequestStatusLabels: Readonly<Record<RefundRequestStatus, string>> = {
  pending: "待商户审核",
  approved: "已同意",
  rejected: "已拒绝"
}

export const refundRequestStatusTone: Readonly<Record<RefundRequestStatus, BadgeTone>> = {
  pending: "warning",
  approved: "success",
  rejected: "destructive"
}

export const shipmentStatusLabels: Readonly<Record<ShipmentStatus, string>> = {
  pending: "待发货",
  shipped: "已发货",
  delivered: "已签收"
}

export const orderStatusFilterOptions: ReadonlyArray<{ readonly value: OrderStatus | ""; readonly label: string }> = [
  { value: "", label: "全部状态" },
  { value: "pending_payment", label: "待支付" },
  { value: "paid", label: "已支付" },
  { value: "fulfilling", label: "待发货" },
  { value: "shipped", label: "已发货" },
  { value: "completed", label: "已完成" },
  { value: "cancelled", label: "已取消" },
  { value: "refunding", label: "退款中" },
  { value: "refunded", label: "已退款" }
]

export const canPayOrder = (status: OrderStatus): boolean =>
  status === "created" || status === "pending_payment"

export const canCancelOrder = (status: OrderStatus): boolean =>
  status === "created" || status === "pending_payment"

export const canConfirmReceipt = (status: OrderStatus): boolean => status === "shipped"

export const canRequestRefund = (status: OrderStatus): boolean =>
  status === "paid" || status === "fulfilling" || status === "shipped" || status === "completed"

export const canReviewOrder = (status: OrderStatus): boolean => status === "completed"

export const couponIneligibleReason = (reason: string | null): string => {
  switch (reason) {
    case "coupon_threshold_not_met":
      return "当前商品金额未达到使用门槛"
    case "coupon_expired":
      return "优惠券已过期"
    default:
      return "当前订单不满足使用条件"
  }
}

export const bannerHref = (
  banner: Pick<StorefrontBanner, "linkType" | "linkTarget">
): string | undefined => {
  const target = banner.linkTarget?.trim()
  if (target === undefined || target.length === 0) return undefined
  switch (banner.linkType) {
    case "category":
      return `/products?category=${encodeURIComponent(target)}`
    case "product":
      return `/products/${encodeURIComponent(target)}`
    case "shop":
      return `/shops/${encodeURIComponent(target)}`
    case "search":
      return `/products?q=${encodeURIComponent(target)}`
    case "none":
      return undefined
  }
}

export interface AddressLike {
  readonly recipientName: string
  readonly phone: string
  readonly province: string
  readonly city: string
  readonly district: string
  readonly detail: string
}

export const formatAddress = (address: AddressLike): string =>
  `${address.province}${address.city}${address.district}${address.detail}（${address.recipientName} ${address.phone}）`
