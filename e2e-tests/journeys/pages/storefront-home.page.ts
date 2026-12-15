import { type Page, type Locator } from "@playwright/test"
import { STOREFRONT_LOCALE } from "../../src/stack/paths"

export class StorefrontHomePage {
  readonly header: Locator
  readonly productCards: Locator
  readonly searchInput: Locator
  readonly accountLink: Locator

  constructor(private readonly page: Page) {
    this.header = page.getByTestId("header")
    this.productCards = page.getByTestId("product-card")
    this.searchInput = page
      .getByTestId("navbar-search-desktop")
      .getByPlaceholder("Search product")
    this.accountLink = page.getByLabel("Go to user profile")
  }

  async goto() {
    await this.page.goto(`/${STOREFRONT_LOCALE}`)
  }

  async search(query: string) {
    await this.searchInput.fill(query)
    await this.searchInput.press("Enter")
  }

  async openLogin() {
    await this.accountLink.click()
  }
}
