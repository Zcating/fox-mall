import { createDashboardTest, expect } from "./fixtures"
import { E2E_ADMIN } from "../seed"

// Reference admin flow. Demonstrates the patterns every future e2e flow follows:
// a per-area test bound to the panel baseURL, a page object for actions, one
// behavior per test, and web-first assertions owned by the test.
const test = createDashboardTest("admin")

test.describe("admin authentication", () => {
  test("valid credentials reach the dashboard", async ({ loginPage, page }) => {
    await loginPage.goto()
    await loginPage.login(E2E_ADMIN.email, E2E_ADMIN.password)

    await page.waitForURL((url) => !url.pathname.startsWith("/login"))
    await expect(loginPage.emailInput).toBeHidden()
  })

  test("invalid credentials stay on the login page without an unhandled rejection", async ({
    loginPage,
    page,
  }) => {
    const pageErrors: Error[] = []
    page.on("pageerror", (error) => pageErrors.push(error))

    await loginPage.goto()
    await loginPage.login(E2E_ADMIN.email, "wrong-password")

    await expect(page).toHaveURL(/\/login/)
    await expect(loginPage.emailInput).toBeVisible()
    await expect(
      page.getByText("Incorrect email or password. Please try again.")
    ).toBeVisible()
    expect(pageErrors.map((error) => error.message)).toEqual([])
  })

  test("failed password reset request shows an error without an unhandled rejection", async ({
    page,
  }) => {
    const pageErrors: Error[] = []
    page.on("pageerror", (error) => pageErrors.push(error))
    await page.route("**/auth/user/emailpass/reset-password", (route) =>
      route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ message: "Reset password failed" }),
      })
    )

    await page.goto("/reset-password")
    await page.getByTestId("reset-password-email-input").fill(E2E_ADMIN.email)
    await page.getByTestId("reset-password-submit-button").click()

    await expect(page.getByText("Reset password failed")).toBeVisible()
    expect(pageErrors.map((error) => error.message)).toEqual([])
  })
})
