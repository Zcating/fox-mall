import type {
  BadgeProps,
  MerchantRefundRequest,
  MerchantSettlement,
  MerchantWithdrawal,
  Order,
  ProductWithSkus,
  Refund,
  Role
} from "@fox-mall/web-core"

export type BadgeTone = NonNullable<BadgeProps["variant"]>

export type OrderStatus = Order["status"]
export type OrderStatusValue = OrderStatus | "shipped"
export type ProductStatus = ProductWithSkus["status"]
export type RefundStatus = Refund["status"]
export type RefundReason = Refund["reason"]
export type RefundRequestStatus = MerchantRefundRequest["status"]
export type SettlementStatus = MerchantSettlement["status"]
export type WithdrawalStatus = MerchantWithdrawal["status"]

export const roleLabels: Readonly<Record<Role, string>> = {
  platform_admin: "平台管理员",
  platform_support: "平台客服",
  merchant_admin: "主管理员",
  merchant_order: "订单专员",
  merchant_goods: "商品运营",
  merchant_support: "客服售后",
  merchant_finance: "财务对账",
  customer: "消费者"
}

export const productStatusLabels: Readonly<Record<ProductStatus, string>> = {
  draft: "草稿",
  pending_review: "待平台审核",
  approved: "已通过",
  rejected: "已驳回"
}

export const productStatusTone: Readonly<Record<ProductStatus, BadgeTone>> = {
  draft: "secondary",
  pending_review: "warning",
  approved: "success",
  rejected: "destructive"
}

export const orderStatusLabels: Readonly<Record<OrderStatusValue, string>> = {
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

export const orderStatusTone: Readonly<Record<OrderStatusValue, BadgeTone>> = {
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

export const refundStatusLabels: Readonly<Record<RefundStatus, string>> = {
  requested: "退款中",
  succeeded: "已退款",
  failed: "退款失败"
}

export const refundStatusTone: Readonly<Record<RefundStatus, BadgeTone>> = {
  requested: "warning",
  succeeded: "success",
  failed: "destructive"
}

export const refundReasonLabels: Readonly<Record<RefundReason, string>> = {
  full: "全额退款",
  partial: "部分退款",
  timeout: "超时退款"
}

export const refundRequestStatusLabels: Readonly<Record<RefundRequestStatus, string>> = {
  pending: "待审核",
  approved: "已同意",
  rejected: "已拒绝"
}

export const refundRequestStatusTone: Readonly<Record<RefundRequestStatus, BadgeTone>> = {
  pending: "warning",
  approved: "success",
  rejected: "destructive"
}

export const settlementStatusLabels: Readonly<Record<SettlementStatus, string>> = {
  pending: "待确认",
  confirmed: "已确认"
}

export const settlementStatusTone: Readonly<Record<SettlementStatus, BadgeTone>> = {
  pending: "warning",
  confirmed: "success"
}

export const withdrawalStatusLabels: Readonly<Record<WithdrawalStatus, string>> = {
  requested: "处理中",
  paid: "已打款",
  rejected: "已拒绝"
}

export const withdrawalStatusTone: Readonly<Record<WithdrawalStatus, BadgeTone>> = {
  requested: "warning",
  paid: "success",
  rejected: "destructive"
}
