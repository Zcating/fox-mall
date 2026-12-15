import { readFileSync } from "fs"
import { test as base, expect } from "@playwright/test"
import { STACK_STATE_FILE, STOREFRONT_LOCALE } from "../src/stack/paths"
import { LoginPage } from "./pages/login.page"
import { StoreSelectPage } from "./pages/store-select.page"
import { StorefrontAuthPage } from "./pages/storefront-auth.page"
import { StorefrontCartPage } from "./pages/storefront-cart.page"
import { StorefrontCatalogPage } from "./pages/storefront-catalog.page"
import { StorefrontHomePage } from "./pages/storefront-home.page"
import { StorefrontProductPage } from "./pages/storefront-product.page"

export interface StackUrls {
  medusa: string
  admin: string
  vendor: string
  storefront: string
}

export type DashboardArea = "admin" | "vendor"

export function stackUrls(): StackUrls {
  return JSON.parse(readFileSync(STACK_STATE_FILE, "utf-8"))
}

interface DashboardFixtures {
  loginPage: LoginPage
  storeSelectPage: StoreSelectPage
}

export function createDashboardTest(area: DashboardArea) {
  return base.extend<DashboardFixtures>({
    // eslint-disable-next-line no-empty-pattern
    baseURL: async ({}, use) => {
      await use(stackUrls()[area])
    },
    loginPage: async ({ page }, use) => {
      await use(new LoginPage(page))
    },
    storeSelectPage: async ({ page }, use) => {
      await use(new StoreSelectPage(page))
    },
  })
}

interface StorefrontFixtures {
  homePage: StorefrontHomePage
  catalogPage: StorefrontCatalogPage
  productPage: StorefrontProductPage
  cartPage: StorefrontCartPage
  authPage: StorefrontAuthPage
}

export function createStorefrontTest() {
  return base.extend<StorefrontFixtures>({
    // eslint-disable-next-line no-empty-pattern
    baseURL: async ({}, use) => {
      await use(stackUrls().storefront)
    },
    homePage: async ({ page }, use) => {
      await use(new StorefrontHomePage(page))
    },
    catalogPage: async ({ page }, use) => {
      await use(new StorefrontCatalogPage(page))
    },
    productPage: async ({ page }, use) => {
      await use(new StorefrontProductPage(page))
    },
    cartPage: async ({ page }, use) => {
      await use(new StorefrontCartPage(page))
    },
    authPage: async ({ page }, use) => {
      await use(new StorefrontAuthPage(page))
    },
  })
}

export { expect, STOREFRONT_LOCALE }
