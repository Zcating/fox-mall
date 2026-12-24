const apiBase = process.env["API_BASE"] ?? "http://127.0.0.1:8010"
const checkFrontends = process.env["CHECK_FRONTENDS"] === "1"

const request = async (method, path, options = {}) => {
  const headers = { accept: "application/json" }
  if (options.token !== undefined) headers["authorization"] = `Bearer ${options.token}`
  let body
  if (options.body !== undefined) {
    headers["content-type"] = "application/json"
    body = JSON.stringify(options.body)
  }
  const response = await fetch(`${apiBase}${path}`, { method, headers, body })
  const text = await response.text()
  let json
  try {
    json = text.length === 0 ? undefined : JSON.parse(text)
  } catch {
    json = undefined
  }
  return { status: response.status, text, json }
}

let failures = 0
const check = (condition, label, detail) => {
  if (condition) {
    console.log(`PASS  ${label}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${label}${detail === undefined ? "" : ` :: ${detail}`}`)
}

const login = async (path, username, password) => {
  const result = await request("POST", path, { body: { username, password } })
  return result
}

const health = await request("GET", "/health/ready")
check(health.status === 200 && health.json?.status === "ready" && health.json?.database === true, "GET /health/ready 200 ready", health.text)

if (checkFrontends) {
  for (const url of ["http://localhost:8011/", "http://localhost:8012/", "http://localhost:8013/"]) {
    const response = await fetch(url)
    await response.arrayBuffer()
    check(response.status === 200, `GET ${url} 200`, `got ${response.status}`)
  }
}

const admin = await login("/auth/login", "admin@fox.dev", "Abcd1234")
check(admin.status === 200, "admin@fox.dev / Abcd1234 login 200", `${admin.status} ${admin.text}`)
if (admin.status === 200) {
  check(admin.json.actor.userId === "platform-admin-user", "admin userId platform-admin-user", admin.json.actor.userId)
  check(admin.json.actor.email === "admin@fox.dev", "admin email admin@fox.dev", admin.json.actor.email)
  check(JSON.stringify(admin.json.actor.roles) === '["platform_admin"]', "admin roles [platform_admin]", JSON.stringify(admin.json.actor.roles))
  check(admin.json.tenant.id === "platform", "admin tenant platform", admin.json.tenant.id)
  console.log(`INFO  admin login -> actor=${admin.json.actor.userId}/${admin.json.actor.email} roles=${admin.json.actor.roles.join(",")} tenant=${admin.json.tenant.id}/${admin.json.tenant.slug}`)
}

const adminMe = await request("GET", "/auth/me", { token: admin.json?.token })
check(adminMe.status === 200 && adminMe.json?.email === "admin@fox.dev", "admin GET /auth/me 200 admin@fox.dev", `${adminMe.status} ${adminMe.text}`)

const merchants = await request("GET", "/platform/merchants", { token: admin.json?.token })
check(merchants.status === 200, "admin GET /platform/merchants 200", `${merchants.status} ${merchants.text}`)
const testMerchant = merchants.json?.merchants?.find((entry) => entry.tenant?.slug === "test-merchant")
check(testMerchant !== undefined, "platform merchants includes test-merchant", merchants.text?.slice(0, 300))
if (testMerchant !== undefined) {
  check(testMerchant.tenant.id === "tenant-test-merchant" && testMerchant.tenant.name === "测试商户" && testMerchant.tenant.status === "active", "test merchant tenant active 测试商户", JSON.stringify(testMerchant.tenant))
  check(testMerchant.qualification?.status === "verified", "test merchant qualification verified", JSON.stringify(testMerchant.qualification))
  check(testMerchant.shop?.displayName === "测试商户", "test merchant shop profile 测试商户", JSON.stringify(testMerchant.shop))
}

const supportOld = await login("/auth/login", "platform-support@foxmall.test", "platform-support-pass")
check(supportOld.status === 401, "platform-support old password rejected 401", `got ${supportOld.status}`)
const support = await login("/auth/login", "platform-support@foxmall.test", "Abcd1234")
check(support.status === 200 && support.json?.actor?.userId === "platform-support-user" && JSON.stringify(support.json?.actor?.roles) === '["platform_support"]', "platform-support@foxmall.test / Abcd1234 login 200 platform_support", `${support.status} ${support.text}`)

const oldAdminOldPass = await login("/auth/login", "platform-admin@foxmall.test", "platform-admin-pass")
check(oldAdminOldPass.status === 401, "old platform-admin@foxmall.test old credential rejected 401", `got ${oldAdminOldPass.status}`)
const oldAdminNewPass = await login("/auth/login", "platform-admin@foxmall.test", "Abcd1234")
check(oldAdminNewPass.status === 401, "old platform-admin@foxmall.test rejected with new password 401", `got ${oldAdminNewPass.status}`)

const customer = await login("/storefront/auth/login", "13800000000", "Abcd1234")
check(customer.status === 200, "storefront login 13800000000 / Abcd1234 200", `${customer.status} ${customer.text}`)
if (customer.status === 200) {
  check(customer.json.actor.userId === "test-customer-user", "customer userId test-customer-user", customer.json.actor.userId)
  check(customer.json.actor.email === "13800000000@foxmall.test", "customer email 13800000000@foxmall.test", customer.json.actor.email)
  check(JSON.stringify(customer.json.actor.roles) === '["customer"]', "customer roles [customer]", JSON.stringify(customer.json.actor.roles))
  check(customer.json.tenant.id === "platform" && customer.json.tenant.kind === "platform", "customer tenant platform", `${customer.json.tenant.id}/${customer.json.tenant.kind}`)
  console.log(`INFO  customer login -> actor=${customer.json.actor.userId}/${customer.json.actor.email} roles=${customer.json.actor.roles.join(",")} tenant=${customer.json.tenant.id}/${customer.json.tenant.slug}`)
}
const customerToken = customer.json?.token
for (const path of ["/storefront/addresses", "/storefront/cart", "/storefront/orders", "/storefront/favorites"]) {
  const result = await request("GET", path, { token: customerToken })
  check(result.status === 200, `customer GET ${path} 200`, `${result.status} ${result.text?.slice(0, 200)}`)
}
const customerGeneric = await login("/auth/login", "13800000000", "Abcd1234")
check(customerGeneric.status === 200 && customerGeneric.json?.actor?.userId === "test-customer-user", "generic /auth/login accepts phone 13800000000", `${customerGeneric.status} ${customerGeneric.text}`)

const merchant = await login("/auth/login", "13900000000", "Abcd1234")
check(merchant.status === 200, "merchant login 13900000000 / Abcd1234 200", `${merchant.status} ${merchant.text}`)
if (merchant.status === 200) {
  check(merchant.json.actor.userId === "test-merchant-admin-user", "merchant userId test-merchant-admin-user", merchant.json.actor.userId)
  check(merchant.json.actor.email === "13900000000@foxmall.test", "merchant email 13900000000@foxmall.test", merchant.json.actor.email)
  check(JSON.stringify(merchant.json.actor.roles) === '["merchant_admin"]', "merchant roles [merchant_admin]", JSON.stringify(merchant.json.actor.roles))
  check(merchant.json.tenant.id === "tenant-test-merchant" && merchant.json.tenant.slug === "test-merchant" && merchant.json.tenant.kind === "merchant", "merchant tenant tenant-test-merchant/test-merchant", `${merchant.json.tenant.id}/${merchant.json.tenant.slug}/${merchant.json.tenant.kind}`)
  console.log(`INFO  merchant login -> actor=${merchant.json.actor.userId}/${merchant.json.actor.email} roles=${merchant.json.actor.roles.join(",")} tenant=${merchant.json.tenant.id}/${merchant.json.tenant.slug}`)
}
const merchantToken = merchant.json?.token
const shopProfile = await request("GET", "/merchant/shop-profile", { token: merchantToken })
check(shopProfile.status === 200 && shopProfile.json?.displayName === "测试商户", "merchant GET /merchant/shop-profile 200 测试商户", `${shopProfile.status} ${shopProfile.text}`)
for (const path of ["/merchant/products", "/merchant/orders", "/merchant/finance/balance"]) {
  const result = await request("GET", path, { token: merchantToken })
  check(result.status === 200, `merchant GET ${path} 200`, `${result.status} ${result.text?.slice(0, 200)}`)
}

console.log(`SUMMARY failures=${failures}`)
process.exit(failures === 0 ? 0 : 1)
