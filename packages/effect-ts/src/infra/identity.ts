import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import { Clock, Context, Effect, Layer, Redacted, Schema } from "effect"
import { AppConfig } from "../config/AppConfig.ts"
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PolicyRejectedError,
  TenantNotResolvedError,
  UnauthorizedError,
  ValidationError,
  type AppError
} from "../domain/errors.ts"
import { PLATFORM_TENANT_ID, Role, resolveTenantSlug } from "../domain/identity.ts"
import type {
  Actor,
  IdpIdentity,
  LoginResponse,
  ProvisionTenantResult,
  RegisterCustomerInput,
  RequestContext,
  Tenant
} from "../domain/identity.ts"
import { AuditService } from "../application/audit.ts"
import { authorize } from "../application/authorize.ts"
import {
  AuthService,
  IdpAdapter,
  SessionTokens,
  TenantDirectory,
  TenantResolver,
  TenantService,
  type SessionPayload
} from "../application/identity.ts"
import { IdpRepo, PlatformTx, TenantsRepo, UsersRepo } from "../application/ports.ts"
import { IdentityReposLive } from "./repos/identity.ts"

const decodeRoles = (value: unknown): ReadonlyArray<Role> =>
  Schema.decodeUnknownSync(Schema.Array(Role))(value)

const tokenPayloadSchema = Schema.Struct({
  sub: Schema.String,
  tid: Schema.String,
  exp: Schema.Number,
  roles: Schema.Array(Role)
})

interface TokenPayload {
  readonly sub: string
  readonly tid: string
  readonly exp: number
  readonly roles: ReadonlyArray<Role>
}

const decodeTokenPayload = (part: string): TokenPayload | undefined => {
  try {
    const json = Buffer.from(part, "base64url").toString("utf8")
    const raw: unknown = JSON.parse(json)
    return Schema.decodeUnknownSync(tokenPayloadSchema)(raw)
  } catch {
    return undefined
  }
}

const signPart = (secret: string, part: string): string =>
  createHmac("sha256", secret).update(part).digest("hex")

const constantTimeEqual = (left: string, right: string): boolean => {
  const a = Buffer.from(left, "utf8")
  const b = Buffer.from(right, "utf8")
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

const hashPassword = (password: string): string =>
  createHash("sha256").update(password).digest("hex")

const slugPattern = /^[a-z0-9][a-z0-9-]{1,30}$/

interface MerchantAdminInput {
  readonly slug: string
  readonly name: string
  readonly adminEmail: string
  readonly adminName: string
  readonly adminPassword: string
  readonly idempotencyKey: string
}

const validateMerchantInput = (input: MerchantAdminInput): Effect.Effect<void, ValidationError> => {
  if (!slugPattern.test(input.slug)) {
    return Effect.fail(new ValidationError({ message: "invalid tenant slug" }))
  }
  if (input.name.trim().length === 0) {
    return Effect.fail(new ValidationError({ message: "tenant name is required" }))
  }
  if (!input.adminEmail.includes("@")) {
    return Effect.fail(new ValidationError({ message: "invalid admin email" }))
  }
  if (input.adminPassword.length < 6) {
    return Effect.fail(new ValidationError({ message: "admin password must be at least 6 characters" }))
  }
  return Effect.void
}

export const IdentityLive = Layer.effectContext(
  Effect.gen(function*() {
    const platformTx = yield* PlatformTx
    const audit = yield* AuditService
    const config = yield* AppConfig
    const tenants = yield* TenantsRepo
    const idpRepo = yield* IdpRepo
    const users = yield* UsersRepo

    const sessionSecret = Redacted.value(config.sessionSecret)
    const sessionTtlSeconds = config.sessionTtlSeconds

    const tokens = SessionTokens.of({
      issue: (payload) =>
        Effect.gen(function*() {
          const nowMs = yield* Clock.currentTimeMillis
          const expiresAtMs = nowMs + sessionTtlSeconds * 1000
          const body = JSON.stringify({
            sub: payload.userId,
            tid: payload.tenantId,
            exp: expiresAtMs,
            roles: payload.roles
          })
          const part = Buffer.from(body, "utf8").toString("base64url")
          const signature = signPart(sessionSecret, part)
          return { token: `${part}.${signature}`, expiresAtMs }
        }),
      verify: (token) =>
        Effect.gen(function*() {
          const parts = token.split(".")
          if (parts.length !== 2) {
            return yield* new UnauthorizedError({ message: "invalid token" })
          }
          const part = parts[0]
          const signature = parts[1]
          if (part === undefined || signature === undefined || part.length === 0 || signature.length === 0) {
            return yield* new UnauthorizedError({ message: "invalid token" })
          }
          const expected = signPart(sessionSecret, part)
          if (!constantTimeEqual(signature, expected)) {
            return yield* new UnauthorizedError({ message: "invalid token signature" })
          }
          const payload = decodeTokenPayload(part)
          if (payload === undefined) {
            return yield* new UnauthorizedError({ message: "invalid token payload" })
          }
          const nowMs = yield* Clock.currentTimeMillis
          if (payload.exp <= nowMs) {
            return yield* new UnauthorizedError({ message: "token expired" })
          }
          const sessionPayload: SessionPayload = {
            userId: payload.sub,
            tenantId: payload.tid,
            roles: payload.roles
          }
          return sessionPayload
        })
    })

    const idp = IdpAdapter.of({
      name: "mock",
      signIn: (input) =>
        Effect.gen(function*() {
          const row = yield* idpRepo.findByUsername(input.username.trim().toLowerCase())
          if (row === undefined) {
            return yield* new UnauthorizedError({ message: "invalid credentials" })
          }
          if (row.disabled) {
            return yield* new UnauthorizedError({ message: "account disabled" })
          }
          if (!constantTimeEqual(hashPassword(input.password), row.passwordHash)) {
            return yield* new UnauthorizedError({ message: "invalid credentials" })
          }
          const roles = decodeRoles(row.roles)
          const identity: IdpIdentity = {
            subject: row.subject,
            tenantId: row.tenantId,
            email: row.email,
            name: row.name,
            roles
          }
          return identity
        }),
      createIdentity: (input) =>
        Effect.gen(function*() {
          const subject = `sub_${randomUUID()}`
          const nowMs = yield* Clock.currentTimeMillis
          yield* idpRepo.insertIdentity({
            id: randomUUID(),
            tenantId: input.tenantId,
            username: input.username.trim().toLowerCase(),
            passwordHash: hashPassword(input.password),
            subject,
            email: input.email,
            name: input.name,
            roles: input.roles,
            createdAtMs: nowMs
          })
          return { subject }
        })
    })

    const tenantResolver = TenantResolver.of({
      resolveActive: (tenantSlug, host) =>
        Effect.gen(function*() {
          const slug = resolveTenantSlug({ headerSlug: tenantSlug, host })
          if (slug === undefined) {
            return yield* new TenantNotResolvedError({ message: "tenant could not be resolved from the request" })
          }
          const tenant = yield* platformTx.run(tenants.findBySlug(slug))
          if (tenant === undefined) {
            return yield* new NotFoundError({ resource: "tenant", id: slug })
          }
          if (tenant.status !== "active" || tenant.kind !== "merchant") {
            return yield* new ForbiddenError({ message: "tenant_not_active" })
          }
          return tenant
        }),
      resolveAny: (tenantSlug, host, fallbackTenantId) =>
        Effect.gen(function*() {
          const slug = resolveTenantSlug({ headerSlug: tenantSlug, host })
          if (slug === undefined) {
            if (fallbackTenantId === undefined) {
              return yield* new TenantNotResolvedError({ message: "tenant could not be resolved from the request" })
            }
            const byId = yield* platformTx.run(tenants.findById(fallbackTenantId))
            if (byId === undefined) {
              return yield* new NotFoundError({ resource: "tenant", id: fallbackTenantId })
            }
            return byId
          }
          const bySlug = yield* platformTx.run(tenants.findBySlug(slug))
          if (bySlug === undefined) {
            return yield* new NotFoundError({ resource: "tenant", id: slug })
          }
          return bySlug
        })
    })

    const tenantDirectory = TenantDirectory.of({
      listActiveMerchants: () =>
        platformTx
          .run(tenants.list())
          .pipe(
            Effect.map((all) =>
              all.filter((tenant) => tenant.kind === "merchant" && tenant.status === "active")
            )
          ),
      findBySlug: (slug) => platformTx.run(tenants.findBySlug(slug)),
      findById: (id) => platformTx.run(tenants.findById(id))
    })

    const validateCustomerInput = (input: RegisterCustomerInput) =>
      Effect.gen(function*() {
        const email = input.email.trim()
        const name = input.name.trim()
        if (!email.includes("@")) {
          return yield* new ValidationError({ message: "invalid email" })
        }
        if (name.length === 0) {
          return yield* new ValidationError({ message: "name is required" })
        }
        if (input.password.length < 6) {
          return yield* new ValidationError({ message: "password must be at least 6 characters" })
        }
        return { email, name }
      })

    const createCustomer = (
      validated: { readonly email: string; readonly name: string },
      password: string,
      tenantId: string,
      requestId: string
    ): Effect.Effect<Actor, AppError> =>
      Effect.gen(function*() {
        const { email, name } = validated
        const username = email.toLowerCase()
        const existing = yield* platformTx.run(idpRepo.findByUsername(username))
        if (existing !== undefined) {
          return yield* new ConflictError({ message: "email already registered" })
        }
        return yield* platformTx.run(
          Effect.gen(function*() {
            const identity = yield* idp.createIdentity({
              tenantId,
              username,
              password,
              email,
              name,
              roles: ["customer"]
            })
            const nowMs = yield* Clock.currentTimeMillis
            const user = yield* users.insert({
              id: randomUUID(),
              tenantId,
              subject: identity.subject,
              email,
              name,
              roles: ["customer"],
              createdAtMs: nowMs
            })
            yield* audit.record({
              tenantId,
              actorId: user.userId,
              actorTenantId: tenantId,
              action: "customer.register",
              objectType: "customer",
              objectId: user.userId,
              result: "success",
              requestId,
              details: { email }
            })
            const actor: Actor = {
              userId: user.userId,
              tenantId,
              email,
              name,
              roles: ["customer"]
            }
            return actor
          })
        )
      })

    const auth = AuthService.of({
      login: (input) =>
        platformTx.run(
          Effect.gen(function*() {
            const identity = yield* idp.signIn(input)
            let actor = yield* users.findBySubject(identity.subject)
            if (actor === undefined) {
              const nowMs = yield* Clock.currentTimeMillis
              actor = yield* users.insert({
                id: randomUUID(),
                tenantId: identity.tenantId,
                subject: identity.subject,
                email: identity.email,
                name: identity.name,
                roles: identity.roles,
                createdAtMs: nowMs
              })
            }
            const tenant = yield* tenants.findById(actor.tenantId)
            if (tenant === undefined) {
              return yield* new UnauthorizedError({ message: "account tenant not found" })
            }
            const issued = yield* tokens.issue({
              userId: actor.userId,
              tenantId: actor.tenantId,
              roles: actor.roles
            })
            const response: LoginResponse = {
              token: issued.token,
              expiresAtMs: issued.expiresAtMs,
              actor,
              tenant
            }
            return response
          })
        ),
      registerCustomer: (meta, input) =>
        Effect.gen(function*() {
          const validated = yield* validateCustomerInput(input)
          const tenant = yield* tenantResolver.resolveActive(meta.tenantSlug, meta.host)
          return yield* createCustomer(validated, input.password, tenant.id, meta.requestId)
        }),
      registerStorefrontCustomer: (input, requestId) =>
        Effect.gen(function*() {
          const validated = yield* validateCustomerInput(input)
          return yield* createCustomer(
            validated,
            input.password,
            PLATFORM_TENANT_ID,
            requestId ?? randomUUID()
          )
        }),
      authenticate: (meta, options) =>
        Effect.gen(function*() {
          const authorization = meta.authorization
          if (authorization === undefined) {
            return yield* new UnauthorizedError({ message: "missing authorization header" })
          }
          const trimmed = authorization.trim()
          if (!trimmed.toLowerCase().startsWith("bearer ")) {
            return yield* new UnauthorizedError({ message: "invalid authorization scheme" })
          }
          const token = trimmed.slice(7).trim()
          if (token.length === 0) {
            return yield* new UnauthorizedError({ message: "missing bearer token" })
          }
          const payload = yield* tokens.verify(token)
          return yield* platformTx.run(
            Effect.gen(function*() {
              const actor = yield* users.findById(payload.userId)
              if (actor === undefined) {
                return yield* new UnauthorizedError({ message: "actor not found" })
              }
              const homeTenant = yield* tenants.findById(actor.tenantId)
              if (homeTenant === undefined) {
                return yield* new UnauthorizedError({ message: "tenant not found" })
              }
              if (options.homeTenantOnly) {
                const ctx: RequestContext = { actor, tenant: homeTenant, requestId: meta.requestId }
                return ctx
              }
              const slug = resolveTenantSlug({ headerSlug: meta.tenantSlug, host: meta.host })
              if (slug === undefined) {
                const ctx: RequestContext = { actor, tenant: homeTenant, requestId: meta.requestId }
                return ctx
              }
              const target = yield* tenants.findBySlug(slug)
              if (target === undefined) {
                return yield* new NotFoundError({ resource: "tenant", id: slug })
              }
              const ctx: RequestContext = { actor, tenant: target, requestId: meta.requestId }
              return ctx
            })
          )
        })
    })

    const findProvisionedTenant = (tenant: Tenant) =>
      Effect.gen(function*() {
        const tenantUsers = yield* users.listByTenant(tenant.id)
        const admin = tenantUsers.find((user) => user.roles.includes("merchant_admin"))
        const result: ProvisionTenantResult = {
          tenant,
          adminUserId: admin === undefined ? "" : admin.userId,
          created: false
        }
        return result
      })

    const createMerchantTenant = (input: MerchantAdminInput, status: "active" | "pending") =>
      Effect.gen(function*() {
        const nowMs = yield* Clock.currentTimeMillis
        const tenant = yield* tenants.insert({
          id: randomUUID(),
          slug: input.slug,
          name: input.name,
          kind: "merchant",
          status,
          provisionKey: input.idempotencyKey,
          createdAtMs: nowMs
        })
        const identity = yield* idp.createIdentity({
          tenantId: tenant.id,
          username: input.adminEmail,
          password: input.adminPassword,
          email: input.adminEmail,
          name: input.adminName,
          roles: ["merchant_admin"]
        })
        const admin = yield* users.insert({
          id: randomUUID(),
          tenantId: tenant.id,
          subject: identity.subject,
          email: input.adminEmail,
          name: input.adminName,
          roles: ["merchant_admin"],
          createdAtMs: nowMs
        })
        const result: ProvisionTenantResult = { tenant, adminUserId: admin.userId, created: true }
        return result
      })

    const tenantService = TenantService.of({
      provisionByPlatform: (ctx, input) =>
        Effect.gen(function*() {
          yield* authorize(audit, ctx, "tenant.provision", {
            action: "tenant.provision",
            objectType: "tenant",
            objectId: input.slug,
            platformOnly: true
          })
          yield* validateMerchantInput(input)
          return yield* platformTx.run(
            Effect.gen(function*() {
              const byKey = yield* tenants.findByProvisionKey(input.idempotencyKey)
              if (byKey !== undefined) {
                return yield* findProvisionedTenant(byKey)
              }
              const bySlug = yield* tenants.findBySlug(input.slug)
              if (bySlug !== undefined) {
                return yield* new ConflictError({ message: "slug_taken" })
              }
              const result = yield* createMerchantTenant(input, "active")
              yield* audit.recordFor(ctx, {
                tenantId: result.tenant.id,
                action: "tenant.provision",
                objectType: "tenant",
                objectId: result.tenant.id,
                result: "success",
                details: { slug: result.tenant.slug }
              })
              return result
            })
          )
        }),
      createPendingMerchant: (input) =>
        Effect.gen(function*() {
          yield* validateMerchantInput(input)
          return yield* platformTx.run(
            Effect.gen(function*() {
              const byKey = yield* tenants.findByProvisionKey(input.idempotencyKey)
              if (byKey !== undefined) {
                return yield* findProvisionedTenant(byKey)
              }
              const bySlug = yield* tenants.findBySlug(input.slug)
              if (bySlug !== undefined) {
                return yield* new ConflictError({ message: "slug_taken" })
              }
              return yield* createMerchantTenant(input, "pending")
            })
          )
        }),
      activateMerchant: (ctx, tenantId) =>
        Effect.gen(function*() {
          yield* authorize(audit, ctx, "onboarding.review", {
            action: "tenant.activate",
            objectType: "tenant",
            objectId: tenantId,
            platformOnly: true
          })
          return yield* platformTx.run(
            Effect.gen(function*() {
              const tenant = yield* tenants.findById(tenantId)
              if (tenant === undefined) {
                return yield* new NotFoundError({ resource: "tenant", id: tenantId })
              }
              if (tenant.status === "active") {
                return tenant
              }
              if (tenant.status === "rejected") {
                return yield* new PolicyRejectedError({
                  code: "application_rejected",
                  message: "rejected tenant cannot be activated"
                })
              }
              const nowMs = yield* Clock.currentTimeMillis
              yield* tenants.updateStatus(tenantId, "active", nowMs)
              const updated: Tenant = { ...tenant, status: "active" }
              yield* audit.recordFor(ctx, {
                tenantId,
                action: "tenant.activate",
                objectType: "tenant",
                objectId: tenantId,
                result: "success",
                details: {}
              })
              return updated
            })
          )
        }),
      rejectMerchant: (ctx, tenantId) =>
        Effect.gen(function*() {
          yield* authorize(audit, ctx, "onboarding.review", {
            action: "tenant.reject",
            objectType: "tenant",
            objectId: tenantId,
            platformOnly: true
          })
          return yield* platformTx.run(
            Effect.gen(function*() {
              const tenant = yield* tenants.findById(tenantId)
              if (tenant === undefined) {
                return yield* new NotFoundError({ resource: "tenant", id: tenantId })
              }
              if (tenant.status === "active") {
                return yield* new PolicyRejectedError({
                  code: "already_active",
                  message: "active tenant cannot be rejected"
                })
              }
              if (tenant.status === "rejected") {
                return tenant
              }
              const nowMs = yield* Clock.currentTimeMillis
              yield* tenants.updateStatus(tenantId, "rejected", nowMs)
              const updated: Tenant = { ...tenant, status: "rejected" }
              yield* audit.recordFor(ctx, {
                tenantId,
                action: "tenant.reject",
                objectType: "tenant",
                objectId: tenantId,
                result: "success",
                details: {}
              })
              return updated
            })
          )
        }),
      listTenants: (ctx) =>
        Effect.gen(function*() {
          yield* authorize(audit, ctx, "tenant.list", {
            action: "tenant.list",
            objectType: "tenant",
            objectId: "all",
            platformOnly: true
          })
          return yield* platformTx.run(tenants.list())
        })
    })

    return Context.empty().pipe(
      Context.add(AuthService, auth),
      Context.add(TenantResolver, tenantResolver),
      Context.add(TenantDirectory, tenantDirectory),
      Context.add(TenantService, tenantService),
      Context.add(IdpAdapter, idp),
      Context.add(SessionTokens, tokens)
    )
  })
).pipe(Layer.provide(IdentityReposLive))
