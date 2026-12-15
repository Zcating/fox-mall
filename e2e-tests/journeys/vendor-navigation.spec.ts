import type { Page } from "@playwright/test"
import { createDashboardTest, expect } from "./fixtures"
import type { LoginPage } from "./pages/login.page"
import type { StoreSelectPage } from "./pages/store-select.page"
import { E2E_SELLER } from "../seed"

const test = createDashboardTest("vendor")

async function signIn(
  loginPage: LoginPage,
  storeSelectPage: StoreSelectPage,
  page: Page
) {
  await loginPage.goto()
  await loginPage.login(E2E_SELLER.email, E2E_SELLER.password)
  await page.waitForURL(/\/store-select/)
  await storeSelectPage.selectStore(E2E_SELLER.name)
  await page.waitForURL((url) => !url.pathname.startsWith("/store-select"))
}

test.describe("vendor navigation", () => {
  test("products list opens after selecting a store", async ({
    loginPage,
    storeSelectPage,
    page,
  }) => {
    await signIn(loginPage, storeSelectPage, page)
    await page.goto("/products")

    await expect(page).toHaveURL(/\/products/)
    await expect(page.getByRole("heading", { name: /products/i })).toBeVisible()
  })

  test("orders list opens after selecting a store", async ({
    loginPage,
    storeSelectPage,
    page,
  }) => {
    await signIn(loginPage, storeSelectPage, page)
    await page.goto("/orders")

    await expect(page).toHaveURL(/\/orders/)
    await expect(page.getByRole("heading", { name: /orders/i })).toBeVisible()
  })

  test("store settings opens after selecting a store", async ({
    loginPage,
    storeSelectPage,
    page,
  }) => {
    await signIn(loginPage, storeSelectPage, page)
    await page.goto("/settings/store")

    await expect(page).toHaveURL(/\/settings\/store/)
    await expect(
      page.getByRole("heading", { name: new RegExp(E2E_SELLER.name) })
    ).toBeVisible()
  })
})
