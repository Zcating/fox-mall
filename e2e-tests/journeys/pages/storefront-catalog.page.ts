import { type Page, type Locator } from "@playwright/test"
import { STOREFRONT_LOCALE } from "../../src/stack/paths"

export class StorefrontCatalogPage {
  readonly heading: Locator
  readonly listingCount: Locator
  readonly productCards: Locator
  readonly emptyResults: Locator

  constructor(private readonly page: Page) {
    this.heading = page.getByRole("heading", { level: 1 })
    this.listingCount = page.getByTestId("product-listing-count")
    this.productCards = page.getByTestId("product-card")
    this.emptyResults = page.getByTestId("product-listing-no-results-view")
  }

  async gotoAllProducts() {
    await this.page.goto(`/${STOREFRONT_LOCALE}/categories`)
  }

  async gotoCategory(handle: string) {
    await this.page.goto(`/${STOREFRONT_LOCALE}/categories/${handle}`)
  }
}
