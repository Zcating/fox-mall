import { randomUUID } from "node:crypto"
import { Clock, Effect, Layer } from "effect"
import { SqlError } from "effect/sql"
import { AuditService } from "../application/audit.ts"
import { authorize } from "../application/authorize.ts"
import { ConfigService } from "../application/configService.ts"
import { TenantDirectory, TenantService } from "../application/identity.ts"
import { OnboardingService } from "../application/onboarding.ts"
import { OnboardingRepo, PlatformTx, TenantTx } from "../application/ports.ts"
import { ForbiddenError, NotFoundError, PersistenceError, PolicyRejectedError, ValidationError } from "../domain/errors.ts"
import { isPlatformActor } from "../domain/identity.ts"
import type {
  ApplyMerchantInput,
  MerchantApplication,
  MerchantSummary
} from "../domain/onboarding.ts"
import { OnboardingReposLive } from "./repos/onboarding.ts"
import { CurrentSql } from "./db/Database.ts"

const slugPattern = /^[a-z0-9][a-z0-9-]{1,30}$/

const validateApply = (input: ApplyMerchantInput): Effect.Effect<void, ValidationError> =>
  Effect.gen(function*() {
    const fail = (message: string) => Effect.fail(new ValidationError({ message }))
    if (input.companyName.trim().length === 0) {
      return yield* fail("companyName is required")
    }
    if (!slugPattern.test(input.slug)) {
      return yield* fail("slug must match ^[a-z0-9][a-z0-9-]{1,30}$")
    }
    if (!input.adminEmail.includes("@")) {
      return yield* fail("adminEmail must be a valid email")
    }
    if (input.adminPassword.length < 6) {
      return yield* fail("adminPassword must be at least 6 characters")
    }
    if (input.adminName.trim().length === 0) {
      return yield* fail("adminName is required")
    }
    if (input.idempotencyKey.trim().length === 0) {
      return yield* fail("idempotencyKey is required")
    }
    if (input.qualification.licenseNo.trim().length === 0) {
      return yield* fail("qualification.licenseNo is required")
    }
    if (input.qualification.licenseType.trim().length === 0) {
      return yield* fail("qualification.licenseType is required")
    }
  })

export const OnboardingLive = Layer.effect(
  OnboardingService,
  Effect.gen(function*() {
    const repo = yield* OnboardingRepo
    const platformTx = yield* PlatformTx
    yield* TenantTx
    const audit = yield* AuditService
    const config = yield* ConfigService
    const tenantService = yield* TenantService
    const tenantDirectory = yield* TenantDirectory

    const apply: OnboardingService["Service"]["apply"] = (input) =>
      Effect.gen(function*() {
        yield* validateApply(input)
        const result = yield* tenantService.createPendingMerchant({
          slug: input.slug,
          name: input.companyName,
          adminEmail: input.adminEmail,
          adminName: input.adminName,
          adminPassword: input.adminPassword,
          idempotencyKey: input.idempotencyKey
        })
        return yield* platformTx.run(
          Effect.gen(function*() {
            const existing = yield* repo.findApplicationByTenantId(result.tenant.id)
            if (existing !== undefined) return existing
            const now = yield* Clock.currentTimeMillis
            const appId = randomUUID()
            const application: MerchantApplication = {
              id: appId,
              tenantId: result.tenant.id,
              companyName: input.companyName,
              contactEmail: input.adminEmail,
              qualification: input.qualification,
              status: "pending",
              reviewNote: null,
              reviewedBy: null,
              idempotencyKey: input.idempotencyKey,
              submittedAtMs: now,
              reviewedAtMs: null
            }
            yield* repo.insertApplication(application)
            yield* repo.upsertQualification({
              tenantId: result.tenant.id,
              licenseNo: input.qualification.licenseNo,
              licenseType: input.qualification.licenseType,
              status: "pending",
              note: null,
              updatedAtMs: now
            })
            yield* audit.record({
              tenantId: result.tenant.id,
              actorId: `applicant:${result.adminUserId}`,
              actorTenantId: result.tenant.id,
              action: "onboarding.apply",
              objectType: "merchant_application",
              objectId: appId,
              result: "success",
              requestId: `apply:${input.idempotencyKey}`,
              details: { slug: input.slug }
            })
            return application
          })
        )
      })

    const getApplication: OnboardingService["Service"]["getApplication"] = (ctx, id) =>
      Effect.gen(function*() {
        yield* authorize(audit, ctx, "onboarding.read", {
          action: "onboarding.read",
          objectType: "merchant_application",
          objectId: id,
          allowInactiveTenant: true
        })
        return yield* platformTx.run(
          Effect.gen(function*() {
            const application = yield* repo.findApplicationById(id)
            if (application === undefined) {
              return yield* new NotFoundError({ resource: "merchant_application", id })
            }
            if (!isPlatformActor(ctx.actor.roles) && ctx.actor.tenantId !== application.tenantId) {
              return yield* new ForbiddenError({ message: "cross_tenant_forbidden" })
            }
            return application
          })
        )
      })

    const listApplications: OnboardingService["Service"]["listApplications"] = (ctx, status) =>
      Effect.gen(function*() {
        yield* authorize(audit, ctx, "onboarding.read", {
          action: "onboarding.list_applications",
          objectType: "merchant_application",
          objectId: "list",
          platformOnly: true
        })
        return yield* platformTx.run(repo.listApplications(status))
      })

    const approveApplication: OnboardingService["Service"]["approveApplication"] = (ctx, id, input) =>
      Effect.gen(function*() {
        yield* authorize(audit, ctx, "onboarding.review", {
          action: "onboarding.approve",
          objectType: "merchant_application",
          objectId: id,
          platformOnly: true
        })
        return yield* platformTx.run(
          Effect.gen(function*() {
            const application = yield* repo.findApplicationById(id)
            if (application === undefined) {
              return yield* new NotFoundError({ resource: "merchant_application", id })
            }
            if (application.status === "approved") {
              const tenant = yield* tenantDirectory.findById(application.tenantId)
              if (tenant === undefined) {
                return yield* new NotFoundError({ resource: "tenant", id: application.tenantId })
              }
              return { application, tenant }
            }
            if (application.status === "rejected") {
              return yield* new PolicyRejectedError({
                code: "application_rejected",
                message: "rejected application cannot be approved"
              })
            }
            const now = yield* Clock.currentTimeMillis
            yield* tenantService.activateMerchant(ctx, application.tenantId)
            const updated = yield* repo.updateApplicationReview(
              id,
              "approved",
              input.note,
              ctx.actor.userId,
              now
            )
            const qualification = yield* repo.findQualification(application.tenantId)
            yield* repo.upsertQualification({
              tenantId: application.tenantId,
              licenseNo: qualification?.licenseNo ?? application.qualification.licenseNo,
              licenseType: qualification?.licenseType ?? application.qualification.licenseType,
              status: "verified",
              note: input.note,
              updatedAtMs: now
            })
            yield* audit.recordFor(ctx, {
              tenantId: application.tenantId,
              action: "onboarding.approve",
              objectType: "merchant_application",
              objectId: id,
              result: "success",
              details: { note: input.note }
            })
            const tenant = yield* tenantDirectory.findById(application.tenantId)
            if (tenant === undefined) {
              return yield* new NotFoundError({ resource: "tenant", id: application.tenantId })
            }
            return { application: updated, tenant }
          })
        )
      })

    const rejectApplication: OnboardingService["Service"]["rejectApplication"] = (ctx, id, input) =>
      Effect.gen(function*() {
        yield* authorize(audit, ctx, "onboarding.review", {
          action: "onboarding.reject",
          objectType: "merchant_application",
          objectId: id,
          platformOnly: true
        })
        return yield* platformTx.run(
          Effect.gen(function*() {
            const application = yield* repo.findApplicationById(id)
            if (application === undefined) {
              return yield* new NotFoundError({ resource: "merchant_application", id })
            }
            if (application.status === "approved") {
              return yield* new PolicyRejectedError({
                code: "application_already_approved",
                message: "approved application cannot be rejected"
              })
            }
            if (application.status === "rejected") {
              const tenant = yield* tenantDirectory.findById(application.tenantId)
              if (tenant === undefined) {
                return yield* new NotFoundError({ resource: "tenant", id: application.tenantId })
              }
              return { application, tenant }
            }
            const now = yield* Clock.currentTimeMillis
            yield* tenantService.rejectMerchant(ctx, application.tenantId)
            const updated = yield* repo.updateApplicationReview(
              id,
              "rejected",
              input.note,
              ctx.actor.userId,
              now
            )
            const qualification = yield* repo.findQualification(application.tenantId)
            yield* repo.upsertQualification({
              tenantId: application.tenantId,
              licenseNo: qualification?.licenseNo ?? application.qualification.licenseNo,
              licenseType: qualification?.licenseType ?? application.qualification.licenseType,
              status: "rejected",
              note: input.note,
              updatedAtMs: now
            })
            yield* audit.recordFor(ctx, {
              tenantId: application.tenantId,
              action: "onboarding.reject",
              objectType: "merchant_application",
              objectId: id,
              result: "success",
              details: { note: input.note }
            })
            const tenant = yield* tenantDirectory.findById(application.tenantId)
            if (tenant === undefined) {
              return yield* new NotFoundError({ resource: "tenant", id: application.tenantId })
            }
            return { application: updated, tenant }
          })
        )
      })

    const listMerchants: OnboardingService["Service"]["listMerchants"] = (ctx) =>
      Effect.gen(function*() {
        yield* authorize(audit, ctx, "qualification.read", {
          action: "onboarding.list_merchants",
          objectType: "merchant",
          objectId: "list",
          platformOnly: true
        })
        return yield* platformTx.run(
          Effect.gen(function*() {
            const sql = yield* CurrentSql
            if (sql === undefined) return yield* Effect.die("no active database transaction")
            const tenants = yield* tenantDirectory.listActiveMerchants()
            const summaries: Array<MerchantSummary> = []
            for (const tenant of tenants) {
              const qualification = yield* repo.findQualification(tenant.id)
              const effective = yield* config.getEffective(tenant.id)
              const shopRows = yield* sql.unsafe<{
                readonly tenant_id: string
                readonly display_name: string
                readonly logo_url: string | null
                readonly announcement: string | null
                readonly updated_by: string
                readonly updated_at_ms: number
              }>(
                `SELECT tenant_id, display_name, logo_url, announcement, updated_by,
                        updated_at_ms::double precision AS updated_at_ms
                 FROM shop_profiles WHERE tenant_id = $1`,
                [tenant.id]
              )
              const shopRow = shopRows[0]
              summaries.push({
                tenant,
                qualification: qualification ?? null,
                commissionBps: effective.commissionBps,
                settlementCycle: effective.settlementCycle,
                shop:
                  shopRow === undefined
                    ? null
                    : {
                        tenantId: shopRow.tenant_id,
                        displayName: shopRow.display_name,
                        logoUrl: shopRow.logo_url,
                        announcement: shopRow.announcement,
                        updatedBy: shopRow.updated_by,
                        updatedAtMs: shopRow.updated_at_ms
                      }
              })
            }
            return summaries.sort((a, b) => a.tenant.slug.localeCompare(b.tenant.slug))
          }).pipe(
            Effect.mapError((error) =>
              error instanceof SqlError.SqlError
                ? new PersistenceError({ message: error.message })
                : error
            )
          )
        )
      })

    const updateQualification: OnboardingService["Service"]["updateQualification"] = (ctx, tenantId, input) =>
      Effect.gen(function*() {
        yield* authorize(audit, ctx, "qualification.manage", {
          action: "qualification.update",
          objectType: "merchant_qualification",
          objectId: tenantId,
          platformOnly: true
        })
        return yield* platformTx.run(
          Effect.gen(function*() {
            const tenant = yield* tenantDirectory.findById(tenantId)
            if (tenant === undefined) {
              return yield* new NotFoundError({ resource: "tenant", id: tenantId })
            }
            const existingQualification = yield* repo.findQualification(tenantId)
            const application = yield* repo.findApplicationByTenantId(tenantId)
            const licenseNo = existingQualification?.licenseNo ?? application?.qualification.licenseNo
            const licenseType = existingQualification?.licenseType ?? application?.qualification.licenseType
            if (licenseNo === undefined || licenseType === undefined) {
              return yield* new NotFoundError({ resource: "qualification", id: tenantId })
            }
            const now = yield* Clock.currentTimeMillis
            const updated = {
              tenantId,
              licenseNo,
              licenseType,
              status: input.status,
              note: input.note,
              updatedAtMs: now
            }
            yield* repo.upsertQualification(updated)
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "qualification.update",
              objectType: "merchant_qualification",
              objectId: tenantId,
              result: "success",
              details: { status: input.status }
            })
            return updated
          })
        )
      })

    return OnboardingService.of({
      apply,
      getApplication,
      listApplications,
      approveApplication,
      rejectApplication,
      listMerchants,
      updateQualification
    })
  })
).pipe(Layer.provide(OnboardingReposLive))
