import { resolve } from "node:path"
import {
  SEED_ADMIN,
  SEED_CUSTOMER,
  SEED_MERCHANT_ADMIN,
  SEED_SUPPORT,
  WEBHOOK_SECRET,
  api,
  archiveResult,
  assertCondition,
  expectStatus,
  login,
  runCommand,
  startStack,
  type HttpResult,
  type LoginResponseShape,
  type Stack
} from "./support/harness.ts"

interface MerchantSummaryShape {
  readonly tenant: {
    readonly id: string
    readonly slug: string
    readonly name: string
    readonly kind: string
    readonly status: string
  }
  readonly qualification: {
    readonly tenantId: string
    readonly licenseNo: string
    readonly licenseType: string
    readonly status: string
  } | null
  readonly shop: {
    readonly tenantId: string
    readonly displayName: string
  } | null
}

interface MerchantsResponseShape {
  readonly merchants: ReadonlyArray<MerchantSummaryShape>
}

interface TenantsResponseShape {
  readonly tenants: ReadonlyArray<{
    readonly id: string
    readonly slug: string
    readonly kind: string
    readonly status: string
  }>
}

interface ShopProfileShape {
  readonly tenantId: string
  readonly displayName: string
  readonly updatedBy: string
}

const expectRejected = (
  result: HttpResult,
  label: string,
  statuses: ReadonlyArray<number> = [400, 401]
): void => {
  if (!statuses.includes(result.status)) {
    throw new Error(`${label}: expected HTTP ${statuses.join("|")} got ${result.status}: ${result.text}`)
  }
}

const main = async (): Promise<void> => {
  const stack: Stack = await startStack()
  try {
    console.log("=== seed-accounts: platform admin/support, test customer, test merchant admin ===")

    const oldAdminOldPass = await api(stack, "POST", "/auth/login", {
      body: { username: "platform-admin@foxmall.test", password: "platform-admin-pass" }
    })
    expectRejected(oldAdminOldPass, "old platform admin username/password rejected")

    const oldAdminNewPass = await api(stack, "POST", "/auth/login", {
      body: { username: "platform-admin@foxmall.test", password: SEED_ADMIN.password }
    })
    expectRejected(oldAdminNewPass, "old platform admin username rejected with new password")

    const supportOldPass = await api(stack, "POST", "/auth/login", {
      body: { username: SEED_SUPPORT.username, password: "platform-support-pass" }
    })
    expectRejected(supportOldPass, "old platform support password rejected")

    const admin = await login(stack, SEED_ADMIN.username, SEED_ADMIN.password)
    assertCondition(admin.actor.userId === "platform-admin-user", "admin userId fixed")
    assertCondition(admin.actor.email === "admin@fox.dev", "admin email")
    assertCondition(
      admin.actor.roles.length === 1 && admin.actor.roles[0] === "platform_admin",
      "admin roles platform_admin"
    )
    assertCondition(admin.tenant.id === "platform" && admin.tenant.slug === "platform", "admin tenant platform")

    const adminMe = await api<{ readonly userId: string; readonly email: string; readonly roles: ReadonlyArray<string> }>(
      stack,
      "GET",
      "/auth/me",
      { token: admin.token }
    )
    expectStatus(adminMe, 200, "admin /auth/me")
    assertCondition(adminMe.body.email === "admin@fox.dev", "admin /auth/me email")
    assertCondition(adminMe.body.roles.includes("platform_admin"), "admin /auth/me roles")

    const merchantsResult = await api<MerchantsResponseShape>(stack, "GET", "/platform/merchants", {
      token: admin.token
    })
    expectStatus(merchantsResult, 200, "admin list merchants")
    const testMerchant = merchantsResult.body.merchants.find((entry) => entry.tenant.slug === "test-merchant")
    assertCondition(testMerchant !== undefined, "seeded test-merchant in platform merchants")
    assertCondition(testMerchant.tenant.id === "tenant-test-merchant", "test merchant tenant id")
    assertCondition(testMerchant.tenant.name === "测试商户", "test merchant name")
    assertCondition(testMerchant.tenant.kind === "merchant", "test merchant kind")
    assertCondition(testMerchant.tenant.status === "active", "test merchant status active")
    assertCondition(testMerchant.qualification?.status === "verified", "test merchant qualification verified")
    assertCondition(
      testMerchant.qualification?.licenseNo === "TEST-LIC-2026-0001",
      "test merchant qualification license"
    )
    assertCondition(testMerchant.shop?.displayName === "测试商户", "test merchant shop profile display name")

    const tenantsResult = await api<TenantsResponseShape>(stack, "GET", "/platform/tenants", {
      token: admin.token
    })
    expectStatus(tenantsResult, 200, "admin list tenants")
    assertCondition(
      tenantsResult.body.tenants.filter((tenant) => tenant.slug === "test-merchant").length === 1,
      "single test-merchant tenant"
    )
    assertCondition(
      tenantsResult.body.tenants.filter((tenant) => tenant.id === "platform").length === 1,
      "single platform tenant"
    )

    const support = await login(stack, SEED_SUPPORT.username, SEED_SUPPORT.password)
    assertCondition(support.actor.userId === "platform-support-user", "support userId fixed")
    assertCondition(
      support.actor.roles.length === 1 && support.actor.roles[0] === "platform_support",
      "support roles platform_support"
    )
    assertCondition(support.tenant.id === "platform", "support tenant platform")
    const supportMerchants = await api(stack, "GET", "/platform/merchants", { token: support.token })
    expectStatus(supportMerchants, 200, "support list merchants")

    const customerLogin = await api<LoginResponseShape>(stack, "POST", "/storefront/auth/login", {
      body: { username: SEED_CUSTOMER.username, password: SEED_CUSTOMER.password }
    })
    expectStatus(customerLogin, 200, "test customer storefront login")
    assertCondition(customerLogin.body.actor.userId === "test-customer-user", "customer userId fixed")
    assertCondition(customerLogin.body.actor.email === "13800000000@foxmall.test", "customer email")
    assertCondition(
      customerLogin.body.actor.roles.length === 1 && customerLogin.body.actor.roles[0] === "customer",
      "customer roles customer"
    )
    assertCondition(
      customerLogin.body.tenant.id === "platform" && customerLogin.body.tenant.kind === "platform",
      "customer tenant platform"
    )

    const customerGenericLogin = await login(stack, SEED_CUSTOMER.username, SEED_CUSTOMER.password)
    assertCondition(customerGenericLogin.actor.userId === "test-customer-user", "customer generic login userId")
    assertCondition(customerGenericLogin.actor.roles.includes("customer"), "customer generic login role")

    const customerToken = customerLogin.body.token
    const customerMe = await api<{ readonly userId: string; readonly roles: ReadonlyArray<string> }>(
      stack,
      "GET",
      "/auth/me",
      { token: customerToken }
    )
    expectStatus(customerMe, 200, "customer /auth/me")
    assertCondition(customerMe.body.userId === "test-customer-user", "customer /auth/me userId")

    for (const path of ["/storefront/addresses", "/storefront/cart", "/storefront/orders", "/storefront/favorites"]) {
      const result = await api(stack, "GET", path, { token: customerToken })
      expectStatus(result, 200, `customer GET ${path}`)
    }

    const merchantLogin = await login(stack, SEED_MERCHANT_ADMIN.username, SEED_MERCHANT_ADMIN.password)
    assertCondition(merchantLogin.actor.userId === "test-merchant-admin-user", "merchant admin userId fixed")
    assertCondition(merchantLogin.actor.email === "13900000000@foxmall.test", "merchant admin email")
    assertCondition(
      merchantLogin.actor.roles.length === 1 && merchantLogin.actor.roles[0] === "merchant_admin",
      "merchant admin roles merchant_admin"
    )
    assertCondition(
      merchantLogin.tenant.id === "tenant-test-merchant" && merchantLogin.tenant.slug === "test-merchant",
      "merchant admin tenant test-merchant"
    )
    assertCondition(merchantLogin.tenant.kind === "merchant", "merchant admin tenant kind merchant")
    assertCondition(merchantLogin.tenant.status === "active", "merchant admin tenant active")

    const merchantToken = merchantLogin.token
    const merchantMe = await api<{ readonly userId: string; readonly roles: ReadonlyArray<string> }>(
      stack,
      "GET",
      "/auth/me",
      { token: merchantToken }
    )
    expectStatus(merchantMe, 200, "merchant admin /auth/me")
    assertCondition(merchantMe.body.roles.includes("merchant_admin"), "merchant admin /auth/me roles")

    const shopProfile = await api<ShopProfileShape>(stack, "GET", "/merchant/shop-profile", {
      token: merchantToken
    })
    expectStatus(shopProfile, 200, "merchant admin shop profile")
    assertCondition(shopProfile.body.tenantId === "tenant-test-merchant", "shop profile tenant")
    assertCondition(shopProfile.body.displayName === "测试商户", "shop profile display name")

    for (const path of ["/merchant/products", "/merchant/orders", "/merchant/finance/balance"]) {
      const result = await api(stack, "GET", path, { token: merchantToken })
      expectStatus(result, 200, `merchant admin GET ${path}`)
    }

    const seedRerun = await runCommand([process.execPath, "run", "scripts/seed.ts"], {
      cwd: resolve(import.meta.dir, "../../packages/effect-ts"),
      env: {
        DATABASE_URL: stack.databaseUrl,
        APP_DATABASE_URL: stack.appDatabaseUrl,
        DB_DRIVER: "postgres",
        HOST: "127.0.0.1",
        PAYMENT_PROVIDER: "mock",
        PAYMENT_WEBHOOK_SECRET: WEBHOOK_SECRET,
        MERCHANT_OF_RECORD: "platform",
        SESSION_SECRET: "acceptance-session-secret",
        SESSION_TTL_SECONDS: "86400",
        OUTBOX_POLL_MS: "25",
        LOG_LEVEL: "Info",
        LOG_FORMAT: "json"
      }
    })
    assertCondition(seedRerun.exitCode === 0, `seed rerun exit 0 (got ${seedRerun.exitCode}): ${seedRerun.stderr}`)
    assertCondition(seedRerun.stdout.includes("seed:"), "seed rerun log line present")
    assertCondition(seedRerun.stdout.includes("migrations applied: 0"), "seed rerun applied 0 migrations")

    const tenantsAfterReseed = await api<TenantsResponseShape>(stack, "GET", "/platform/tenants", {
      token: admin.token
    })
    expectStatus(tenantsAfterReseed, 200, "admin list tenants after reseed")
    assertCondition(
      tenantsAfterReseed.body.tenants.filter((tenant) => tenant.slug === "test-merchant").length === 1,
      "seed rerun does not duplicate test-merchant tenant"
    )
    assertCondition(
      tenantsAfterReseed.body.tenants.filter((tenant) => tenant.id === "platform").length === 1,
      "seed rerun does not duplicate platform tenant"
    )

    const adminAgain = await login(stack, SEED_ADMIN.username, SEED_ADMIN.password)
    assertCondition(adminAgain.actor.userId === "platform-admin-user", "admin login after reseed")
    const supportAgain = await login(stack, SEED_SUPPORT.username, SEED_SUPPORT.password)
    assertCondition(supportAgain.actor.userId === "platform-support-user", "support login after reseed")
    const customerAgain = await login(stack, SEED_CUSTOMER.username, SEED_CUSTOMER.password)
    assertCondition(customerAgain.actor.userId === "test-customer-user", "customer login after reseed")
    const merchantAgain = await login(stack, SEED_MERCHANT_ADMIN.username, SEED_MERCHANT_ADMIN.password)
    assertCondition(merchantAgain.actor.userId === "test-merchant-admin-user", "merchant admin login after reseed")

    const result = {
      adminLogin: 200,
      adminRoles: admin.actor.roles,
      supportLogin: 200,
      supportOldPasswordRejected: supportOldPass.status,
      oldAdminRejected: [oldAdminOldPass.status, oldAdminNewPass.status],
      customerLogin: 200,
      customerUserId: customerLogin.body.actor.userId,
      customerTenant: customerLogin.body.tenant.id,
      customerEndpoints: ["/storefront/addresses", "/storefront/cart", "/storefront/orders", "/storefront/favorites"],
      merchantLogin: 200,
      merchantUserId: merchantLogin.actor.userId,
      merchantTenant: merchantLogin.tenant.id,
      merchantTenantSlug: merchantLogin.tenant.slug,
      merchantEndpoints: ["/merchant/products", "/merchant/orders", "/merchant/shop-profile", "/merchant/finance/balance"],
      qualificationStatus: testMerchant.qualification?.status ?? null,
      qualificationLicenseMatches: testMerchant.qualification?.licenseNo === "TEST-LIC-2026-0001",
      shopProfileDisplayNameMatches: testMerchant.shop?.displayName === "测试商户",
      merchantTenantNameMatches: testMerchant.tenant.name === "测试商户",
      seedRerunExitCode: seedRerun.exitCode,
      seedRerunLog: seedRerun.stdout.trim(),
      tenantsAfterReseed: tenantsAfterReseed.body.tenants.length
    }
    console.log(JSON.stringify(result, null, 2))
    await archiveResult("seed-accounts", result)
  } finally {
    await stack.stop()
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exitCode = 1
})
