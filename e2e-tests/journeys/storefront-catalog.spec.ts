import { createStorefrontTest, expect } from "./fixtures"
import { STOREFRONT_CATEGORY } from "./storefront-data"

const test = createStorefrontTest()

test.describe("storefront catalog", () => {
  test("all products page lists the seeded catalog", async ({ catalogPage, page }) => {
    await catalogPage.gotoAllProducts()

    await expect(page).toHaveURL(/\/categories$/)
    await expect(catalogPage.heading).toHaveText("All Products")
    await expect(catalogPage.listingCount).not.toHaveText(/^0 listings$/)
    await expect(catalogPage.productCards.first()).toBeVisible()
  })

  test("category page lists products in its subtree", async ({ catalogPage, page }) => {
    await catalogPage.gotoCategory(STOREFRONT_CATEGORY.handle)

    await expect(page).toHaveURL(new RegExp(`/categories/${STOREFRONT_CATEGORY.handle}$`))
    await expect(catalogPage.heading).toHaveText(STOREFRONT_CATEGORY.name)
    await expect(catalogPage.listingCount).not.toHaveText(/^0 listings$/)
    await expect(catalogPage.productCards.first()).toBeVisible()
  })

  test("searching from the header filters the listing", async ({
    homePage,
    catalogPage,
    page,
  }) => {
    await homePage.goto()
    await homePage.search("Meridian")

    await expect(page).toHaveURL(/\/categories\?query=Meridian$/)
    await expect(catalogPage.listingCount).not.toHaveText(/^0 listings$/)
    await expect(catalogPage.productCards.first()).toBeVisible()
  })
})
