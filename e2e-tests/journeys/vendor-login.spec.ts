import { createDashboardTest, expect } from "./fixtures"
import { E2E_SELLER } from "../seed"

const test = createDashboardTest("vendor")

test.describe("vendor authentication", () => {
  test("valid credentials reach store selection", async ({ loginPage, page }) => {
    await loginPage.goto()
    await loginPage.login(E2E_SELLER.email, E2E_SELLER.password)

    await page.waitForURL(/\/store-select/)
    await expect(page.getByRole("button", { name: new RegExp(E2E_SELLER.name) })).toBeVisible()
  })

  test("invalid credentials stay on the login page without an unhandled rejection", async ({
    loginPage,
    page,
  }) => {
    const pageErrors: Error[] = []
    page.on("pageerror", (error) => pageErrors.push(error))

    await loginPage.goto()
    await loginPage.login(E2E_SELLER.email, "wrong-password")

    await expect(page).toHaveURL(/\/login/)
    await expect(loginPage.emailInput).toBeVisible()
    await expect(page.getByText("Invalid email or password")).toBeVisible()
    expect(pageErrors.map((error) => error.message)).toEqual([])
  })

  test("failed password reset request shows an error without an unhandled rejection", async ({
    page,
  }) => {
    const pageErrors: Error[] = []
    page.on("pageerror", (error) => pageErrors.push(error))
    await page.route("**/auth/member/emailpass/reset-password", (route) =>
      route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ message: "Reset password failed" }),
      })
    )

    await page.goto("/reset-password")
    await page.getByPlaceholder("Email").fill(E2E_SELLER.email)
    await page.getByRole("button", { name: /send reset instructions/i }).click()

    await expect(page.getByText("Reset password failed")).toBeVisible()
    expect(pageErrors.map((error) => error.message)).toEqual([])
  })
})
