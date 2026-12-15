import { type Page, type Locator } from "@playwright/test"
import { STOREFRONT_LOCALE } from "../../src/stack/paths"
import { isServerFnPost } from "./network"

export class StorefrontCartPage {
  readonly itemTitles: Locator
  readonly quantityValue: Locator
  readonly increaseQuantityButton: Locator
  readonly removeItemButton: Locator
  readonly emptyState: Locator
  readonly headerCartCount: Locator

  constructor(private readonly page: Page) {
    this.itemTitles = page.getByTestId("cart-item-title")
    this.quantityValue = page.getByTestId("cart-item-quantity-value")
    this.increaseQuantityButton = page.getByTestId("cart-item-quantity-increase")
    this.removeItemButton = page.getByTestId("cart-item-remove")
    this.emptyState = page.getByTestId("cart-empty")
    this.headerCartCount = page.getByTestId("header-cart-count")
  }

  async goto() {
    await this.page.goto(`/${STOREFRONT_LOCALE}/cart`)
  }

  async increaseQuantity() {
    await Promise.all([
      this.page.waitForResponse(isServerFnPost),
      this.increaseQuantityButton.click(),
    ])
  }

  async removeItem() {
    await Promise.all([
      this.page.waitForResponse(isServerFnPost),
      this.removeItemButton.click(),
    ])
  }

  async reload() {
    await this.page.reload()
  }
}
