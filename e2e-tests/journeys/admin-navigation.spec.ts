import type { Page } from "@playwright/test"
import { createDashboardTest, expect } from "./fixtures"
import type { LoginPage } from "./pages/login.page"
import { E2E_ADMIN } from "../seed"

const test = createDashboardTest("admin")

async function signIn(loginPage: LoginPage, page: Page) {
  await loginPage.goto()
  await loginPage.login(E2E_ADMIN.email, E2E_ADMIN.password)
  await page.waitForURL((url) => !url.pathname.startsWith("/login"))
}

test.describe("admin navigation", () => {
  test("products list opens after login", async ({ loginPage, page }) => {
    await signIn(loginPage, page)
    await page.goto("/products")

    await expect(page.getByTestId("products-page")).toBeVisible()
    await expect(page.getByTestId("products-list-title")).toBeVisible()
  })

  test("orders list opens after login", async ({ loginPage, page }) => {
    await signIn(loginPage, page)
    await page.goto("/orders")

    await expect(page).toHaveURL(/\/orders/)
    await expect(page.getByRole("heading", { name: /orders/i })).toBeVisible()
  })

  test("stores list opens after login", async ({ loginPage, page }) => {
    await signIn(loginPage, page)
    await page.goto("/stores")

    await expect(page).toHaveURL(/\/stores/)
    await expect(page.getByRole("heading", { name: /stores/i })).toBeVisible()
  })
})
