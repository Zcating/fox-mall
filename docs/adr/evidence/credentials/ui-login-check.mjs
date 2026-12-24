import { chromium } from "@playwright/test"

const executablePath = process.env["E2E_CHROMIUM_EXECUTABLE"]
const browser = await chromium.launch({
  headless: true,
  ...(executablePath === undefined || executablePath.length === 0 ? {} : { executablePath })
})

const cases = [
  {
    label: "operator admin@fox.dev",
    url: "http://localhost:8011/login",
    username: "admin@fox.dev",
    password: "Abcd1234",
    expectedPath: "/onboarding",
    expectedText: "admin@fox.dev"
  },
  {
    label: "tenant 13900000000",
    url: "http://localhost:8012/login",
    username: "13900000000",
    password: "Abcd1234",
    expectedPath: "/products",
    expectedText: "13900000000"
  },
  {
    label: "storefront 13800000000",
    url: "http://localhost:8013/login",
    username: "13800000000",
    password: "Abcd1234",
    expectedPath: "/",
    expectedText: "13800000000"
  }
]

const results = []
try {
  for (const item of cases) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    await page.goto(item.url, { waitUntil: "networkidle" })
    const placeholder = await page.getByTestId("login-username-input").getAttribute("placeholder")
    const inputType = await page.getByTestId("login-username-input").getAttribute("type")
    const hint = await page.getByTestId("login-hint").innerText()
    await page.getByTestId("login-username-input").fill(item.username)
    await page.getByTestId("login-password-input").fill(item.password)
    await page.getByTestId("login-submit-button").click()
    await page.waitForURL((url) => {
      const pathname = url.pathname
      return item.expectedPath === "/" ? pathname === "/" : pathname === item.expectedPath
    }, { timeout: 15000 })
    await page.waitForLoadState("domcontentloaded")
    const bodyText = await page.locator("body").innerText()
    const ok = bodyText.includes(item.expectedText)
    results.push({
      label: item.label,
      url: item.url,
      username: item.username,
      inputType: inputType ?? "(none)",
      placeholder,
      hint,
      landedPath: new URL(page.url()).pathname,
      bodyContainsUsername: ok
    })
    console.log(`PASS ${item.label} -> ${new URL(page.url()).pathname} placeholder=${JSON.stringify(placeholder)} type=${inputType ?? "(none)"} bodyContainsUsername=${ok}`)
    await context.close()
  }
} finally {
  await browser.close()
}
console.log(`UI_LOGIN_CHECK_OK ${JSON.stringify(results)}`)
