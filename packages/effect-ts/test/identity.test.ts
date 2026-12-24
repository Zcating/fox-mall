import { createHash } from "node:crypto"
import { assert, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { AuditService, AuditServiceLive } from "../src/application/audit.ts"
import {
  AuthService,
  IdpAdapter,
  TenantDirectory,
  TenantResolver,
  TenantService
} from "../src/application/identity.ts"
import { PlatformTx } from "../src/application/ports.ts"
import type { RequestContext } from "../src/domain/identity.ts"
import { PlatformDb } from "../src/infra/db/Database.ts"
import { IdentityLive } from "../src/infra/identity.ts"
import { TestAppConfigLive, TestCoreBaseLive } from "./support/testLayers.ts"

const CoreWithAudit = AuditServiceLive.pipe(Layer.provideMerge(TestCoreBaseLive), Layer.orDie)

const TestIdentityLive = IdentityLive.pipe(
  Layer.provideMerge(CoreWithAudit),
  Layer.provideMerge(TestAppConfigLive),
  Layer.orDie
)

const sha256Hex = (value: string): string =>
  createHash("sha256").update(value).digest("hex")

const seedBase = Effect.gen(function*() {
  const db = yield* PlatformDb
  yield* db.sql`
    INSERT INTO tenants (id, slug, name, kind, status, provision_key, created_at_ms, updated_at_ms)
    VALUES ('platform', 'platform', 'Platform', 'platform', 'active', NULL, 1, 1)
    ON CONFLICT (id) DO NOTHING
  `
  yield* db.sql`
    INSERT INTO users (id, tenant_id, subject, email, name, roles, created_at_ms)
    VALUES (
      'platform-admin-user', 'platform', 'sub_platform_admin', 'platform-admin@test',
      'Platform Admin', ${JSON.stringify(["platform_admin"])}::jsonb, 1
    )
    ON CONFLICT (id) DO NOTHING
  `
  yield* db.sql`
    INSERT INTO mock_idp_identities (
      id, tenant_id, username, password_hash, subject, email, name, roles, created_at_ms
    ) VALUES (
      'idp-platform-admin', 'platform', 'platform-admin@test', ${sha256Hex("secret123")},
      'sub_platform_admin', 'platform-admin@test', 'Platform Admin',
      ${JSON.stringify(["platform_admin"])}::jsonb, 1
    )
    ON CONFLICT (id) DO NOTHING
  `
  yield* db.sql`
    INSERT INTO users (id, tenant_id, subject, email, name, roles, created_at_ms)
    VALUES (
      'platform-support-user', 'platform', 'sub_platform_support', 'support@test',
      'Platform Support', ${JSON.stringify(["platform_support"])}::jsonb, 1
    )
    ON CONFLICT (id) DO NOTHING
  `
  yield* db.sql`
    INSERT INTO mock_idp_identities (
      id, tenant_id, username, password_hash, subject, email, name, roles, created_at_ms
    ) VALUES (
      'idp-platform-support', 'platform', 'support@test', ${sha256Hex("support123")},
      'sub_platform_support', 'support@test', 'Platform Support',
      ${JSON.stringify(["platform_support"])}::jsonb, 1
    )
    ON CONFLICT (id) DO NOTHING
  `
})

const loginPlatformAdmin = Effect.gen(function*() {
  const auth = yield* AuthService
  const response = yield* auth.login({ username: "platform-admin@test", password: "secret123" })
  const ctx: RequestContext = {
    actor: response.actor,
    tenant: response.tenant,
    requestId: "req-platform-admin"
  }
  return ctx
})

layer(TestIdentityLive)("identity lane", (it) => {
  it.effect("provisionByPlatform is idempotent by key and conflicts on slug", () =>
    Effect.gen(function*() {
      yield* seedBase
      const admin = yield* loginPlatformAdmin
      const tenantService = yield* TenantService
      const input = {
        slug: "acme",
        name: "Acme Store",
        adminEmail: "admin@acme.test",
        adminName: "Acme Admin",
        adminPassword: "password1",
        idempotencyKey: "key-acme-1"
      }
      const first = yield* tenantService.provisionByPlatform(admin, input)
      assert.isTrue(first.created)
      assert.strictEqual(first.tenant.slug, "acme")
      assert.strictEqual(first.tenant.kind, "merchant")
      assert.strictEqual(first.tenant.status, "active")
      assert.isTrue(first.adminUserId.length > 0)

      const second = yield* tenantService.provisionByPlatform(admin, input)
      assert.isFalse(second.created)
      assert.strictEqual(second.tenant.id, first.tenant.id)
      assert.strictEqual(second.adminUserId, first.adminUserId)

      const conflict = yield* tenantService
        .provisionByPlatform(admin, { ...input, idempotencyKey: "key-acme-2" })
        .pipe(Effect.flip)
      assert.strictEqual(conflict._tag, "ConflictError")
    })
  )

  it.effect("provisionByPlatform validates input", () =>
    Effect.gen(function*() {
      yield* seedBase
      const admin = yield* loginPlatformAdmin
      const tenantService = yield* TenantService
      const base = {
        slug: "valid-slug",
        name: "Valid",
        adminEmail: "a@b.test",
        adminName: "Admin",
        adminPassword: "password1",
        idempotencyKey: "key-validate"
      }
      const badSlug = yield* tenantService.provisionByPlatform(admin, { ...base, slug: "BAD SLUG" }).pipe(Effect.flip)
      assert.strictEqual(badSlug._tag, "ValidationError")
      const badEmail = yield* tenantService.provisionByPlatform(admin, { ...base, adminEmail: "no-at" }).pipe(Effect.flip)
      assert.strictEqual(badEmail._tag, "ValidationError")
      const shortPassword = yield* tenantService.provisionByPlatform(admin, { ...base, adminPassword: "123" }).pipe(Effect.flip)
      assert.strictEqual(shortPassword._tag, "ValidationError")
      const emptyName = yield* tenantService.provisionByPlatform(admin, { ...base, name: "   " }).pipe(Effect.flip)
      assert.strictEqual(emptyName._tag, "ValidationError")
    })
  )

  it.effect("mock IdP login, token authentication and tenant resolution", () =>
    Effect.gen(function*() {
      yield* seedBase
      const admin = yield* loginPlatformAdmin
      const tenantService = yield* TenantService
      const auth = yield* AuthService
      const idp = yield* IdpAdapter
      assert.strictEqual(idp.name, "mock")

      const provisioned = yield* tenantService.provisionByPlatform(admin, {
        slug: "login-co",
        name: "Login Co",
        adminEmail: "admin@login-co.test",
        adminName: "Login Admin",
        adminPassword: "password1",
        idempotencyKey: "key-login-co"
      })

      const login = yield* auth.login({ username: "ADMIN@login-co.test", password: "password1" })
      assert.strictEqual(login.actor.tenantId, provisioned.tenant.id)
      assert.strictEqual(login.actor.email, "admin@login-co.test")
      assert.deepStrictEqual(login.actor.roles, ["merchant_admin"])
      assert.strictEqual(login.tenant.slug, "login-co")
      assert.isTrue(login.expiresAtMs > 0)

      const viaHeader = yield* auth.authenticate(
        {
          authorization: `Bearer ${login.token}`,
          tenantSlug: "login-co",
          host: undefined,
          requestId: "req-header"
        },
        { homeTenantOnly: false }
      )
      assert.strictEqual(viaHeader.actor.userId, login.actor.userId)
      assert.strictEqual(viaHeader.tenant.id, provisioned.tenant.id)
      assert.strictEqual(viaHeader.requestId, "req-header")

      const viaHost = yield* auth.authenticate(
        {
          authorization: `bearer ${login.token}`,
          tenantSlug: undefined,
          host: "login-co.shop.test",
          requestId: "req-host"
        },
        { homeTenantOnly: false }
      )
      assert.strictEqual(viaHost.tenant.slug, "login-co")

      const headerWins = yield* auth.authenticate(
        {
          authorization: `Bearer ${login.token}`,
          tenantSlug: "login-co",
          host: "other-co.shop.test",
          requestId: "req-precedence"
        },
        { homeTenantOnly: false }
      )
      assert.strictEqual(headerWins.tenant.slug, "login-co")

      const homeOnly = yield* auth.authenticate(
        {
          authorization: `Bearer ${login.token}`,
          tenantSlug: "login-co",
          host: "login-co.shop.test",
          requestId: "req-home"
        },
        { homeTenantOnly: true }
      )
      assert.strictEqual(homeOnly.tenant.slug, "login-co")

      const wrongPassword = yield* auth
        .login({ username: "admin@login-co.test", password: "wrong-pass" })
        .pipe(Effect.flip)
      assert.strictEqual(wrongPassword._tag, "UnauthorizedError")

      const unknownUser = yield* auth
        .login({ username: "nobody@test", password: "password1" })
        .pipe(Effect.flip)
      assert.strictEqual(unknownUser._tag, "UnauthorizedError")

      const missingHeader = yield* auth
        .authenticate(
          { authorization: undefined, tenantSlug: undefined, host: undefined, requestId: "req-missing" },
          { homeTenantOnly: false }
        )
        .pipe(Effect.flip)
      assert.strictEqual(missingHeader._tag, "UnauthorizedError")

      const badToken = yield* auth
        .authenticate(
          { authorization: "Bearer not-a-token", tenantSlug: undefined, host: undefined, requestId: "req-bad" },
          { homeTenantOnly: false }
        )
        .pipe(Effect.flip)
      assert.strictEqual(badToken._tag, "UnauthorizedError")
    })
  )

  it.effect("login provisions a local user from a mock IdP identity", () =>
    Effect.gen(function*() {
      yield* seedBase
      const db = yield* PlatformDb
      const idp = yield* IdpAdapter
      const auth = yield* AuthService
      const platformTx = yield* PlatformTx

      yield* db.sql`
        INSERT INTO tenants (id, slug, name, kind, status, provision_key, created_at_ms, updated_at_ms)
        VALUES ('tenant-idp-only', 'idp-only', 'Idp Only', 'merchant', 'active', 'key-idp-only', 1, 1)
        ON CONFLICT (id) DO NOTHING
      `
      const existing = yield* db.sql`SELECT id FROM users WHERE tenant_id = 'tenant-idp-only'`
      if (existing.length === 0) {
        yield* platformTx.run(
          idp.createIdentity({
            tenantId: "tenant-idp-only",
            username: "idp-admin@test",
            password: "password1",
            email: "idp-admin@test",
            name: "Idp Admin",
            roles: ["merchant_admin"]
          })
        )
      }

      const login = yield* auth.login({ username: "idp-admin@test", password: "password1" })
      assert.strictEqual(login.actor.tenantId, "tenant-idp-only")
      assert.strictEqual(login.tenant.slug, "idp-only")
      assert.deepStrictEqual(login.actor.roles, ["merchant_admin"])
      const second = yield* auth.login({ username: "idp-admin@test", password: "password1" })
      assert.strictEqual(second.actor.userId, login.actor.userId)
    })
  )

  it.effect("TenantResolver resolves active merchants and rejects unresolved or pending tenants", () =>
    Effect.gen(function*() {
      yield* seedBase
      const admin = yield* loginPlatformAdmin
      const tenantService = yield* TenantService
      const resolver = yield* TenantResolver
      const directory = yield* TenantDirectory

      const active = yield* tenantService.provisionByPlatform(admin, {
        slug: "resolve-co",
        name: "Resolve Co",
        adminEmail: "admin@resolve-co.test",
        adminName: "Resolve Admin",
        adminPassword: "password1",
        idempotencyKey: "key-resolve-co"
      })
      const bySlug = yield* resolver.resolveActive("resolve-co", undefined)
      assert.strictEqual(bySlug.id, active.tenant.id)
      const byHost = yield* resolver.resolveActive(undefined, "resolve-co.shop.test")
      assert.strictEqual(byHost.id, active.tenant.id)
      const precedence = yield* resolver.resolveActive("resolve-co", "other-shop.test")
      assert.strictEqual(precedence.id, active.tenant.id)

      const noTenant = yield* resolver.resolveActive(undefined, "localhost").pipe(Effect.flip)
      assert.strictEqual(noTenant._tag, "TenantNotResolvedError")
      const missing = yield* resolver.resolveActive("missing-co", undefined).pipe(Effect.flip)
      assert.strictEqual(missing._tag, "NotFoundError")

      const pending = yield* tenantService.createPendingMerchant({
        slug: "pending-resolve",
        name: "Pending Resolve",
        adminEmail: "admin@pending-resolve.test",
        adminName: "Pending Admin",
        adminPassword: "password1",
        idempotencyKey: "key-pending-resolve"
      })
      assert.strictEqual(pending.tenant.status, "pending")

      const inactive = yield* resolver.resolveActive("pending-resolve", undefined).pipe(Effect.flip)
      assert.strictEqual(inactive._tag, "ForbiddenError")
      const anyPending = yield* resolver.resolveAny(undefined, undefined, pending.tenant.id)
      assert.strictEqual(anyPending.id, pending.tenant.id)
      assert.strictEqual(anyPending.status, "pending")
      const anyMissing = yield* resolver.resolveAny(undefined, undefined, undefined).pipe(Effect.flip)
      assert.strictEqual(anyMissing._tag, "TenantNotResolvedError")
      const anyNotFound = yield* resolver.resolveAny(undefined, undefined, "nope").pipe(Effect.flip)
      assert.strictEqual(anyNotFound._tag, "NotFoundError")

      const activeMerchants = yield* directory.listActiveMerchants()
      assert.isTrue(activeMerchants.some((tenant) => tenant.slug === "resolve-co"))
      assert.isFalse(activeMerchants.some((tenant) => tenant.slug === "pending-resolve"))
      assert.isFalse(activeMerchants.some((tenant) => tenant.kind === "platform"))
      const foundBySlug = yield* directory.findBySlug("pending-resolve")
      assert.strictEqual(foundBySlug?.id, pending.tenant.id)
      const foundById = yield* directory.findById(active.tenant.id)
      assert.strictEqual(foundById?.slug, "resolve-co")
    })
  )

  it.effect("RBAC denies unauthorized actions and writes audit records for success and failure", () =>
    Effect.gen(function*() {
      yield* seedBase
      const admin = yield* loginPlatformAdmin
      const tenantService = yield* TenantService
      const auth = yield* AuthService
      const audit = yield* AuditService

      const supportLogin = yield* auth.login({ username: "support@test", password: "support123" })
      const supportCtx: RequestContext = {
        actor: supportLogin.actor,
        tenant: supportLogin.tenant,
        requestId: "req-support"
      }
      const denied = yield* tenantService
        .provisionByPlatform(supportCtx, {
          slug: "blocked-co",
          name: "Blocked Co",
          adminEmail: "admin@blocked-co.test",
          adminName: "Blocked Admin",
          adminPassword: "password1",
          idempotencyKey: "key-blocked-co"
        })
        .pipe(Effect.flip)
      assert.strictEqual(denied._tag, "ForbiddenError")

      const provisioned = yield* tenantService.provisionByPlatform(admin, {
        slug: "rbac-co",
        name: "Rbac Co",
        adminEmail: "admin@rbac-co.test",
        adminName: "Rbac Admin",
        adminPassword: "password1",
        idempotencyKey: "key-rbac-co"
      })
      const merchantLogin = yield* auth.login({ username: "admin@rbac-co.test", password: "password1" })
      const merchantCtx: RequestContext = {
        actor: merchantLogin.actor,
        tenant: merchantLogin.tenant,
        requestId: "req-merchant"
      }
      const merchantDenied = yield* tenantService.listTenants(merchantCtx).pipe(Effect.flip)
      assert.strictEqual(merchantDenied._tag, "ForbiddenError")

      const allTenants = yield* tenantService.listTenants(admin)
      assert.isTrue(allTenants.some((tenant) => tenant.slug === "platform"))
      assert.isTrue(allTenants.some((tenant) => tenant.slug === "rbac-co"))

      const failureLogs = yield* audit.listPlatform(admin, {
        tenantId: "platform",
        action: "tenant.provision",
        limit: 50
      })
      assert.isTrue(
        failureLogs.some(
          (log) =>
            log.result === "failure" &&
            log.objectId === "blocked-co" &&
            log.actorId === supportLogin.actor.userId
        )
      )

      const successLogs = yield* audit.listPlatform(admin, {
        tenantId: provisioned.tenant.id,
        action: "tenant.provision",
        limit: 50
      })
      assert.isTrue(
        successLogs.some(
          (log) =>
            log.result === "success" &&
            log.objectId === provisioned.tenant.id &&
            log.actorId === admin.actor.userId
        )
      )

      const merchantFailureLogs = yield* audit.listPlatform(admin, {
        tenantId: provisioned.tenant.id,
        action: "tenant.list",
        limit: 50
      })
      assert.isTrue(
        merchantFailureLogs.some(
          (log) => log.result === "failure" && log.actorId === merchantLogin.actor.userId
        )
      )
    })
  )

  it.effect("cross-tenant audit access is forbidden while own tenant audit is allowed", () =>
    Effect.gen(function*() {
      yield* seedBase
      const admin = yield* loginPlatformAdmin
      const tenantService = yield* TenantService
      const auth = yield* AuthService
      const audit = yield* AuditService

      const tenantA = (
        yield* tenantService.provisionByPlatform(admin, {
          slug: "cross-a",
          name: "Cross A",
          adminEmail: "admin@cross-a.test",
          adminName: "Cross A Admin",
          adminPassword: "password1",
          idempotencyKey: "key-cross-a"
        })
      ).tenant
      const tenantB = (
        yield* tenantService.provisionByPlatform(admin, {
          slug: "cross-b",
          name: "Cross B",
          adminEmail: "admin@cross-b.test",
          adminName: "Cross B Admin",
          adminPassword: "password1",
          idempotencyKey: "key-cross-b"
        })
      ).tenant

      const loginA = yield* auth.login({ username: "admin@cross-a.test", password: "password1" })
      const ownCtx: RequestContext = { actor: loginA.actor, tenant: tenantA, requestId: "req-own" }
      const ownLogs = yield* audit.listTenant(ownCtx, { action: undefined, limit: 20 })
      assert.isTrue(
        ownLogs.some((log) => log.action === "tenant.provision" && log.objectId === tenantA.id)
      )

      const crossCtx: RequestContext = { actor: loginA.actor, tenant: tenantB, requestId: "req-cross" }
      const crossDenied = yield* audit
        .listTenant(crossCtx, { action: undefined, limit: 20 })
        .pipe(Effect.flip)
      assert.strictEqual(crossDenied._tag, "ForbiddenError")
    })
  )

  it.effect("pending merchant onboarding activates, rejects and guards transitions", () =>
    Effect.gen(function*() {
      yield* seedBase
      const admin = yield* loginPlatformAdmin
      const tenantService = yield* TenantService
      const pendingInput = {
        slug: "pending-co",
        name: "Pending Co",
        adminEmail: "admin@pending-co.test",
        adminName: "Pending Admin",
        adminPassword: "password1",
        idempotencyKey: "key-pending-co"
      }
      const first = yield* tenantService.createPendingMerchant(pendingInput)
      assert.isTrue(first.created)
      assert.strictEqual(first.tenant.status, "pending")
      assert.strictEqual(first.tenant.kind, "merchant")

      const again = yield* tenantService.createPendingMerchant(pendingInput)
      assert.isFalse(again.created)
      assert.strictEqual(again.tenant.id, first.tenant.id)
      assert.strictEqual(again.adminUserId, first.adminUserId)

      const duplicateSlug = yield* tenantService
        .createPendingMerchant({ ...pendingInput, idempotencyKey: "key-pending-co-2" })
        .pipe(Effect.flip)
      assert.strictEqual(duplicateSlug._tag, "ConflictError")

      const activated = yield* tenantService.activateMerchant(admin, first.tenant.id)
      assert.strictEqual(activated.status, "active")
      assert.strictEqual(activated.createdAtMs, first.tenant.createdAtMs)
      const activateAgain = yield* tenantService.activateMerchant(admin, first.tenant.id)
      assert.strictEqual(activateAgain.status, "active")

      const rejectActive = yield* tenantService.rejectMerchant(admin, first.tenant.id).pipe(Effect.flip)
      assert.strictEqual(rejectActive._tag, "PolicyRejectedError")
      if (rejectActive._tag === "PolicyRejectedError") {
        assert.strictEqual(rejectActive.code, "already_active")
      }

      const second = yield* tenantService.createPendingMerchant({
        slug: "rejected-co",
        name: "Rejected Co",
        adminEmail: "admin@rejected-co.test",
        adminName: "Rejected Admin",
        adminPassword: "password1",
        idempotencyKey: "key-rejected-co"
      })
      const rejected = yield* tenantService.rejectMerchant(admin, second.tenant.id)
      assert.strictEqual(rejected.status, "rejected")
      const rejectAgain = yield* tenantService.rejectMerchant(admin, second.tenant.id)
      assert.strictEqual(rejectAgain.status, "rejected")
      const activateRejected = yield* tenantService.activateMerchant(admin, second.tenant.id).pipe(Effect.flip)
      assert.strictEqual(activateRejected._tag, "PolicyRejectedError")
      if (activateRejected._tag === "PolicyRejectedError") {
        assert.strictEqual(activateRejected.code, "application_rejected")
      }

      const notFoundActivate = yield* tenantService.activateMerchant(admin, "missing-tenant").pipe(Effect.flip)
      assert.strictEqual(notFoundActivate._tag, "NotFoundError")
      const notFoundReject = yield* tenantService.rejectMerchant(admin, "missing-tenant").pipe(Effect.flip)
      assert.strictEqual(notFoundReject._tag, "NotFoundError")
    })
  )

  it.effect("registerCustomer registers a customer against an active merchant tenant", () =>
    Effect.gen(function*() {
      yield* seedBase
      const admin = yield* loginPlatformAdmin
      const tenantService = yield* TenantService
      const auth = yield* AuthService
      const audit = yield* AuditService

      const merchant = yield* tenantService.provisionByPlatform(admin, {
        slug: "shop-co",
        name: "Shop Co",
        adminEmail: "admin@shop-co.test",
        adminName: "Shop Admin",
        adminPassword: "password1",
        idempotencyKey: "key-shop-co"
      })

      const actor = yield* auth.registerCustomer(
        {
          authorization: undefined,
          tenantSlug: "shop-co",
          host: undefined,
          requestId: "req-reg"
        },
        {
          email: "  Shopper@Shop.test  ",
          name: "  Shopper Name  ",
          password: "secret1"
        }
      )
      assert.strictEqual(actor.tenantId, merchant.tenant.id)
      assert.strictEqual(actor.email, "Shopper@Shop.test")
      assert.strictEqual(actor.name, "Shopper Name")
      assert.deepStrictEqual(actor.roles, ["customer"])
      assert.isTrue(actor.userId.length > 0)

      const login = yield* auth.login({ username: "shopper@shop.test", password: "secret1" })
      assert.strictEqual(login.actor.userId, actor.userId)
      assert.strictEqual(login.actor.tenantId, merchant.tenant.id)
      assert.strictEqual(login.actor.email, "Shopper@Shop.test")
      assert.strictEqual(login.actor.name, "Shopper Name")
      assert.deepStrictEqual(login.actor.roles, ["customer"])
      assert.strictEqual(login.tenant.id, merchant.tenant.id)

      const logs = yield* audit.listPlatform(admin, {
        tenantId: merchant.tenant.id,
        action: "customer.register",
        limit: 10
      })
      assert.isTrue(
        logs.some(
          (log) =>
            log.objectId === actor.userId &&
            log.actorId === actor.userId &&
            log.result === "success" &&
            log.requestId === "req-reg"
        )
      )

      const duplicate = yield* auth
        .registerCustomer(
          {
            authorization: undefined,
            tenantSlug: "shop-co",
            host: undefined,
            requestId: "req-reg-dup"
          },
          { email: "shopper@shop.test", name: "Shopper Again", password: "secret2" }
        )
        .pipe(Effect.flip)
      assert.strictEqual(duplicate._tag, "ConflictError")

      const missingTenant = yield* auth
        .registerCustomer(
          {
            authorization: undefined,
            tenantSlug: undefined,
            host: undefined,
            requestId: "req-reg-missing"
          },
          { email: "other@shop.test", name: "Other", password: "secret1" }
        )
        .pipe(Effect.flip)
      assert.strictEqual(missingTenant._tag, "TenantNotResolvedError")

      const unknownTenant = yield* auth
        .registerCustomer(
          {
            authorization: undefined,
            tenantSlug: "missing-co",
            host: undefined,
            requestId: "req-reg-unknown"
          },
          { email: "other@shop.test", name: "Other", password: "secret1" }
        )
        .pipe(Effect.flip)
      assert.strictEqual(unknownTenant._tag, "NotFoundError")

      const pendingMerchant = yield* tenantService.createPendingMerchant({
        slug: "pending-reg",
        name: "Pending Reg",
        adminEmail: "admin@pending-reg.test",
        adminName: "Pending Admin",
        adminPassword: "password1",
        idempotencyKey: "key-pending-reg"
      })
      assert.strictEqual(pendingMerchant.tenant.status, "pending")
      const inactiveTenant = yield* auth
        .registerCustomer(
          {
            authorization: undefined,
            tenantSlug: "pending-reg",
            host: undefined,
            requestId: "req-reg-inactive"
          },
          { email: "other@pending-reg.test", name: "Other", password: "secret1" }
        )
        .pipe(Effect.flip)
      assert.strictEqual(inactiveTenant._tag, "ForbiddenError")

      const badEmail = yield* auth
        .registerCustomer(
          {
            authorization: undefined,
            tenantSlug: "shop-co",
            host: undefined,
            requestId: "req-reg-bad-email"
          },
          { email: "not-an-email", name: "Bad Email", password: "secret1" }
        )
        .pipe(Effect.flip)
      assert.strictEqual(badEmail._tag, "ValidationError")

      const emptyName = yield* auth
        .registerCustomer(
          {
            authorization: undefined,
            tenantSlug: "shop-co",
            host: undefined,
            requestId: "req-reg-empty-name"
          },
          { email: "noname@shop.test", name: "   ", password: "secret1" }
        )
        .pipe(Effect.flip)
      assert.strictEqual(emptyName._tag, "ValidationError")

      const shortPassword = yield* auth
        .registerCustomer(
          {
            authorization: undefined,
            tenantSlug: "shop-co",
            host: undefined,
            requestId: "req-reg-short-pass"
          },
          { email: "short@shop.test", name: "Short Pass", password: "123" }
        )
        .pipe(Effect.flip)
      assert.strictEqual(shortPassword._tag, "ValidationError")

      const viaHost = yield* auth.registerCustomer(
        {
          authorization: undefined,
          tenantSlug: undefined,
          host: "shop-co.shop.test",
          requestId: "req-reg-host"
        },
        { email: "host@shop.test", name: "Host Shopper", password: "secret1" }
      )
      assert.strictEqual(viaHost.tenantId, merchant.tenant.id)
      assert.deepStrictEqual(viaHost.roles, ["customer"])
    })
  )

  it.effect("registerStorefrontCustomer registers a platform-tenant customer without tenant headers", () =>
    Effect.gen(function*() {
      yield* seedBase
      const auth = yield* AuthService
      const audit = yield* AuditService
      const db = yield* PlatformDb

      const actor = yield* auth.registerStorefrontCustomer(
        {
          email: "  Storefront@Shop.test  ",
          name: "  Storefront Shopper  ",
          password: "secret1"
        },
        "req-sf-reg"
      )
      assert.strictEqual(actor.tenantId, "platform")
      assert.strictEqual(actor.email, "Storefront@Shop.test")
      assert.strictEqual(actor.name, "Storefront Shopper")
      assert.deepStrictEqual(actor.roles, ["customer"])
      assert.isTrue(actor.userId.length > 0)

      const userRows = yield* db.sql`
        SELECT tenant_id, roles FROM users WHERE id = ${actor.userId}
      `
      assert.strictEqual(userRows.length, 1)
      assert.strictEqual(userRows[0]?.["tenant_id"], "platform")
      assert.deepStrictEqual(userRows[0]?.["roles"], ["customer"])

      const idpRows = yield* db.sql`
        SELECT tenant_id, username FROM mock_idp_identities WHERE username = 'storefront@shop.test'
      `
      assert.strictEqual(idpRows.length, 1)
      assert.strictEqual(idpRows[0]?.["tenant_id"], "platform")

      const login = yield* auth.login({ username: "storefront@shop.test", password: "secret1" })
      assert.strictEqual(login.actor.userId, actor.userId)
      assert.strictEqual(login.actor.tenantId, "platform")
      assert.strictEqual(login.tenant.id, "platform")
      assert.deepStrictEqual(login.actor.roles, ["customer"])
      assert.isTrue(login.token.length > 0)

      const ctx = yield* auth.authenticate(
        {
          authorization: `Bearer ${login.token}`,
          tenantSlug: undefined,
          host: undefined,
          requestId: "req-sf-me"
        },
        { homeTenantOnly: true }
      )
      assert.strictEqual(ctx.actor.userId, actor.userId)
      assert.strictEqual(ctx.actor.tenantId, "platform")

      const duplicate = yield* auth
        .registerStorefrontCustomer(
          { email: "storefront@shop.test", name: "Again", password: "secret2" },
          "req-sf-dup"
        )
        .pipe(Effect.flip)
      assert.strictEqual(duplicate._tag, "ConflictError")

      const invalidEmail = yield* auth
        .registerStorefrontCustomer(
          { email: "not-an-email", name: "Bad", password: "secret1" },
          "req-sf-bad-email"
        )
        .pipe(Effect.flip)
      assert.strictEqual(invalidEmail._tag, "ValidationError")

      const admin = yield* loginPlatformAdmin
      const logs = yield* audit.listPlatform(admin, {
        tenantId: "platform",
        action: "customer.register",
        limit: 10
      })
      assert.isTrue(
        logs.some(
          (log) =>
            log.objectId === actor.userId &&
            log.actorId === actor.userId &&
            log.tenantId === "platform" &&
            log.actorTenantId === "platform" &&
            log.result === "success" &&
            log.requestId === "req-sf-reg"
        )
      )
    })
  )
})
