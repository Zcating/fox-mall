import { assert, describe, layer } from "@effect/vitest"
import { Clock, Effect, Layer, Schema } from "effect"
import { SqlError } from "effect/sql"
import { AuditService, AuditServiceLive } from "../src/application/audit.ts"
import { ConfigService, ConfigServiceLive } from "../src/application/configService.ts"
import { TenantDirectory, TenantService } from "../src/application/identity.ts"
import { OnboardingService } from "../src/application/onboarding.ts"
import { PlatformTx, TenantTx } from "../src/application/ports.ts"
import { ConflictError, NotFoundError, PersistenceError, type AppError } from "../src/domain/errors.ts"
import type { RequestContext, Role, Tenant, TenantStatus } from "../src/domain/identity.ts"
import type { ApplyMerchantInput } from "../src/domain/onboarding.ts"
import { requireSql } from "../src/infra/db/Database.ts"
import { OnboardingLive } from "../src/infra/onboarding.ts"
import { TestAppConfigLive, TestCoreBaseLive } from "./support/testLayers.ts"

const ConfigCoreLive = Layer.mergeAll(
  AuditServiceLive,
  ConfigServiceLive.pipe(Layer.provide(AuditServiceLive))
).pipe(Layer.provideMerge(TestCoreBaseLive), Layer.orDie)

const tagOf = (error: unknown): string => {
  if (typeof error === "object" && error !== null && "_tag" in error) {
    const tag: unknown = error._tag
    if (typeof tag === "string") return tag
  }
  return "unknown"
}

const platformTenant: Tenant = {
  id: "platform",
  slug: "platform",
  name: "Platform",
  kind: "platform",
  status: "active",
  createdAtMs: 1
}

const makeMerchantTenant = (id: string, status: TenantStatus = "active"): Tenant => ({
  id,
  slug: id,
  name: id,
  kind: "merchant",
  status,
  createdAtMs: 1
})

const platformAdminCtx: RequestContext = {
  actor: {
    userId: "pa",
    tenantId: "platform",
    email: "pa@example.com",
    name: "Platform Admin",
    roles: ["platform_admin"]
  },
  tenant: platformTenant,
  requestId: "r1"
}

const platformSupportCtx: RequestContext = {
  actor: {
    userId: "ps",
    tenantId: "platform",
    email: "ps@example.com",
    name: "Platform Support",
    roles: ["platform_support"]
  },
  tenant: platformTenant,
  requestId: "r2"
}

const merchantCtx = (
  tenantId: string,
  roles: ReadonlyArray<Role>,
  status: TenantStatus = "active"
): RequestContext => ({
  actor: {
    userId: `u-${tenantId}`,
    tenantId,
    email: `${tenantId}@example.com`,
    name: tenantId,
    roles
  },
  tenant: makeMerchantTenant(tenantId, status),
  requestId: `req-${tenantId}`
})

const merchantAdminCtx = (tenantId: string, status: TenantStatus = "active"): RequestContext =>
  merchantCtx(tenantId, ["merchant_admin"], status)

const merchantSupportCtx = (tenantId: string, status: TenantStatus = "active"): RequestContext =>
  merchantCtx(tenantId, ["merchant_support"], status)

const validApply = (slug: string, key: string): ApplyMerchantInput => ({
  companyName: `Company ${slug}`,
  slug,
  adminEmail: `admin@${slug}.test`,
  adminName: "Admin User",
  adminPassword: "secret123",
  qualification: { licenseNo: `LIC-${slug}`, licenseType: "business", expiresAtMs: null },
  idempotencyKey: key
})

describe("ConfigService", () => {
  layer(Layer.merge(ConfigCoreLive, TestAppConfigLive))("config", (it) => {
    it.effect("platform default propagates to tenant effective config", () =>
      Effect.gen(function*() {
        const config = yield* ConfigService
        const tenantTx = yield* TenantTx

        const entry = yield* config.setPlatformDefault(platformAdminCtx, "commission_bps", 800)
        assert.strictEqual(entry.key, "commission_bps")
        assert.strictEqual(entry.value, 800)

        const effective = yield* tenantTx.run("t-cfg1", config.getEffective("t-cfg1"))
        assert.strictEqual(effective.commissionBps, 800)
      })
    )

    it.effect("tenant override takes precedence and clear restores platform default", () =>
      Effect.gen(function*() {
        const config = yield* ConfigService
        const tenantTx = yield* TenantTx
        const ctx = merchantAdminCtx("t-cfg-override")

        const overridden = yield* config.setTenantOverride(ctx, "commission_bps", 1000)
        assert.strictEqual(overridden.effective.commissionBps, 1000)
        assert.strictEqual(overridden.overrides.length, 1)

        const effectiveOverridden = yield* tenantTx.run("t-cfg-override", config.getEffective("t-cfg-override"))
        assert.strictEqual(effectiveOverridden.commissionBps, 1000)

        const cleared = yield* config.clearTenantOverride(ctx, "commission_bps")
        assert.strictEqual(cleared.effective.commissionBps, 800)
        assert.strictEqual(cleared.overrides.length, 0)

        const effectiveCleared = yield* tenantTx.run("t-cfg-override", config.getEffective("t-cfg-override"))
        assert.strictEqual(effectiveCleared.commissionBps, 800)
      })
    )

    it.effect("rejects invalid values and keys with ValidationError", () =>
      Effect.gen(function*() {
        const config = yield* ConfigService

        const tooLarge = yield* Effect.flip(config.setPlatformDefault(platformAdminCtx, "commission_bps", 20000))
        assert.strictEqual(tagOf(tooLarge), "ValidationError")

        const notANumber = yield* Effect.flip(config.setPlatformDefault(platformAdminCtx, "commission_bps", "abc"))
        assert.strictEqual(tagOf(notANumber), "ValidationError")

        const badKey = yield* Effect.flip(config.setPlatformDefault(platformAdminCtx, "no_such_key", 1))
        assert.strictEqual(tagOf(badKey), "ValidationError")
      })
    )

    it.effect("merchant support cannot write overrides and the rejection is audited", () =>
      Effect.gen(function*() {
        const config = yield* ConfigService
        const audit = yield* AuditService
        const supportCtx = merchantSupportCtx("t-cfg-support")

        const error = yield* Effect.flip(config.setTenantOverride(supportCtx, "commission_bps", 100))
        assert.strictEqual(tagOf(error), "ForbiddenError")

        const logs = yield* audit.listPlatform(platformAdminCtx, {
          tenantId: "t-cfg-support",
          action: "config.set_override",
          limit: 10
        })
        assert.isTrue(logs.some((entry) => entry.result === "failure"))
      })
    )

    it.effect("platform admin can set an override on another tenant via the tenant slot", () =>
      Effect.gen(function*() {
        const config = yield* ConfigService
        const crossCtx: RequestContext = {
          actor: platformAdminCtx.actor,
          tenant: makeMerchantTenant("t-cfg-cross"),
          requestId: "r-cross"
        }

        const result = yield* config.setTenantOverride(crossCtx, "commission_bps", 900)
        assert.strictEqual(result.effective.commissionBps, 900)
      })
    )

    it.effect("updates for settlement_cycle, refund_policy and coupon_rules affect effective config", () =>
      Effect.gen(function*() {
        const config = yield* ConfigService

        yield* config.setPlatformDefault(platformAdminCtx, "settlement_cycle", "T+0")
        yield* config.setPlatformDefault(platformAdminCtx, "refund_policy", {
          allowPartialRefund: false,
          restockOnFullRefund: true,
          restockOnPartialRefund: true,
          fulfillmentTimeoutSeconds: 100,
          paymentTimeoutSeconds: 50
        })
        yield* config.setPlatformDefault(platformAdminCtx, "coupon_rules", { enabled: false, coupons: [] })

        const view = yield* config.getConfigView(platformAdminCtx, "t-cfg-keys")
        assert.strictEqual(view.effective.settlementCycle, "T+0")
        assert.strictEqual(view.effective.refundPolicy.allowPartialRefund, false)
        assert.strictEqual(view.effective.refundPolicy.fulfillmentTimeoutSeconds, 100)
        assert.strictEqual(view.effective.couponRules.enabled, false)
        assert.strictEqual(view.effective.couponRules.coupons.length, 0)
      })
    )

    it.effect("merchant support can read the config view for its own tenant", () =>
      Effect.gen(function*() {
        const config = yield* ConfigService
        const view = yield* config.getConfigView(merchantSupportCtx("t-cfg-read"), "t-cfg-read")
        assert.strictEqual(view.effective.commissionBps, 800)
        assert.isTrue(view.defaults.length > 0)
      })
    )
  })
})

interface TenantRow {
  readonly id: string
  readonly slug: string
  readonly name: string
  readonly kind: string
  readonly status: string
  readonly created_at_ms: number
}

const tenantRowSchema = Schema.Struct({
  id: Schema.String,
  slug: Schema.String,
  name: Schema.String,
  kind: Schema.Literals(["platform", "merchant"]),
  status: Schema.Literals(["pending", "active", "suspended", "rejected"]),
  created_at_ms: Schema.Number
})


const toTenant = (row: unknown): Tenant => {
  const decoded = Schema.decodeUnknownSync(tenantRowSchema)(row)
  return {
    id: decoded.id,
    slug: decoded.slug,
    name: decoded.name,
    kind: decoded.kind,
    status: decoded.status,
    createdAtMs: decoded.created_at_ms
  }
}

const runTx = <A>(
  tx: PlatformTx["Service"],
  effect: Effect.Effect<A, SqlError.SqlError | AppError, never>
): Effect.Effect<A, AppError> =>
  tx.run(effect).pipe(
    Effect.mapError((error): AppError =>
      error instanceof SqlError.SqlError ? new PersistenceError({ message: error.message }) : error
    )
  )

const TenantServiceMock = Layer.effect(
  TenantService,
  Effect.gen(function*() {
    const tx = yield* PlatformTx

    const service: TenantService["Service"] = {
      provisionByPlatform: () => Effect.die("provisionByPlatform is not used in onboarding tests"),
      createPendingMerchant: (input) =>
        runTx(tx, 
          Effect.gen(function*() {
            const sql = yield* requireSql
            const byKey = yield* sql<TenantRow>`
              SELECT id, slug, name, kind, status, created_at_ms::double precision AS created_at_ms FROM tenants WHERE provision_key = ${input.idempotencyKey}
            `
            const existingByKey = byKey[0]
            if (existingByKey !== undefined) {
              const tenant = toTenant(existingByKey)
              return { tenant, adminUserId: `u-${tenant.slug}`, created: false }
            }
            const bySlug = yield* sql<TenantRow>`
              SELECT id, slug, name, kind, status, created_at_ms::double precision AS created_at_ms FROM tenants WHERE slug = ${input.slug}
            `
            if (bySlug[0] !== undefined) {
              return yield* Effect.fail(
                new ConflictError({ message: `tenant slug already exists: ${input.slug}` })
              )
            }
            const now = yield* Clock.currentTimeMillis
            const tenant: Tenant = {
              id: `t-${input.slug}`,
              slug: input.slug,
              name: input.name,
              kind: "merchant",
              status: "pending",
              createdAtMs: now
            }
            yield* sql`
              INSERT INTO tenants (id, slug, name, kind, status, provision_key, created_at_ms, updated_at_ms)
              VALUES (${tenant.id}, ${tenant.slug}, ${tenant.name}, ${tenant.kind}, ${tenant.status}, ${input.idempotencyKey}, ${now}, ${now})
            `
            return { tenant, adminUserId: `u-${input.slug}`, created: true }
          })
        ),
      activateMerchant: (_ctx, tenantId) =>
        runTx(tx, 
          Effect.gen(function*() {
            const sql = yield* requireSql
            const now = yield* Clock.currentTimeMillis
            const rows = yield* sql<TenantRow>`
              UPDATE tenants SET status = 'active', updated_at_ms = ${now}
              WHERE id = ${tenantId}
              RETURNING id, slug, name, kind, status, created_at_ms::double precision AS created_at_ms
            `
            const row = rows[0]
            if (row === undefined) {
              return yield* Effect.fail(new NotFoundError({ resource: "tenant", id: tenantId }))
            }
            return toTenant(row)
          })
        ),
      rejectMerchant: (_ctx, tenantId) =>
        runTx(tx, 
          Effect.gen(function*() {
            const sql = yield* requireSql
            const now = yield* Clock.currentTimeMillis
            const rows = yield* sql<TenantRow>`
              UPDATE tenants SET status = 'rejected', updated_at_ms = ${now}
              WHERE id = ${tenantId}
              RETURNING id, slug, name, kind, status, created_at_ms::double precision AS created_at_ms
            `
            const row = rows[0]
            if (row === undefined) {
              return yield* Effect.fail(new NotFoundError({ resource: "tenant", id: tenantId }))
            }
            return toTenant(row)
          })
        ),
      listTenants: () =>
        runTx(tx, 
          Effect.gen(function*() {
            const sql = yield* requireSql
            const rows = yield* sql<TenantRow>`
              SELECT id, slug, name, kind, status, created_at_ms::double precision AS created_at_ms FROM tenants ORDER BY slug ASC
            `
            return rows.map(toTenant)
          })
        )
    }

    return TenantService.of(service)
  })
)

const TenantDirectoryMock = Layer.effect(
  TenantDirectory,
  Effect.gen(function*() {
    const tx = yield* PlatformTx
    const directory: TenantDirectory["Service"] = {
      listActiveMerchants: () =>
        runTx(tx, 
          Effect.gen(function*() {
            const sql = yield* requireSql
            const rows = yield* sql<TenantRow>`
              SELECT id, slug, name, kind, status, created_at_ms::double precision AS created_at_ms FROM tenants
              WHERE kind = 'merchant' AND status = 'active'
              ORDER BY slug ASC
            `
            return rows.map(toTenant)
          })
        ),
      findBySlug: (slug) =>
        runTx(tx, 
          Effect.gen(function*() {
            const sql = yield* requireSql
            const rows = yield* sql<TenantRow>`
              SELECT id, slug, name, kind, status, created_at_ms::double precision AS created_at_ms FROM tenants WHERE slug = ${slug}
            `
            const row = rows[0]
            return row === undefined ? undefined : toTenant(row)
          })
        ),
      findById: (id) =>
        runTx(tx, 
          Effect.gen(function*() {
            const sql = yield* requireSql
            const rows = yield* sql<TenantRow>`
              SELECT id, slug, name, kind, status, created_at_ms::double precision AS created_at_ms FROM tenants WHERE id = ${id}
            `
            const row = rows[0]
            return row === undefined ? undefined : toTenant(row)
          })
        )
    }
    return TenantDirectory.of(directory)
  })
)

const OnboardingTestLive = OnboardingLive.pipe(
  Layer.provide(Layer.merge(TenantServiceMock, TenantDirectoryMock)),
  Layer.provideMerge(ConfigCoreLive),
  Layer.provideMerge(TestAppConfigLive),
  Layer.orDie
)

const readTenantStatus = (tx: PlatformTx["Service"], id: string) =>
  tx.run(
    Effect.gen(function*() {
      const sql = yield* requireSql
      const rows = yield* sql<{ readonly status: string }>`
        SELECT status FROM tenants WHERE id = ${id}
      `
      return rows[0]?.status
    })
  )

const countTenantsBySlug = (tx: PlatformTx["Service"], slug: string) =>
  tx.run(
    Effect.gen(function*() {
      const sql = yield* requireSql
      const rows = yield* sql<{ readonly total: number }>`
        SELECT count(*)::int AS total FROM tenants WHERE slug = ${slug}
      `
      return rows[0]?.total ?? 0
    })
  )

const readQualificationRow = (tx: PlatformTx["Service"], tenantId: string) =>
  tx.run(
    Effect.gen(function*() {
      const sql = yield* requireSql
      const rows = yield* sql<{
        readonly status: string
        readonly license_no: string
        readonly license_type: string
        readonly note: string | null
      }>`
        SELECT status, license_no, license_type, note FROM merchant_qualifications WHERE tenant_id = ${tenantId}
      `
      return rows[0]
    })
  )

const seedTenant = (tx: PlatformTx["Service"], id: string, slug: string) =>
  tx.run(
    Effect.gen(function*() {
      const sql = yield* requireSql
      yield* sql`
        INSERT INTO tenants (id, slug, name, kind, status, provision_key, created_at_ms, updated_at_ms)
        VALUES (${id}, ${slug}, ${slug}, 'merchant', 'active', NULL, 1, 1)
      `
    })
  )

describe("OnboardingService", () => {
  layer(OnboardingTestLive)("onboarding", (it) => {
    it.effect("apply creates pending application, tenant, qualification and audit entry", () =>
      Effect.gen(function*() {
        const onboarding = yield* OnboardingService
        const audit = yield* AuditService
        const tx = yield* PlatformTx

        const application = yield* onboarding.apply(validApply("acme", "key-acme"))
        assert.strictEqual(application.status, "pending")
        assert.strictEqual(application.tenantId, "t-acme")
        assert.strictEqual(application.companyName, "Company acme")
        assert.strictEqual(application.contactEmail, "admin@acme.test")
        assert.strictEqual(application.qualification.licenseNo, "LIC-acme")
        assert.strictEqual(application.reviewNote, null)
        assert.strictEqual(application.reviewedBy, null)
        assert.strictEqual(application.reviewedAtMs, null)
        assert.strictEqual(application.idempotencyKey, "key-acme")
        assert.isNumber(application.submittedAtMs)

        assert.strictEqual(yield* readTenantStatus(tx, "t-acme"), "pending")

        const qualification = yield* readQualificationRow(tx, "t-acme")
        assert.strictEqual(qualification?.status, "pending")
        assert.strictEqual(qualification?.license_no, "LIC-acme")
        assert.strictEqual(qualification?.license_type, "business")

        const logs = yield* audit.listPlatform(platformAdminCtx, {
          tenantId: "t-acme",
          action: "onboarding.apply",
          limit: 10
        })
        assert.strictEqual(logs.length, 1)
        assert.strictEqual(logs[0]?.actorId, "applicant:u-acme")
        assert.strictEqual(logs[0]?.actorTenantId, "t-acme")
        assert.strictEqual(logs[0]?.objectType, "merchant_application")
        assert.strictEqual(logs[0]?.objectId, application.id)
        assert.strictEqual(logs[0]?.result, "success")
        assert.strictEqual(logs[0]?.requestId, "apply:key-acme")
      })
    )

    it.effect("apply is idempotent for the same idempotency key", () =>
      Effect.gen(function*() {
        const onboarding = yield* OnboardingService
        const tx = yield* PlatformTx

        const first = yield* onboarding.apply(validApply("idem", "key-idem"))
        const second = yield* onboarding.apply(validApply("idem", "key-idem"))
        assert.strictEqual(second.id, first.id)
        assert.strictEqual(second.tenantId, first.tenantId)
        assert.strictEqual(yield* countTenantsBySlug(tx, "idem"), 1)
      })
    )

    it.effect("apply with a different key for an existing slug fails with ConflictError", () =>
      Effect.gen(function*() {
        const onboarding = yield* OnboardingService
        const error = yield* Effect.flip(onboarding.apply(validApply("idem", "key-idem-other")))
        assert.strictEqual(tagOf(error), "ConflictError")
      })
    )

    it.effect("apply validates input fields", () =>
      Effect.gen(function*() {
        const onboarding = yield* OnboardingService
        const badSlug = yield* Effect.flip(onboarding.apply({ ...validApply("Bad Slug", "k1") }))
        assert.strictEqual(tagOf(badSlug), "ValidationError")
        const shortPassword = yield* Effect.flip(
          onboarding.apply({ ...validApply("valid-slug", "k2"), adminPassword: "123" })
        )
        assert.strictEqual(tagOf(shortPassword), "ValidationError")
        const badEmail = yield* Effect.flip(
          onboarding.apply({ ...validApply("valid-slug", "k3"), adminEmail: "not-an-email" })
        )
        assert.strictEqual(tagOf(badEmail), "ValidationError")
        const emptyCompany = yield* Effect.flip(
          onboarding.apply({ ...validApply("valid-slug", "k4"), companyName: "  " })
        )
        assert.strictEqual(tagOf(emptyCompany), "ValidationError")
        const missingLicense = yield* Effect.flip(
          onboarding.apply({
            ...validApply("valid-slug", "k5"),
            qualification: { licenseNo: "", licenseType: "business", expiresAtMs: null }
          })
        )
        assert.strictEqual(tagOf(missingLicense), "ValidationError")
        const emptyKey = yield* Effect.flip(onboarding.apply({ ...validApply("valid-slug", " ") }))
        assert.strictEqual(tagOf(emptyKey), "ValidationError")
      })
    )

    it.effect("approve activates tenant, verifies qualification, audits and is idempotent", () =>
      Effect.gen(function*() {
        const onboarding = yield* OnboardingService
        const audit = yield* AuditService
        const tx = yield* PlatformTx

        const application = yield* onboarding.apply(validApply("beta", "key-beta"))
        const approved = yield* onboarding.approveApplication(platformAdminCtx, application.id, { note: "looks good" })

        assert.strictEqual(approved.application.status, "approved")
        assert.strictEqual(approved.application.reviewNote, "looks good")
        assert.strictEqual(approved.application.reviewedBy, "pa")
        assert.isNumber(approved.application.reviewedAtMs)
        assert.strictEqual(approved.tenant.status, "active")
        assert.strictEqual(approved.tenant.id, "t-beta")

        assert.strictEqual(yield* readTenantStatus(tx, "t-beta"), "active")
        const qualification = yield* readQualificationRow(tx, "t-beta")
        assert.strictEqual(qualification?.status, "verified")
        assert.strictEqual(qualification?.license_no, "LIC-beta")
        assert.strictEqual(qualification?.note, "looks good")

        const applyLogs = yield* audit.listPlatform(platformAdminCtx, {
          tenantId: "t-beta",
          action: "onboarding.apply",
          limit: 10
        })
        assert.isTrue(applyLogs.length >= 1)
        const approveLogs = yield* audit.listPlatform(platformAdminCtx, {
          tenantId: "t-beta",
          action: "onboarding.approve",
          limit: 10
        })
        assert.strictEqual(approveLogs.length, 1)
        assert.strictEqual(approveLogs[0]?.result, "success")
        assert.strictEqual(approveLogs[0]?.objectId, application.id)

        const again = yield* onboarding.approveApplication(platformAdminCtx, application.id, { note: "again" })
        assert.strictEqual(again.application.id, application.id)
        assert.strictEqual(again.application.status, "approved")
        assert.strictEqual(again.application.reviewNote, "looks good")
        assert.strictEqual(again.tenant.status, "active")
      })
    )

    it.effect("reject marks tenant and qualification rejected and blocks later approval", () =>
      Effect.gen(function*() {
        const onboarding = yield* OnboardingService
        const audit = yield* AuditService
        const tx = yield* PlatformTx

        const application = yield* onboarding.apply(validApply("gamma", "key-gamma"))
        const rejected = yield* onboarding.rejectApplication(platformAdminCtx, application.id, { note: "incomplete" })

        assert.strictEqual(rejected.application.status, "rejected")
        assert.strictEqual(rejected.application.reviewNote, "incomplete")
        assert.strictEqual(rejected.tenant.status, "rejected")
        assert.strictEqual(yield* readTenantStatus(tx, "t-gamma"), "rejected")

        const qualification = yield* readQualificationRow(tx, "t-gamma")
        assert.strictEqual(qualification?.status, "rejected")
        assert.strictEqual(qualification?.note, "incomplete")

        const rejectLogs = yield* audit.listPlatform(platformAdminCtx, {
          tenantId: "t-gamma",
          action: "onboarding.reject",
          limit: 10
        })
        assert.strictEqual(rejectLogs.length, 1)

        const approveAfterReject = yield* Effect.flip(
          onboarding.approveApplication(platformAdminCtx, application.id, { note: null })
        )
        assert.strictEqual(tagOf(approveAfterReject), "PolicyRejectedError")

        const again = yield* onboarding.rejectApplication(platformAdminCtx, application.id, { note: null })
        assert.strictEqual(again.application.status, "rejected")
      })
    )

    it.effect("reject after approval fails with PolicyRejectedError", () =>
      Effect.gen(function*() {
        const onboarding = yield* OnboardingService
        const applications = yield* onboarding.listApplications(platformAdminCtx, "approved")
        const approved = applications.find((candidate) => candidate.tenantId === "t-beta")
        assert.isDefined(approved)
        if (approved === undefined) return
        const error = yield* Effect.flip(
          onboarding.rejectApplication(platformAdminCtx, approved.id, { note: null })
        )
        assert.strictEqual(tagOf(error), "PolicyRejectedError")
      })
    )

    it.effect("approve of an unknown application fails with NotFoundError", () =>
      Effect.gen(function*() {
        const onboarding = yield* OnboardingService
        const error = yield* Effect.flip(
          onboarding.approveApplication(platformAdminCtx, "missing-id", { note: null })
        )
        assert.strictEqual(tagOf(error), "NotFoundError")
      })
    )

    it.effect("getApplication allows the applicant on a pending tenant and platforms, forbids other merchants", () =>
      Effect.gen(function*() {
        const onboarding = yield* OnboardingService
        const applications = yield* onboarding.listApplications(platformAdminCtx, "pending")
        const acme = applications.find((candidate) => candidate.tenantId === "t-acme")
        assert.isDefined(acme)
        if (acme === undefined) return

        const applicant = merchantAdminCtx("t-acme", "pending")
        const fetched = yield* onboarding.getApplication(applicant, acme.id)
        assert.strictEqual(fetched.id, acme.id)

        const byPlatform = yield* onboarding.getApplication(platformSupportCtx, acme.id)
        assert.strictEqual(byPlatform.id, acme.id)

        const otherMerchant = merchantAdminCtx("t-other", "active")
        const forbidden = yield* Effect.flip(onboarding.getApplication(otherMerchant, acme.id))
        assert.strictEqual(tagOf(forbidden), "ForbiddenError")

        const missing = yield* Effect.flip(onboarding.getApplication(platformAdminCtx, "no-such-app"))
        assert.strictEqual(tagOf(missing), "NotFoundError")
      })
    )

    it.effect("listApplications is platform only and supports status filter", () =>
      Effect.gen(function*() {
        const onboarding = yield* OnboardingService

        const forbidden = yield* Effect.flip(
          onboarding.listApplications(merchantAdminCtx("t-acme", "pending"), undefined)
        )
        assert.strictEqual(tagOf(forbidden), "ForbiddenError")

        const pending = yield* onboarding.listApplications(platformSupportCtx, "pending")
        assert.isTrue(pending.some((candidate) => candidate.tenantId === "t-acme"))
        assert.isFalse(pending.some((candidate) => candidate.tenantId === "t-beta"))
        assert.isTrue(pending.every((candidate) => candidate.status === "pending"))

        const approved = yield* onboarding.listApplications(platformSupportCtx, "approved")
        assert.isTrue(approved.some((candidate) => candidate.tenantId === "t-beta"))
        assert.isTrue(approved.every((candidate) => candidate.status === "approved"))

        const all = yield* onboarding.listApplications(platformAdminCtx, undefined)
        assert.isTrue(all.length >= 3)
      })
    )

    it.effect("listMerchants returns active merchants with qualification and effective config", () =>
      Effect.gen(function*() {
        const onboarding = yield* OnboardingService
        const config = yield* ConfigService

        const forbidden = yield* Effect.flip(onboarding.listMerchants(merchantAdminCtx("t-beta", "active")))
        assert.strictEqual(tagOf(forbidden), "ForbiddenError")

        yield* config.setPlatformDefault(platformAdminCtx, "commission_bps", 700)

        const summaries = yield* onboarding.listMerchants(platformAdminCtx)
        const beta = summaries.find((summary) => summary.tenant.id === "t-beta")
        assert.isDefined(beta)
        if (beta === undefined) return
        assert.strictEqual(beta.tenant.status, "active")
        assert.strictEqual(beta.qualification?.status, "verified")
        assert.strictEqual(beta.qualification?.licenseNo, "LIC-beta")
        assert.strictEqual(beta.commissionBps, 700)
        assert.strictEqual(beta.settlementCycle, "T+1")
        assert.isNull(beta.shop)
        assert.isFalse(summaries.some((summary) => summary.tenant.id === "t-gamma"))
        assert.isFalse(summaries.some((summary) => summary.tenant.id === "t-acme"))
      })
    )

    it.effect("updateQualification updates status and note, audits, and enforces permissions", () =>
      Effect.gen(function*() {
        const onboarding = yield* OnboardingService
        const audit = yield* AuditService
        const tx = yield* PlatformTx

        const verified = yield* onboarding.updateQualification(platformAdminCtx, "t-beta", {
          status: "verified",
          note: "renewed"
        })
        assert.strictEqual(verified.tenantId, "t-beta")
        assert.strictEqual(verified.status, "verified")
        assert.strictEqual(verified.note, "renewed")
        assert.strictEqual(verified.licenseNo, "LIC-beta")
        assert.strictEqual(verified.licenseType, "business")

        const rejected = yield* onboarding.updateQualification(platformAdminCtx, "t-beta", {
          status: "rejected",
          note: "expired"
        })
        assert.strictEqual(rejected.status, "rejected")
        const row = yield* readQualificationRow(tx, "t-beta")
        assert.strictEqual(row?.status, "rejected")
        assert.strictEqual(row?.note, "expired")

        const logs = yield* audit.listPlatform(platformAdminCtx, {
          tenantId: "t-beta",
          action: "qualification.update",
          limit: 10
        })
        assert.strictEqual(logs.length, 2)
        assert.isTrue(logs.every((entry) => entry.result === "success"))

        const merchantForbidden = yield* Effect.flip(
          onboarding.updateQualification(merchantAdminCtx("t-beta"), "t-beta", { status: "verified", note: null })
        )
        assert.strictEqual(tagOf(merchantForbidden), "ForbiddenError")

        const supportForbidden = yield* Effect.flip(
          onboarding.updateQualification(platformSupportCtx, "t-beta", { status: "verified", note: null })
        )
        assert.strictEqual(tagOf(supportForbidden), "ForbiddenError")

        const missingTenant = yield* Effect.flip(
          onboarding.updateQualification(platformAdminCtx, "t-nope", { status: "verified", note: null })
        )
        assert.strictEqual(tagOf(missingTenant), "NotFoundError")

        yield* seedTenant(tx, "t-seeded", "seeded")
        const missingQualification = yield* Effect.flip(
          onboarding.updateQualification(platformAdminCtx, "t-seeded", { status: "verified", note: null })
        )
        assert.strictEqual(tagOf(missingQualification), "NotFoundError")
      })
    )
  })
})
