import { test, expect } from "@playwright/test"

test("intentional failure to verify CI artifacts", async ({ page }) => {
  await page.goto("about:blank")
  await expect(page.getByText("this-does-not-exist")).toBeVisible({ timeout: 300 })
})
