import { createStorefrontTest, expect, STOREFRONT_LOCALE } from "./fixtures"

const test = createStorefrontTest()

test.describe("storefront authentication", () => {
  test("header account link opens the login page", async ({ homePage, authPage, page }) => {
    await homePage.goto()
    await homePage.openLogin()

    await expect(page).toHaveURL(new RegExp(`/${STOREFRONT_LOCALE}/login$`))
    await expect(authPage.loginPage).toBeVisible()
  })

  test("login page links to the registration page", async ({ authPage, page }) => {
    await authPage.gotoLogin()
    await authPage.openRegisterFromLogin()

    await expect(page).toHaveURL(new RegExp(`/${STOREFRONT_LOCALE}/register$`))
    await expect(authPage.registerPage).toBeVisible()
  })

  test("protected account route redirects to login", async ({ page, authPage }) => {
    await page.goto(`/${STOREFRONT_LOCALE}/user`)

    await expect(page).toHaveURL(new RegExp(`/${STOREFRONT_LOCALE}/login\\?sessionRequired=true$`))
    await expect(authPage.loginPage).toBeVisible()
    await expect(authPage.sessionRequiredAlert).toContainText("Please log in to continue.")
  })
})
