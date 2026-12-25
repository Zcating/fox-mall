import { Schema } from "effect"

export const Role = Schema.Literals([
  "platform_admin",
  "platform_support",
  "merchant_admin",
  "merchant_support",
  "merchant_order",
  "merchant_goods",
  "merchant_finance",
  "customer"
])
export type Role = typeof Role.Type

export const Permission = Schema.Literals([
  "tenant.list",
  "tenant.provision",
  "onboarding.read",
  "onboarding.review",
  "config.read",
  "config.write",
  "config.write_default",
  "catalog.read",
  "catalog.manage",
  "catalog.review",
  "inventory.read",
  "inventory.manage",
  "cart.use",
  "order.create",
  "order.read.own",
  "order.read.tenant",
  "order.manage",
  "payment.initiate",
  "refund.request",
  "reconciliation.run",
  "reconciliation.read",
  "export.run",
  "audit.read",
  "outbox.read",
  "outbox.manage",
  "qualification.read",
  "qualification.manage",
  "storefront.read",
  "storefront.manage",
  "finance.read",
  "finance.manage",
  "refund.decide",
  "customer.profile",
  "merchant.dashboard.read",
  "merchant.my.read",
  "merchant.my.write",
  "merchant.completeness.read",
  "merchant.completeness.write",
  "merchant.crm.read",
  "merchant.crm.write",
  "merchant.review.read",
  "merchant.review.write",
  "merchant.marketing.read",
  "merchant.marketing.write",
  "merchant.purchase.read",
  "merchant.purchase.write",
  "merchant.contract.read",
  "merchant.contract.write",
  "merchant.ledger.read",
  "merchant.ledger.write",
  "merchant.template.read",
  "merchant.template.write",
  "merchant.collab.read",
  "merchant.collab.write",
  "merchant.chat.read",
  "merchant.chat.write",
  "merchant.offline.read",
  "merchant.offline.write",
  "merchant.settings.read",
  "merchant.settings.write",
  "merchant.subaccount.read",
  "merchant.subaccount.write"
])
export type Permission = typeof Permission.Type

const platformAdminPermissions: ReadonlyArray<Permission> = [
  "tenant.list",
  "tenant.provision",
  "onboarding.read",
  "onboarding.review",
  "config.read",
  "config.write",
  "config.write_default",
  "catalog.read",
  "catalog.manage",
  "catalog.review",
  "inventory.read",
  "inventory.manage",
  "order.read.tenant",
  "order.manage",
  "refund.request",
  "reconciliation.run",
  "reconciliation.read",
  "export.run",
  "audit.read",
  "outbox.read",
  "outbox.manage",
  "qualification.read",
  "qualification.manage",
  "storefront.read",
  "storefront.manage",
  "finance.read",
  "finance.manage"
]

const platformSupportPermissions: ReadonlyArray<Permission> = [
  "tenant.list",
  "onboarding.read",
  "config.read",
  "catalog.read",
  "inventory.read",
  "order.read.tenant",
  "reconciliation.read",
  "export.run",
  "audit.read",
  "outbox.read",
  "qualification.read",
  "storefront.read",
  "finance.read"
]

const merchantAdminPermissions: ReadonlyArray<Permission> = [
  "onboarding.read",
  "config.read",
  "config.write",
  "catalog.read",
  "catalog.manage",
  "inventory.read",
  "inventory.manage",
  "order.read.tenant",
  "order.manage",
  "refund.request",
  "refund.decide",
  "reconciliation.read",
  "export.run",
  "audit.read",
  "outbox.read",
  "finance.read",
  "finance.manage",
  "merchant.dashboard.read",
  "merchant.my.read",
  "merchant.my.write",
  "merchant.completeness.read",
  "merchant.completeness.write",
  "merchant.crm.read",
  "merchant.crm.write",
  "merchant.review.read",
  "merchant.review.write",
  "merchant.marketing.read",
  "merchant.marketing.write",
  "merchant.purchase.read",
  "merchant.purchase.write",
  "merchant.contract.read",
  "merchant.contract.write",
  "merchant.ledger.read",
  "merchant.ledger.write",
  "merchant.template.read",
  "merchant.template.write",
  "merchant.collab.read",
  "merchant.collab.write",
  "merchant.chat.read",
  "merchant.chat.write",
  "merchant.offline.read",
  "merchant.offline.write",
  "merchant.settings.read",
  "merchant.settings.write",
  "merchant.subaccount.read",
  "merchant.subaccount.write"
]

const merchantSupportPermissions: ReadonlyArray<Permission> = [
  "onboarding.read",
  "config.read",
  "catalog.read",
  "inventory.read",
  "order.read.tenant",
  "reconciliation.read",
  "export.run",
  "outbox.read",
  "finance.read",
  "merchant.dashboard.read",
  "merchant.my.read",
  "merchant.my.write",
  "merchant.crm.read",
  "merchant.crm.write",
  "merchant.review.read",
  "merchant.review.write",
  "merchant.collab.read",
  "merchant.collab.write",
  "merchant.chat.read",
  "merchant.chat.write",
  "merchant.offline.read",
  "merchant.offline.write"
]

const merchantOrderPermissions: ReadonlyArray<Permission> = [
  "onboarding.read",
  "config.read",
  "catalog.read",
  "inventory.read",
  "order.read.tenant",
  "order.manage",
  "export.run",
  "merchant.dashboard.read",
  "merchant.my.read",
  "merchant.my.write",
  "merchant.crm.read",
  "merchant.crm.write",
  "merchant.collab.read",
  "merchant.collab.write",
  "merchant.chat.read",
  "merchant.chat.write",
  "merchant.offline.read",
  "merchant.offline.write"
]

const merchantGoodsPermissions: ReadonlyArray<Permission> = [
  "onboarding.read",
  "config.read",
  "catalog.read",
  "catalog.manage",
  "inventory.read",
  "inventory.manage",
  "export.run",
  "merchant.dashboard.read",
  "merchant.my.read",
  "merchant.my.write",
  "merchant.completeness.read",
  "merchant.completeness.write",
  "merchant.review.read",
  "merchant.review.write",
  "merchant.marketing.read",
  "merchant.marketing.write",
  "merchant.collab.read",
  "merchant.collab.write",
  "merchant.chat.read",
  "merchant.chat.write",
  "merchant.offline.read",
  "merchant.offline.write"
]

const merchantFinancePermissions: ReadonlyArray<Permission> = [
  "onboarding.read",
  "config.read",
  "order.read.tenant",
  "reconciliation.read",
  "reconciliation.run",
  "export.run",
  "audit.read",
  "finance.read",
  "finance.manage",
  "merchant.dashboard.read",
  "merchant.my.read",
  "merchant.my.write",
  "merchant.purchase.read",
  "merchant.purchase.write",
  "merchant.contract.read",
  "merchant.contract.write",
  "merchant.ledger.read",
  "merchant.ledger.write",
  "merchant.template.read",
  "merchant.template.write",
  "merchant.collab.read",
  "merchant.collab.write",
  "merchant.chat.read",
  "merchant.chat.write",
  "merchant.offline.read",
  "merchant.offline.write"
]

const customerPermissions: ReadonlyArray<Permission> = [
  "catalog.read",
  "cart.use",
  "order.create",
  "order.read.own",
  "payment.initiate",
  "refund.request",
  "customer.profile"
]

export const rolePermissions: Readonly<Record<Role, ReadonlyArray<Permission>>> = {
  platform_admin: platformAdminPermissions,
  platform_support: platformSupportPermissions,
  merchant_admin: merchantAdminPermissions,
  merchant_support: merchantSupportPermissions,
  merchant_order: merchantOrderPermissions,
  merchant_goods: merchantGoodsPermissions,
  merchant_finance: merchantFinancePermissions,
  customer: customerPermissions
}

export const isPlatformRole = (role: Role): boolean =>
  role === "platform_admin" || role === "platform_support"

export const hasPermission = (
  roles: ReadonlyArray<Role>,
  permission: Permission
): boolean => roles.some((role) => rolePermissions[role].includes(permission))

export const isPlatformActor = (roles: ReadonlyArray<Role>): boolean =>
  roles.some(isPlatformRole)

export const Actor = Schema.Struct({
  userId: Schema.String,
  tenantId: Schema.String,
  email: Schema.String,
  name: Schema.String,
  roles: Schema.Array(Role)
})
export type Actor = typeof Actor.Type

export const TenantKind = Schema.Literals(["platform", "merchant"])
export type TenantKind = typeof TenantKind.Type

export const TenantStatus = Schema.Literals(["pending", "active", "suspended", "rejected"])
export type TenantStatus = typeof TenantStatus.Type

export const Tenant = Schema.Struct({
  id: Schema.String,
  slug: Schema.String,
  name: Schema.String,
  kind: TenantKind,
  status: TenantStatus,
  createdAtMs: Schema.Number
})
export type Tenant = typeof Tenant.Type

export const PLATFORM_TENANT_ID = "platform"
export const PLATFORM_TENANT_SLUG = "platform"

export const TenantScope = Schema.Struct({
  tenantId: Schema.String,
  requestId: Schema.String
})
export type TenantScope = typeof TenantScope.Type

export const RequestContext = Schema.Struct({
  actor: Actor,
  tenant: Tenant,
  requestId: Schema.String
})
export type RequestContext = typeof RequestContext.Type

export const scopeOf = (ctx: RequestContext): TenantScope => ({
  tenantId: ctx.tenant.id,
  requestId: ctx.requestId
})

const RESERVED_SUBDOMAINS: ReadonlyArray<string> = ["www", "api", "localhost", "127", "0"]

export const tenantSlugFromHost = (host: string | undefined): string | undefined => {
  if (host === undefined) return undefined
  const hostname = host.split(":")[0]?.toLowerCase() ?? ""
  if (hostname === "" || hostname === "localhost" || /^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
    return undefined
  }
  const labels = hostname.split(".").filter((label) => label.length > 0)
  if (labels.length < 2) return undefined
  const first = labels[0]
  if (first === undefined || RESERVED_SUBDOMAINS.includes(first)) return undefined
  if (labels.length === 2 && labels[1] !== "localhost") return undefined
  return first
}

export const resolveTenantSlug = (input: {
  readonly headerSlug: string | undefined
  readonly host: string | undefined
}): string | undefined => {
  const header = input.headerSlug?.trim().toLowerCase()
  if (header !== undefined && header.length > 0) return header
  return tenantSlugFromHost(input.host)
}

export const LoginInput = Schema.Struct({
  username: Schema.String,
  password: Schema.String
})
export type LoginInput = typeof LoginInput.Type

export const RegisterCustomerInput = Schema.Struct({
  email: Schema.String,
  name: Schema.String,
  password: Schema.String
})
export type RegisterCustomerInput = typeof RegisterCustomerInput.Type

export const LoginResponse = Schema.Struct({
  token: Schema.String,
  expiresAtMs: Schema.Number,
  actor: Actor,
  tenant: Tenant
})
export type LoginResponse = typeof LoginResponse.Type

export const ProvisionTenantInput = Schema.Struct({
  slug: Schema.String,
  name: Schema.String,
  adminEmail: Schema.String,
  adminName: Schema.String,
  adminPassword: Schema.String,
  idempotencyKey: Schema.String
})
export type ProvisionTenantInput = typeof ProvisionTenantInput.Type

export const ProvisionTenantResult = Schema.Struct({
  tenant: Tenant,
  adminUserId: Schema.String,
  created: Schema.Boolean
})
export type ProvisionTenantResult = typeof ProvisionTenantResult.Type

export const IdpIdentity = Schema.Struct({
  subject: Schema.String,
  tenantId: Schema.String,
  email: Schema.String,
  name: Schema.String,
  roles: Schema.Array(Role)
})
export type IdpIdentity = typeof IdpIdentity.Type

export const AuditResult = Schema.Literals(["success", "failure"])
export type AuditResult = typeof AuditResult.Type

export const AuditEntry = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  actorId: Schema.String,
  actorTenantId: Schema.String,
  action: Schema.String,
  objectType: Schema.String,
  objectId: Schema.String,
  result: AuditResult,
  requestId: Schema.String,
  details: Schema.Record(Schema.String, Schema.Unknown),
  createdAtMs: Schema.Number
})
export type AuditEntry = typeof AuditEntry.Type
