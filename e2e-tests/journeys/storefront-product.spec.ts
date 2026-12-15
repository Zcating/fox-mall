import { createStorefrontTest, expect } from "./fixtures"
import { STOREFRONT_PRODUCT } from "./storefront-data"

const test = createStorefrontTest()

test.describe("storefront product detail", () => {
  test("product page shows title, price and add-to-cart action", async ({
    productPage,
  }) => {
    await productPage.goto(STOREFRONT_PRODUCT.handle)

    await expect(productPage.details).toBeVisible()
    await expect(productPage.title).toHaveText(STOREFRONT_PRODUCT.title)
    await expect(productPage.price).toBeVisible()
    await expect(productPage.addToCartButton).toBeEnabled()
  })

  test("adding a product shows it on the cart page after reload", async ({
    productPage,
    cartPage,
    page,
  }) => {
    await productPage.goto(STOREFRONT_PRODUCT.handle)
    await productPage.addToCart()

    await expect(productPage.cartDrawer).toBeVisible()
    await expect(productPage.drawerItem).toContainText(STOREFRONT_PRODUCT.title)
    await productPage.openCartFromDrawer()

    await expect(page).toHaveURL(/\/cart$/)
    await expect(cartPage.itemTitles.first()).toContainText(STOREFRONT_PRODUCT.title)
    await cartPage.reload()
    await expect(cartPage.itemTitles.first()).toContainText(STOREFRONT_PRODUCT.title)
  })
})
