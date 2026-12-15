import { type Page, type Locator } from "@playwright/test"
import { STOREFRONT_LOCALE } from "../../src/stack/paths"

export class StorefrontAuthPage {
  readonly loginPage: Locator
  readonly registerPage: Locator
  readonly loginRegisterLink: Locator
  readonly sessionRequiredAlert: Locator

  constructor(private readonly page: Page) {
    this.loginPage = page.getByTestId("login-page")
    this.registerPage = page.getByTestId("register-page")
    this.loginRegisterLink = page.getByTestId("login-register-link")
    this.sessionRequiredAlert = page.getByTestId("login-auth-alert")
  }

  async gotoLogin() {
    await this.page.goto(`/${STOREFRONT_LOCALE}/login`)
  }

  async openRegisterFromLogin() {
    await this.loginRegisterLink.click()
  }
}
