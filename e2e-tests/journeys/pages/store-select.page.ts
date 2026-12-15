import { type Page } from "@playwright/test"

export class StoreSelectPage {
  constructor(private readonly page: Page) {}

  async selectStore(name: string) {
    await this.page.getByRole("button", { name: new RegExp(name) }).click()
  }
}
