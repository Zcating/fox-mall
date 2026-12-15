import { type Page, type Locator } from "@playwright/test"
import { STOREFRONT_LOCALE } from "../../src/stack/paths"
import { isServerFnPost } from "./network"

export class StorefrontProductPage {
  readonly details: Locator
  readonly title: Locator
  readonly price: Locator
  readonly addToCartButton: Locator
  readonly cartDrawer: Locator
  readonly drawerItem: Locator
  readonly drawerViewCartLink: Locator

  constructor(private readonly page: Page) {
    this.details = page.getByTestId("product-details-page")
    this.title = page.getByTestId("product-title")
    this.price = page.getByTestId("product-price-current")
    this.addToCartButton = page.getByTestId("product-add-to-cart-button")
    this.cartDrawer = page.getByTestId("cart-drawer")
    this.drawerItem = page.getByTestId("cart-drawer-item")
    this.drawerViewCartLink = page.getByTestId("cart-drawer-view-cart")
  }

  async goto(handle: string) {
    await this.page.goto(`/${STOREFRONT_LOCALE}/products/${handle}`)
  }

  async addToCart() {
    await Promise.all([
      this.page.waitForResponse(isServerFnPost),
      this.addToCartButton.click(),
    ])
  }

  async openCartFromDrawer() {
    await this.drawerViewCartLink.click()
  }
}
