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

  test("invalid credentials stay on the login page", async ({ loginPage, page }) => {
    await loginPage.goto()
    await loginPage.login(E2E_SELLER.email, "wrong-password")

    await expect(page).toHaveURL(/\/login/)
    await expect(loginPage.emailInput).toBeVisible()
  })
})
