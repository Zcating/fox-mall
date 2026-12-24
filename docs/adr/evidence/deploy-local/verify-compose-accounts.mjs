const operator = process.env["VERIFY_OPERATOR_BASE"] ?? "http://127.0.0.1:8011"
const tenant = process.env["VERIFY_TENANT_BASE"] ?? "http://127.0.0.1:8012"
const storefront = process.env["VERIFY_STOREFRONT_BASE"] ?? "http://127.0.0.1:8013"
const api = process.env["VERIFY_API_BASE"] ?? "http://127.0.0.1:8010"

let failures = 0
const check = (condition, label, detail) => {
  if (condition) {
    console.log(`PASS  ${label}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${label}${detail === undefined ? "" : ` :: ${detail}`}`)
}

const call = async (url, options = {}) => {
  const headers = { accept: "application/json" }
  if (options.token !== undefined) headers["authorization"] = `Bearer ${options.token}`
  let body
  if (options.body !== undefined) {
    headers["content-type"] = "application/json"
    body = JSON.stringify(options.body)
  }
  const response = await fetch(url, { method: options.method ?? "GET", headers, body })
  const text = await response.text()
  let json
  try {
    json = text.length === 0 ? undefined : JSON.parse(text)
  } catch {
    json = undefined
  }
  return { status: response.status, text, json }
}

const login = (base, path, username, password) =>
  call(`${base}${path}`, { method: "POST", body: { username, password } })

const ready = await call(`${api}/health/ready`)
check(ready.status === 200 && ready.json?.status === "ready" && ready.json?.database === true, "API /health/ready 200 ready", ready.text)
for (const [label, url] of [
  ["operator", `${operator}/`],
  ["tenant", `${tenant}/`],
  ["storefront", `${storefront}/`],
  ["storefront /api/health/ready", `${storefront}/api/health/ready`]
]) {
  const result = await call(url)
  check(result.status === 200, `GET ${label} 200`, `${result.status} ${result.text?.slice(0, 120)}`)
}

const admin = await login(operator, "/api/auth/login", "admin@fox.dev", "Abcd1234")
check(admin.status === 200, "operator /api/auth/login admin@fox.dev 200", `${admin.status} ${admin.text}`)
if (admin.status === 200) {
  check(admin.json.actor.userId === "platform-admin-user" && admin.json.actor.email === "admin@fox.dev", "admin actor platform-admin-user/admin@fox.dev", JSON.stringify(admin.json.actor))
  check(JSON.stringify(admin.json.actor.roles) === '["platform_admin"]' && admin.json.tenant.id === "platform", "admin roles platform_admin tenant platform", JSON.stringify(admin.json.actor.roles))
  console.log(`INFO  admin login -> actor=${admin.json.actor.userId}/${admin.json.actor.email} roles=${admin.json.actor.roles.join(",")} tenant=${admin.json.tenant.id}`)
}
const adminMe = await call(`${operator}/api/auth/me`, { token: admin.json?.token })
check(adminMe.status === 200 && adminMe.json?.email === "admin@fox.dev", "operator /api/auth/me 200 admin@fox.dev", `${adminMe.status} ${adminMe.text}`)

const oldAdmin = await login(operator, "/api/auth/login", "platform-admin@foxmall.test", "platform-admin-pass")
check(oldAdmin.status === 401, "old platform-admin@foxmall.test rejected 401", `got ${oldAdmin.status}`)

const supportOld = await login(operator, "/api/auth/login", "platform-support@foxmall.test", "platform-support-pass")
check(supportOld.status === 401, "support old password rejected 401", `got ${supportOld.status}`)
const support = await login(operator, "/api/auth/login", "platform-support@foxmall.test", "Abcd1234")
check(support.status === 200 && support.json?.actor?.userId === "platform-support-user", "support platform-support@foxmall.test / Abcd1234 200", `${support.status} ${support.text}`)

const customer = await login(storefront, "/api/storefront/auth/login", "13800000000", "Abcd1234")
check(customer.status === 200, "storefront /api/storefront/auth/login 13800000000 200", `${customer.status} ${customer.text}`)
if (customer.status === 200) {
  check(customer.json.actor.userId === "test-customer-user" && JSON.stringify(customer.json.actor.roles) === '["customer"]' && customer.json.tenant.id === "platform", "customer test-customer-user customer platform", JSON.stringify(customer.json.actor))
  console.log(`INFO  customer login -> actor=${customer.json.actor.userId}/${customer.json.actor.email} roles=${customer.json.actor.roles.join(",")} tenant=${customer.json.tenant.id}`)
}
const customerAddresses = await call(`${storefront}/api/storefront/addresses`, { token: customer.json?.token })
check(customerAddresses.status === 200, "storefront /api/storefront/addresses 200", `${customerAddresses.status}`)
const customerCart = await call(`${storefront}/api/storefront/cart`, { token: customer.json?.token })
check(customerCart.status === 200, "storefront /api/storefront/cart 200", `${customerCart.status}`)
const customerOrders = await call(`${storefront}/api/storefront/orders`, { token: customer.json?.token })
check(customerOrders.status === 200, "storefront /api/storefront/orders 200", `${customerOrders.status}`)

const merchant = await login(tenant, "/api/auth/login", "13900000000", "Abcd1234")
check(merchant.status === 200, "tenant /api/auth/login 13900000000 200", `${merchant.status} ${merchant.text}`)
if (merchant.status === 200) {
  check(merchant.json.actor.userId === "test-merchant-admin-user" && JSON.stringify(merchant.json.actor.roles) === '["merchant_admin"]' && merchant.json.tenant.id === "tenant-test-merchant" && merchant.json.tenant.slug === "test-merchant", "merchant test-merchant-admin-user merchant_admin test-merchant", JSON.stringify(merchant.json.actor))
  console.log(`INFO  merchant login -> actor=${merchant.json.actor.userId}/${merchant.json.actor.email} roles=${merchant.json.actor.roles.join(",")} tenant=${merchant.json.tenant.id}/${merchant.json.tenant.slug}`)
}
for (const path of ["/api/merchant/products", "/api/merchant/orders", "/api/merchant/shop-profile", "/api/merchant/finance/balance"]) {
  const result = await call(`${tenant}${path}`, { token: merchant.json?.token })
  check(result.status === 200, `tenant GET ${path} 200`, `${result.status} ${result.text?.slice(0, 160)}`)
}

console.log(`SUMMARY failures=${failures}`)
process.exit(failures === 0 ? 0 : 1)
