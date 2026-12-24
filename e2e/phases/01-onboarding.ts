import { expect, test } from "@playwright/test"
import type { PhaseContext } from "../context"
import {
  expectRecord,
  fieldNumber,
  fieldRecord,
  fieldString,
  loginApi,
  platformAdminCredentials,
  recordsOf,
  urls
} from "../helpers"

const applicationIdPattern = /申请编号：([0-9a-fA-F-]{36})/

export const runPhase01 = async (ctx: PhaseContext): Promise<void> => {
  const { page, state } = ctx
  const suffix = state.suffix
  const merchantA = state.merchants.a
  const merchantB = state.merchants.b

  merchantA.slug = `e2e-shop-a-${suffix}`
  merchantA.companyName = `E2E 星河优选 ${suffix}`
  merchantA.licenseNo = `LIC-A-${suffix}`
  merchantA.adminName = "星河管理员"
  merchantA.adminEmail = `e2e-admin-a-${suffix}@foxmall.test`
  merchantA.adminPassword = "e2e-admin-pass-A"

  merchantB.slug = `e2e-shop-b-${suffix}`
  merchantB.companyName = `E2E 山野风物 ${suffix}`
  merchantB.licenseNo = `LIC-B-${suffix}`
  merchantB.adminName = "山野管理员"
  merchantB.adminEmail = `e2e-admin-b-${suffix}@foxmall.test`
  merchantB.adminPassword = "e2e-admin-pass-B"

  const platformSession = await loginApi(
    ctx.request,
    platformAdminCredentials.username,
    platformAdminCredentials.password
  )
  expect(platformSession.actor.email).toBe(platformAdminCredentials.username)
  ctx.persist()

  await test.step("商户端登录封面与 W3 封面无文本 SVG 校验", async () => {
    await page.goto(`${urls.tenant}/login`)
    await expect(page.getByTestId("login-page")).toBeVisible()
    await expect(page.getByTestId("login-title")).toContainText("商户登录")
    await expect(page.getByText("开店卖货，就这么简单", { exact: true })).toBeVisible()
    await expect(page.getByText("fox-mall · 多商户电商平台", { exact: true })).toBeVisible()
    await expect(
      page.getByText("商家入驻、商品上架、订单履约与结算，一站式完成。", { exact: true })
    ).toBeVisible()
    expect(await page.locator('[data-testid="login-page"] svg text').count()).toBe(0)

    const tenantsBefore = recordsOf(
      expectRecord(
        await ctx.api({ path: "/platform/tenants", token: platformSession.token }),
        "tenants response before apply"
      ),
      "tenants",
      "tenants response before apply"
    )
    expect(tenantsBefore.some((entry) => entry["slug"] === merchantA.slug)).toBe(false)

    await ctx.shot("tenant-login")
  })

  await test.step("商户端提交商户 A 入驻申请", async () => {
    await page.getByRole("link", { name: "提交入驻申请" }).click()
    await expect(page).toHaveURL(/\/apply$/)

    await page.getByTestId("apply-company-input").fill(merchantA.companyName)
    await page.getByTestId("apply-slug-input").fill(merchantA.slug)
    await page.getByTestId("apply-license-no-input").fill(merchantA.licenseNo)
    await page.getByTestId("apply-admin-name-input").fill(merchantA.adminName)
    await page.getByTestId("apply-admin-email-input").fill(merchantA.adminEmail)
    await page.getByTestId("apply-admin-password-input").fill(merchantA.adminPassword)
    await page.getByTestId("apply-submit-button").click()

    const success = page.getByTestId("apply-success")
    await expect(success).toBeVisible()
    await expect(success).toContainText("待审核")
    const successText = await success.innerText()
    const uiApplicationId = applicationIdPattern.exec(successText)?.[1] ?? ""
    expect(uiApplicationId).not.toBe("")

    const pendingBody = await ctx.api({
      path: "/platform/onboarding/applications?status=pending",
      token: platformSession.token
    })
    const pending = recordsOf(
      expectRecord(pendingBody, "pending applications response"),
      "applications",
      "pending applications response"
    )
    const application = expectRecord(
      pending.find((entry) => entry["id"] === uiApplicationId),
      "pending application A"
    )
    expect(fieldString(application, "status", "pending application A")).toBe("pending")
    expect(fieldString(application, "companyName", "pending application A")).toBe(merchantA.companyName)
    expect(fieldString(application, "contactEmail", "pending application A")).toBe(merchantA.adminEmail)
    const qualification = fieldRecord(application, "qualification", "pending application A")
    expect(fieldString(qualification, "licenseNo", "pending application A.qualification")).toBe(
      merchantA.licenseNo
    )

    await ctx.shot("tenant-apply-submitted")
  })

  await test.step("运营端登录封面与平台管理员登录", async () => {
    await page.goto(`${urls.operator}/login`)
    await expect(page.getByTestId("login-page")).toBeVisible()
    await expect(page.getByTestId("login-title")).toContainText("平台运营登录")
    await expect(page.getByText("全局一屏，尽在掌握", { exact: true })).toBeVisible()
    await expect(page.getByText("fox-mall · 多商户电商平台", { exact: true })).toBeVisible()
    await expect(
      page.getByText("商户、商品、订单与经营数据，管理端统一掌控。", { exact: true })
    ).toBeVisible()
    expect(await page.locator('[data-testid="login-page"] svg text').count()).toBe(0)
    await ctx.shot("operator-login")

    await page.getByTestId("login-username-input").fill(platformAdminCredentials.username)
    await page.getByTestId("login-password-input").fill(platformAdminCredentials.password)
    await page.getByTestId("login-submit-button").click()
    await expect(page).toHaveURL(/\/onboarding$/)

    const pendingBody = await ctx.api({
      path: "/platform/onboarding/applications?status=pending",
      token: platformSession.token
    })
    const pending = recordsOf(
      expectRecord(pendingBody, "pending applications response"),
      "applications",
      "pending applications response"
    )
    const mine = pending.find((entry) => entry["contactEmail"] === merchantA.adminEmail)
    expect(mine?.["status"]).toBe("pending")
  })

  await test.step("运营端审核通过商户 A 入驻申请", async () => {
    const row = page.getByTestId("application-row").filter({ hasText: merchantA.companyName })
    await expect(row).toBeVisible()
    const applicationIdAttr = await row.getAttribute("data-application-id")
    expect(applicationIdAttr).toBeTruthy()
    merchantA.applicationId = applicationIdAttr ?? ""
    expect(merchantA.applicationId).not.toBe("")
    await ctx.shot("operator-onboarding-pending")

    await row.getByTestId("application-approve-button").click()
    await expect(row).toBeHidden()

    const pendingAfterBody = await ctx.api({
      path: "/platform/onboarding/applications?status=pending",
      token: platformSession.token
    })
    const pendingAfter = recordsOf(
      expectRecord(pendingAfterBody, "pending applications response after approve"),
      "applications",
      "pending applications response after approve"
    )
    expect(pendingAfter.some((entry) => entry["id"] === merchantA.applicationId)).toBe(false)

    await ctx.shot("operator-onboarding-approved")
    ctx.persist()
  })

  await test.step("校验审核结果、租户激活与商户 A 管理员会话", async () => {
    const approvedBody = await ctx.api({
      path: "/platform/onboarding/applications?status=approved",
      token: platformSession.token
    })
    const approved = recordsOf(
      expectRecord(approvedBody, "approved applications response"),
      "applications",
      "approved applications response"
    )
    const approvedApplication = expectRecord(
      approved.find((entry) => entry["id"] === merchantA.applicationId),
      "approved application A"
    )
    expect(fieldString(approvedApplication, "status", "approved application A")).toBe("approved")
    expect(fieldString(approvedApplication, "companyName", "approved application A")).toBe(
      merchantA.companyName
    )

    const tenantsBody = await ctx.api({ path: "/platform/tenants", token: platformSession.token })
    const tenants = recordsOf(expectRecord(tenantsBody, "tenants response"), "tenants", "tenants response")
    const tenant = expectRecord(
      tenants.find((entry) => entry["slug"] === merchantA.slug),
      "tenant A"
    )
    expect(fieldString(tenant, "status", "tenant A")).toBe("active")
    expect(fieldString(tenant, "name", "tenant A")).toBe(merchantA.companyName)
    merchantA.tenantId = fieldString(tenant, "id", "tenant A")

    const adminSession = await loginApi(ctx.request, merchantA.adminEmail, merchantA.adminPassword)
    expect(adminSession.tenant.id).toBe(merchantA.tenantId)
    expect(adminSession.tenant.slug).toBe(merchantA.slug)
    expect(adminSession.actor.email).toBe(merchantA.adminEmail)
    merchantA.adminToken = adminSession.token

    ctx.log(
      `phase01 approved merchant A: application=${merchantA.applicationId} tenant=${merchantA.tenantId} slug=${merchantA.slug} email=${merchantA.adminEmail}`
    )
    ctx.persist()
  })

  await test.step("商户 A 管理员通过商户端 UI 登录进入商品与库存页", async () => {
    await ctx.loginUi(urls.tenant, merchantA.adminEmail, merchantA.adminPassword)
    await expect(page).toHaveURL(/\/products$/)
    await expect(page.getByRole("heading", { name: "商品与库存", exact: true })).toBeVisible()

    const merchantConfig = expectRecord(
      await ctx.api({ path: "/merchant/config", token: merchantA.adminToken }),
      "merchant config"
    )
    const effective = fieldRecord(merchantConfig, "effective", "merchant config")
    expect(fieldNumber(effective, "commissionBps", "merchant config.effective")).toBeGreaterThanOrEqual(0)

    ctx.persist()
  })
}
