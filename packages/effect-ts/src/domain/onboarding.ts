import { Schema } from "effect"
import { Tenant } from "./identity.ts"
import { ShopProfile } from "./commerce.ts"

export const ApplicationStatus = Schema.Literals(["pending", "approved", "rejected"])
export type ApplicationStatus = typeof ApplicationStatus.Type

export const QualificationInfo = Schema.Struct({
  licenseNo: Schema.String,
  licenseType: Schema.String,
  expiresAtMs: Schema.NullOr(Schema.Number)
})
export type QualificationInfo = typeof QualificationInfo.Type

export const MerchantApplication = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  companyName: Schema.String,
  contactEmail: Schema.String,
  qualification: QualificationInfo,
  status: ApplicationStatus,
  reviewNote: Schema.NullOr(Schema.String),
  reviewedBy: Schema.NullOr(Schema.String),
  idempotencyKey: Schema.String,
  submittedAtMs: Schema.Number,
  reviewedAtMs: Schema.NullOr(Schema.Number)
})
export type MerchantApplication = typeof MerchantApplication.Type

export const ApplyMerchantInput = Schema.Struct({
  companyName: Schema.String,
  slug: Schema.String,
  adminEmail: Schema.String,
  adminName: Schema.String,
  adminPassword: Schema.String,
  qualification: QualificationInfo,
  idempotencyKey: Schema.String
})
export type ApplyMerchantInput = typeof ApplyMerchantInput.Type

export const ReviewApplicationInput = Schema.Struct({
  note: Schema.NullOr(Schema.String)
})
export type ReviewApplicationInput = typeof ReviewApplicationInput.Type

export const ReviewApplicationResult = Schema.Struct({
  application: MerchantApplication,
  tenant: Tenant
})
export type ReviewApplicationResult = typeof ReviewApplicationResult.Type

export const QualificationStatus = Schema.Literals(["pending", "verified", "rejected"])
export type QualificationStatus = typeof QualificationStatus.Type

export const MerchantQualification = Schema.Struct({
  tenantId: Schema.String,
  licenseNo: Schema.String,
  licenseType: Schema.String,
  status: QualificationStatus,
  note: Schema.NullOr(Schema.String),
  updatedAtMs: Schema.Number
})
export type MerchantQualification = typeof MerchantQualification.Type

export const UpdateQualificationInput = Schema.Struct({
  status: QualificationStatus,
  note: Schema.NullOr(Schema.String)
})
export type UpdateQualificationInput = typeof UpdateQualificationInput.Type

export const MerchantSummary = Schema.Struct({
  tenant: Tenant,
  qualification: Schema.NullOr(MerchantQualification),
  commissionBps: Schema.Int,
  settlementCycle: Schema.Literals(["T+0", "T+1", "weekly"]),
  shop: Schema.NullOr(ShopProfile)
})
export type MerchantSummary = typeof MerchantSummary.Type
