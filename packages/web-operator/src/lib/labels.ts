import type {
  Application,
  BadgeProps,
  MerchantSummary,
  PlatformBanner,
  PlatformSettlement,
  PlatformWithdrawal,
  ProductWithSkus,
  ReconciliationRun,
  Role
} from "@fox-mall/web-core"

export type BadgeTone = NonNullable<BadgeProps["variant"]>
export type ApplicationStatus = Application["status"]
export type ProductStatus = ProductWithSkus["status"]
export type ReconciliationStatus = ReconciliationRun["status"]
export type QualificationStatus = NonNullable<MerchantSummary["qualification"]>["status"]
export type BannerLinkType = PlatformBanner["linkType"]
export type SettlementStatus = PlatformSettlement["status"]
export type WithdrawalStatus = PlatformWithdrawal["status"]
export type ActiveStatus = "active" | "inactive"

export const roleLabels: Readonly<Record<Role, string>> = {
  platform_admin: "平台管理员",
  platform_support: "平台客服",
  merchant_admin: "商户管理员",
  merchant_order: "商户订单员",
  merchant_goods: "商户商品员",
  merchant_support: "商户客服",
  merchant_finance: "商户财务员",
  customer: "消费者"
}

export const applicationStatusLabels: Readonly<Record<ApplicationStatus, string>> = {
  pending: "待审核",
  approved: "已通过",
  rejected: "已拒绝"
}

export const applicationStatusTone: Readonly<Record<ApplicationStatus, BadgeTone>> = {
  pending: "warning",
  approved: "success",
  rejected: "destructive"
}

export const productStatusLabels: Readonly<Record<ProductStatus, string>> = {
  draft: "草稿",
  pending_review: "待审核",
  approved: "已通过",
  rejected: "已驳回"
}

export const productStatusTone: Readonly<Record<ProductStatus, BadgeTone>> = {
  draft: "secondary",
  pending_review: "warning",
  approved: "success",
  rejected: "destructive"
}

export const reconciliationStatusLabels: Readonly<Record<ReconciliationStatus, string>> = {
  matched: "已平账",
  exceptions: "存在异常"
}

export const reconciliationStatusTone: Readonly<Record<ReconciliationStatus, BadgeTone>> = {
  matched: "success",
  exceptions: "destructive"
}

export const qualificationStatusLabels: Readonly<Record<QualificationStatus, string>> = {
  pending: "待核验",
  verified: "已核验",
  rejected: "未通过"
}

export const qualificationStatusTone: Readonly<Record<QualificationStatus, BadgeTone>> = {
  pending: "warning",
  verified: "success",
  rejected: "destructive"
}

export const exceptionKindLabels: Readonly<Record<string, string>> = {
  missing_in_channel: "渠道缺失",
  missing_in_ledger: "账本缺失",
  missing_in_orders: "订单缺失",
  net_mismatch: "净额不一致"
}

export const activeStatusLabels: Readonly<Record<ActiveStatus, string>> = {
  active: "启用",
  inactive: "停用"
}

export const activeStatusTone: Readonly<Record<ActiveStatus, BadgeTone>> = {
  active: "success",
  inactive: "secondary"
}

export const categoryStatusLabels: Readonly<Record<ActiveStatus, string>> = activeStatusLabels
export const categoryStatusTone: Readonly<Record<ActiveStatus, BadgeTone>> = activeStatusTone
export const contentStatusLabels: Readonly<Record<ActiveStatus, string>> = activeStatusLabels
export const contentStatusTone: Readonly<Record<ActiveStatus, BadgeTone>> = activeStatusTone

export const bannerLinkTypeLabels: Readonly<Record<BannerLinkType, string>> = {
  none: "无跳转",
  category: "类目",
  product: "商品",
  shop: "店铺",
  search: "搜索"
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
