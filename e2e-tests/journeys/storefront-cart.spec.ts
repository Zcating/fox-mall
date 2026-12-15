import { createStorefrontTest, expect } from "./fixtures"
import { STOREFRONT_PRODUCT } from "./storefront-data"
import type { StorefrontCartPage } from "./pages/storefront-cart.page"
import type { StorefrontProductPage } from "./pages/storefront-product.page"

const test = createStorefrontTest()

async function addProductToCart(productPage: StorefrontProductPage, cartPage: StorefrontCartPage) {
  await productPage.goto(STOREFRONT_PRODUCT.handle)
  await productPage.addToCart()
  await expect(productPage.cartDrawer).toBeVisible()
  await productPage.openCartFromDrawer()
  await expect(cartPage.itemTitles.first()).toContainText(STOREFRONT_PRODUCT.title)
}

test.describe("storefront cart", () => {
  test("increasing quantity persists across reload", async ({
    productPage,
    cartPage,
    page,
  }) => {
    await addProductToCart(productPage, cartPage)
    await expect(cartPage.quantityValue).toHaveText("1")

    await cartPage.increaseQuantity()

    await expect(page).toHaveURL(/\/cart$/)
    await expect(cartPage.quantityValue).toHaveText("2")
    await cartPage.reload()
    await expect(cartPage.quantityValue).toHaveText("2")
    await expect(cartPage.headerCartCount).toHaveText("2")
  })

  test("removing the item empties the cart and persists across reload", async ({
    productPage,
    cartPage,
  }) => {
    await addProductToCart(productPage, cartPage)

    await cartPage.removeItem()
    await expect(cartPage.emptyState).toBeVisible()
    await expect(cartPage.itemTitles).toHaveCount(0)

    await cartPage.reload()
    await expect(cartPage.emptyState).toBeVisible()
    await expect(cartPage.headerCartCount).toHaveCount(0)
  })
})
