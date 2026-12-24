import type { Application, BadgeProps, MerchantSummary, ProductWithSkus, ReconciliationRun, Role } from "@fox-mall/web-core"

export type BadgeTone = NonNullable<BadgeProps["variant"]>
export type ApplicationStatus = Application["status"]
export type ProductStatus = ProductWithSkus["status"]
export type ReconciliationStatus = ReconciliationRun["status"]
export type QualificationStatus = NonNullable<MerchantSummary["qualification"]>["status"]

export const roleLabels: Readonly<Record<Role, string>> = {
  platform_admin: "平台管理员",
  platform_support: "平台客服",
  merchant_admin: "商户管理员",
  merchant_support: "商户客服",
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
