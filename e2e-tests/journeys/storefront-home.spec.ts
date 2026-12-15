import { createStorefrontTest, expect, STOREFRONT_LOCALE } from "./fixtures"

const test = createStorefrontTest()

test.describe("storefront home", () => {
  test("home page loads with header and products", async ({ homePage, page }) => {
    await homePage.goto()

    await expect(page).toHaveURL(new RegExp(`/${STOREFRONT_LOCALE}$`))
    await expect(homePage.header).toBeVisible()
    await expect(homePage.productCards.first()).toBeVisible()
  })
})
