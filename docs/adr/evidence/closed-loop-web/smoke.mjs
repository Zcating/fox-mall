import { chromium, expect as baseExpect } from "@playwright/test"
import { mkdir } from "node:fs/promises"
import path from "node:path"

const expect = baseExpect.configure({ timeout: 15000 })

const API = "http://127.0.0.1:8010"
const STORE = "http://localhost:8013"
const TENANT = "http://localhost:8012"
const OPERATOR = "http://localhost:8011"
const OUT = path.resolve("docs/adr/evidence/closed-loop-web")
const short = Math.random().toString(36).slice(2, 7)
const password = "customer-pass-123"

const log = (...args) => console.log("[w5-smoke]", ...args)

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const waitFor = async (fn, label, timeoutMs = 20000) => {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const value = await fn()
    if (value !== undefined && value !== null && value !== false) return value
    await sleep(150)
  }
  throw new Error(`timeout waiting for ${label}`)
}

const api = async (method, pathname, options = {}) => {
  const headers = {}
  if (options.token) headers.authorization = `Bearer ${options.token}`
  if (options.body !== undefined) headers["content-type"] = "application/json"
  const res = await fetch(API + pathname, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  })
  const text = await res.text()
  let data
  try {
    data = text.length === 0 ? undefined : JSON.parse(text)
  } catch {
    data = text
  }
  if (!res.ok) {
    throw new Error(`${method} ${pathname} -> ${res.status} ${String(text).slice(0, 400)}`)
  }
  return data
}

const main = async () => {
  await mkdir(OUT, { recursive: true })
  log("phase 1: API fixture setup")

  const platformLogin = await api("POST", "/auth/login", {
    body: { username: "platform-admin@foxmall.test", password: "platform-admin-pass" }
  })
  const platformToken = platformLogin.token

  const ensureRoot = async (slug, name, sort) => {
    const flat = (await api("GET", "/platform/categories", { token: platformToken })).categories
    const existing = flat.find((category) => category.slug === slug)
    if (existing) return existing
    return api("POST", "/platform/categories", {
      token: platformToken,
      body: { parentId: null, slug, name, sort, active: true }
    })
  }
  const ensureChild = async (parentId, slug, name, sort) => {
    const flat = (await api("GET", "/platform/categories", { token: platformToken })).categories
    const existing = flat.find((category) => category.slug === slug)
    if (existing) return existing
    return api("POST", "/platform/categories", {
      token: platformToken,
      body: { parentId, slug, name, sort, active: true }
    })
  }

  const catHome = await ensureRoot("home-living", "家居生活", 2)
  const catFragrance = await ensureChild(catHome.id, "home-fragrance", "香氛蜡烛", 1)
  const catKitchen = await ensureChild(catHome.id, "home-kitchen", "厨房餐具", 2)
  const catStorage = await ensureChild(catHome.id, "home-storage", "收纳整理", 3)
  const catTea = await ensureRoot("food-tea", "食品茶饮", 3)
  const catSnacks = await ensureChild(catTea.id, "tea-snacks", "茶饮冲调", 1)
  const catFashion = await ensureRoot("fashion", "服饰鞋包", 4)
  const catWinter = await ensureChild(catFashion.id, "winter-wear", "冬季外套", 1)

  const applyMerchant = async (label, companyName, slug, adminName) => {
    const adminEmail = `${label}-${short}@w5.test`
    const adminPassword = "merchant-pass-123"
    const application = await api("POST", "/onboarding/applications", {
      body: {
        companyName,
        slug,
        adminEmail,
        adminName,
        adminPassword,
        qualification: { licenseNo: `LIC-${label.toUpperCase()}-${short}`, licenseType: "business", expiresAtMs: null },
        idempotencyKey: `w5-apply-${slug}`
      }
    })
    const approved = await api("POST", `/platform/onboarding/applications/${application.id}/approve`, {
      token: platformToken,
      body: { note: "W5 冒烟审核通过" }
    })
    const login = await api("POST", "/auth/login", { body: { username: adminEmail, password: adminPassword } })
    return { tenantId: approved.tenant.id, slug, adminEmail, adminPassword, token: login.token, adminName }
  }

  const merchantA = await applyMerchant("xinghe", "星河优选贸易有限公司", `xinghe-${short}`, "星河管理员")
  const merchantB = await applyMerchant("shanye", "山野风物商贸有限公司", `shanye-${short}`, "山野管理员")

  const warehouseA = await api("POST", "/merchant/warehouses", {
    token: merchantA.token,
    body: { code: `WH-A-${short}`, name: "杭州中心仓" }
  })
  const warehouseB = await api("POST", "/merchant/warehouses", {
    token: merchantB.token,
    body: { code: `WH-B-${short}`, name: "云南产地仓" }
  })

  const createApprovedProduct = async (merchant, warehouseId, input) => {
    const product = await api("POST", "/merchant/products", {
      token: merchant.token,
      body: { title: input.title, description: input.description, categoryId: input.categoryId, idempotencyKey: `w5-prod-${input.code}` }
    })
    let latest = product
    for (const sku of input.skus) {
      latest = await api("POST", `/merchant/products/${product.id}/skus`, {
        token: merchant.token,
        body: { code: `${input.code}-${sku.name}`, name: sku.name, priceCents: sku.priceCents, currency: "CNY" }
      })
    }
    await api("POST", `/merchant/products/${product.id}/submit`, { token: merchant.token })
    await api("POST", `/platform/products/${product.id}/review`, {
      token: platformToken,
      body: { decision: "approved", note: "W5 冒烟通过" }
    })
    const skus = latest.skus
    for (const sku of skus) {
      await api("POST", "/merchant/inventory/receive", {
        token: merchant.token,
        body: { skuId: sku.id, warehouseId, quantity: input.stock, idempotencyKey: `w5-recv-${sku.id}` }
      })
    }
    return { id: product.id, title: input.title, skus }
  }

  const productA1 = await createApprovedProduct(merchantA, warehouseA.id, {
    code: `A1-${short}`,
    title: "静谧香薰礼盒",
    description: "雪松与白茶香调，含 120ml 香薰瓶与替换芯，治愈系居家香氛礼盒。",
    categoryId: catFragrance.id,
    stock: 50,
    skus: [
      { name: "120ml 单瓶装", priceCents: 12900 },
      { name: "200ml 礼盒装", priceCents: 19900 }
    ]
  })
  const productA2 = await createApprovedProduct(merchantA, warehouseA.id, {
    code: `A2-${short}`,
    title: "手冲咖啡壶套装",
    description: "高硼硅玻璃分享壶与陶瓷滤杯组合，细口壶嘴控流稳定，居家手冲入门之选。",
    categoryId: catKitchen.id,
    stock: 40,
    skus: [{ name: "玻璃分享壶套装", priceCents: 26800 }]
  })
  const productA3 = await createApprovedProduct(merchantA, warehouseA.id, {
    code: `A3-${short}`,
    title: "原木桌面收纳盒",
    description: "白蜡木手工打磨，分区收纳文具与数码配件，让桌面回归清爽秩序。",
    categoryId: catStorage.id,
    stock: 60,
    skus: [{ name: "胡桃木色·三格", priceCents: 5900 }]
  })
  const productA4 = await createApprovedProduct(merchantA, warehouseA.id, {
    code: `A4-${short}`,
    title: "羊绒混纺围巾",
    description: "燕麦色羊绒混纺，柔软亲肤，冬日通勤与出街的百搭单品。",
    categoryId: catWinter.id,
    stock: 30,
    skus: [{ name: "燕麦色·均码", priceCents: 15900 }]
  })
  const productB1 = await createApprovedProduct(merchantB, warehouseB.id, {
    code: `B1-${short}`,
    title: "有机冷萃茶包礼盒",
    description: "云南高山茶园有机茶坯，冷水浸泡 8 小时即可饮用，清爽回甘。",
    categoryId: catSnacks.id,
    stock: 80,
    skus: [{ name: "冷萃茶包 12 袋装", priceCents: 3900 }]
  })
  const productB2 = await createApprovedProduct(merchantB, warehouseB.id, {
    code: `B2-${short}`,
    title: "山野蜂蜜柚子茶",
    description: "高山蜜柚与百花蜂蜜慢火熬制，温水冲调即可，果香浓郁。",
    categoryId: catSnacks.id,
    stock: 80,
    skus: [{ name: "380g 玻璃罐装", priceCents: 4900 }]
  })

  await api("PUT", "/merchant/shop-profile", {
    token: merchantA.token,
    body: { displayName: "星河优选旗舰店", logoUrl: null, announcement: "每晚 8 点直播好物；满 99 包邮，7 天无理由退换。" }
  })
  await api("PUT", "/merchant/shop-profile", {
    token: merchantB.token,
    body: { displayName: "山野杂货铺", logoUrl: null, announcement: "山野风物，产地直发；下单后 48 小时内发货。" }
  })

  const now = Date.now()
  const windowStart = now - 86400000
  const windowEnd = now + 30 * 86400000
  const bannerList = (await api("GET", "/platform/banners", { token: platformToken })).banners
  const ensureBanner = async (body) => {
    const existing = bannerList.find((banner) => banner.title === body.title)
    if (existing) return existing
    return api("POST", "/platform/banners", {
      token: platformToken,
      body: { linkTarget: null, startAtMs: windowStart, endAtMs: windowEnd, active: true, ...body }
    })
  }
  await ensureBanner({
    title: "冬日焕新季 · 把温暖带回家",
    imageUrl: `${STORE}/banners/banner-winter.svg`,
    linkType: "category",
    linkTarget: "home-fragrance",
    sort: 1
  })
  await ensureBanner({
    title: "山野风物 · 产地直发",
    imageUrl: `${STORE}/banners/banner-hills.svg`,
    linkType: "shop",
    linkTarget: merchantB.slug,
    sort: 2
  })
  await ensureBanner({
    title: "慢生活提案 · 给日常一点仪式感",
    imageUrl: `${STORE}/banners/banner-home.svg`,
    linkType: "product",
    linkTarget: productA2.id,
    sort: 3
  })

  const slots = (await api("GET", "/platform/recommendation-slots", { token: platformToken })).slots
  const existingSlot = slots.find((entry) => entry.slot.key === "home-picks")
  if (!existingSlot) {
    await api("POST", "/platform/recommendation-slots", {
      token: platformToken,
      body: {
        key: "home-picks",
        title: "为你精选",
        sort: 1,
        active: true,
        productIds: [productA1.id, productA4.id, productA2.id, productB1.id]
      }
    })
  }

  const activities = (await api("GET", "/platform/activity-sections", { token: platformToken })).sections
  const existingActivity = activities.find((entry) => entry.section.title === "冬日暖意生活节")
  const activity =
    existingActivity ??
    (await api("POST", "/platform/activity-sections", {
      token: platformToken,
      body: {
        title: "冬日暖意生活节",
        tag: "限时活动",
        description: "精选香氛、手冲咖啡与山野茶饮，把温暖带回家。",
        sort: 1,
        active: true,
        startAtMs: windowStart,
        endAtMs: windowEnd,
        productIds: [productA1.id, productA2.id, productA4.id, productB1.id, productB2.id]
      }
    }))

  const registerCustomer = async (email, name) => {
    const actor = await api("POST", "/storefront/auth/register", { body: { email, name, password } })
    const login = await api("POST", "/storefront/auth/login", { body: { username: email, password } })
    return { token: login.token, userId: actor.userId, email, password, name }
  }
  const addCart = (customer, skuId, qty = 1) =>
    api("POST", "/storefront/cart/items", { token: customer.token, body: { skuId, qty } })
  const checkout = (customer, addressId, coupons) =>
    api("POST", "/storefront/checkout", {
      token: customer.token,
      body: {
        idempotencyKey: `w5-chk-${short}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        addressId,
        coupons
      }
    })
  const getOrder = (customer, tenantId, orderId) =>
    api("GET", `/storefront/orders/${tenantId}/${orderId}`, { token: customer.token })
  const payOrder = (customer, tenantId, orderId, confirm = true) => {
    const run = async () => {
      const payment = await api("POST", `/storefront/orders/${tenantId}/${orderId}/pay`, {
        token: customer.token,
        body: { idempotencyKey: `w5-pay-${orderId}-${Date.now()}` }
      })
      if (!confirm) return payment
      await api("POST", `/storefront/orders/${tenantId}/${orderId}/payments/${payment.id}/confirm`, {
        token: customer.token
      })
      await waitFor(async () => {
        const view = await getOrder(customer, tenantId, orderId)
        return view.order.status === "fulfilling" ? view : undefined
      }, `order ${orderId} fulfilling`)
      return payment
    }
    return run()
  }
  const deliver = (merchant, orderId, carrier, trackingNo) =>
    api("POST", `/merchant/orders/${orderId}/deliver`, {
      token: merchant.token,
      body: { carrier, trackingNo }
    })
  const confirmReceipt = (customer, tenantId, orderId) =>
    api("POST", `/storefront/orders/${tenantId}/${orderId}/confirm-receipt`, { token: customer.token })
  const requestRefund = (customer, tenantId, orderId, amountCents, reason) =>
    api("POST", `/storefront/orders/${tenantId}/${orderId}/refund-requests`, {
      token: customer.token,
      body: { amountCents, reason, idempotencyKey: `w5-rf-${orderId}-${Date.now()}` }
    })
  const reviewItem = (customer, tenantId, orderId, itemId, rating, content) =>
    api("POST", `/storefront/orders/${tenantId}/${orderId}/items/${itemId}/review`, {
      token: customer.token,
      body: { rating, content }
    })

  const customer1 = await registerCustomer(`linxi-${short}@w5.test`, "林溪")
  const address1 = await api("POST", "/storefront/addresses", {
    token: customer1.token,
    body: {
      recipientName: "林溪",
      phone: "13800001234",
      province: "浙江省",
      city: "杭州市",
      district: "西湖区",
      detail: "文三路 478 号华星时代广场 A 座 1201 室",
      isDefault: true
    }
  })
  await api("POST", "/storefront/addresses", {
    token: customer1.token,
    body: {
      recipientName: "林溪（公司）",
      phone: "13800005678",
      province: "上海市",
      city: "上海市",
      district: "浦东新区",
      detail: "世纪大道 100 号环球金融中心 28 层",
      isDefault: false
    }
  })
  await api("POST", "/storefront/favorites", { token: customer1.token, body: { productId: productA1.id } })
  await api("POST", "/storefront/favorites", { token: customer1.token, body: { productId: productA2.id } })
  await api("POST", "/storefront/favorites", { token: customer1.token, body: { productId: productA4.id } })
  await api("POST", "/storefront/favorites", { token: customer1.token, body: { productId: productB1.id } })

  await addCart(customer1, productA1.skus[0].id, 1)
  await addCart(customer1, productA2.skus[0].id, 1)
  await addCart(customer1, productB1.skus[0].id, 1)

  const checkout1 = await checkout(customer1, address1.id, [{ tenantId: merchantA.tenantId, code: "WELCOME" }])
  const orderA = checkout1.orders.find((entry) => entry.order.tenantId === merchantA.tenantId).order
  const orderB1 = checkout1.orders.find((entry) => entry.order.tenantId === merchantB.tenantId).order
  log("checkout1 orders", orderA.orderNo, orderB1.orderNo)

  await payOrder(customer1, merchantA.tenantId, orderA.id)
  const viewA = await getOrder(customer1, merchantA.tenantId, orderA.id)
  await deliver(merchantA, orderA.id, "顺丰速运", `SF${short}001`)
  await confirmReceipt(customer1, merchantA.tenantId, orderA.id)
  const reviewSkuIds = new Map(viewA.items.map((item) => [item.skuId, item.id]))
  const itemFragrance = reviewSkuIds.get(productA1.skus[0].id) ?? viewA.items[0].id
  const itemCoffee = reviewSkuIds.get(productA2.skus[0].id) ?? viewA.items[1].id
  await reviewItem(customer1, merchantA.tenantId, orderA.id, itemFragrance, 5, "香薰味道很干净，包装精致，送人自用都合适。")
  await reviewItem(customer1, merchantA.tenantId, orderA.id, itemCoffee, 4, "壶身通透，手冲水流稳定，就是滤纸要另外准备。")
  await requestRefund(customer1, merchantA.tenantId, orderA.id, 1500, "礼盒外包装有轻微压痕，申请部分退款作为补偿。")

  await payOrder(customer1, merchantB.tenantId, orderB1.id)
  const refundB1 = await requestRefund(customer1, merchantB.tenantId, orderB1.id, 3900, "下单后发现买错了口味，申请全额退款。")
  await api("POST", `/merchant/refund-requests/${refundB1.id}/reject`, {
    token: merchantB.token,
    body: { note: "包裹已打包准备出库，请签收后再申请售后。" }
  })
  await deliver(merchantB, orderB1.id, "中通快递", `ZTO${short}002`)

  await addCart(customer1, productB2.skus[0].id, 2)
  const checkoutB2 = await checkout(customer1, address1.id, [{ tenantId: merchantB.tenantId, code: "WELCOME" }])
  const orderB2 = checkoutB2.orders[0].order
  await payOrder(customer1, merchantB.tenantId, orderB2.id)
  await deliver(merchantB, orderB2.id, "京东物流", `JDVA${short}003`)
  await confirmReceipt(customer1, merchantB.tenantId, orderB2.id)
  const refundB2 = await requestRefund(customer1, merchantB.tenantId, orderB2.id, 9300, "收到后尺寸不合适，申请全额退款。")
  await api("POST", `/merchant/refund-requests/${refundB2.id}/approve`, {
    token: merchantB.token,
    body: { note: "已与客户确认，同意全额退款。" }
  })
  log("B2 order refunded", orderB2.orderNo)

  await addCart(customer1, productA3.skus[0].id, 1)
  const checkoutC = await checkout(customer1, address1.id, [{ tenantId: merchantA.tenantId, code: "WELCOME" }])
  const orderC = checkoutC.orders[0].order
  const paymentC = await payOrder(customer1, merchantA.tenantId, orderC.id, false)
  log("pending payment order", orderC.orderNo, paymentC.id)

  await addCart(customer1, productA1.skus[0].id, 1)
  await addCart(customer1, productA4.skus[0].id, 1)
  await addCart(customer1, productB2.skus[0].id, 1)

  const fixture = {
    short,
    merchants: {
      a: { tenantId: merchantA.tenantId, slug: merchantA.slug, email: merchantA.adminEmail, password: merchantA.adminPassword, companyName: "星河优选贸易有限公司" },
      b: { tenantId: merchantB.tenantId, slug: merchantB.slug, email: merchantB.adminEmail, password: merchantB.adminPassword, companyName: "山野风物商贸有限公司" }
    },
    products: {
      a1: productA1.id,
      a2: productA2.id,
      a3: productA3.id,
      a4: productA4.id,
      b1: productB1.id,
      b2: productB2.id,
      a3Sku: productA3.skus[0].id,
      a3Title: productA3.title
    },
    activityId: activity.section.id,
    customer1: { email: customer1.email, password: customer1.password },
    orders: {
      a1: { tenantId: merchantA.tenantId, orderId: orderA.id, orderNo: orderA.orderNo },
      b1: { tenantId: merchantB.tenantId, orderId: orderB1.id, orderNo: orderB1.orderNo },
      b2: { tenantId: merchantB.tenantId, orderId: orderB2.id, orderNo: orderB2.orderNo },
      pending: { tenantId: merchantA.tenantId, orderId: orderC.id, orderNo: orderC.orderNo, paymentId: paymentC.id }
    }
  }

  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env["SMOKE_CHROMIUM_EXECUTABLE"] ??
      path.join(
        process.env["LOCALAPPDATA"] ?? "",
        "ms-playwright",
        "chromium-1208",
        "chrome-win64",
        "chrome.exe"
      )
  })
  const shot = async (page, name, fullPage = true) => {
    if (fullPage) await page.evaluate(() => window.scrollTo(0, 0))
    await sleep(350)
    await page.screenshot({ path: path.join(OUT, name), fullPage })
    log("screenshot", name)
  }
  const loginUi = async (page, base, email, pass) => {
    await page.goto(`${base}/login`)
    await page.getByTestId("login-username-input").fill(email)
    await page.getByTestId("login-password-input").fill(pass)
    await page.getByTestId("login-submit-button").click()
  }

  try {
    log("phase 2: operator UI (categories, content, merchants)")
    const operatorContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" })
    const operatorPage = await operatorContext.newPage()
    await loginUi(operatorPage, OPERATOR, "platform-admin@foxmall.test", "platform-admin-pass")
    await operatorPage.waitForURL((url) => url.pathname === "/onboarding")
    await operatorPage.goto(`${OPERATOR}/categories`)
    await expect(operatorPage.getByTestId("categories-page")).toBeVisible()
    await expect(operatorPage.getByTestId("category-row").first()).toBeVisible()
    await operatorPage.getByTestId("category-add-root-button").click()
    await operatorPage.getByTestId("category-name-input").fill("数码配件")
    await operatorPage.getByTestId("category-slug-input").fill("digital-acc")
    await operatorPage.getByTestId("category-sort-input").fill("5")
    await operatorPage.getByTestId("category-save-button").click()
    await expect(operatorPage.getByTestId("category-row").filter({ hasText: "数码配件" })).toBeVisible()
    const newRootRow = operatorPage.getByTestId("category-row").filter({ hasText: "数码配件" })
    await newRootRow.getByTestId("category-add-child-button").click()
    await operatorPage.getByTestId("category-name-input").fill("充电设备")
    await operatorPage.getByTestId("category-slug-input").fill("chargers")
    await operatorPage.getByTestId("category-save-button").click()
    await expect(operatorPage.getByTestId("category-row").filter({ hasText: "充电设备" })).toBeVisible()
    await operatorPage.getByTestId("category-add-root-button").click()
    await operatorPage.getByTestId("category-name-input").fill("重复类目")
    await operatorPage.getByTestId("category-slug-input").fill("digital-acc")
    await operatorPage.getByTestId("category-save-button").click()
    await expect(operatorPage.getByTestId("category-error")).toBeVisible()
    await shot(operatorPage, "operator-01b-category-validation-error.png", false)
    await operatorPage.keyboard.press("Escape")
    await expect(operatorPage.getByRole("dialog")).toBeHidden()
    await shot(operatorPage, "operator-01-categories.png")

    await operatorPage.goto(`${OPERATOR}/content`)
    await expect(operatorPage.getByTestId("content-page")).toBeVisible()
    await expect(operatorPage.getByTestId("banner-row").first()).toBeVisible()
    await shot(operatorPage, "operator-02-content-banners.png")
    await operatorPage.getByTestId("banner-add-button").click()
    await operatorPage.getByTestId("banner-title-input").fill("新客专享 · 首单立减")
    await operatorPage.getByTestId("banner-image-input").fill("/banners/banner-home.svg")
    await operatorPage.getByTestId("banner-link-type-select").selectOption("search")
    await operatorPage.getByTestId("banner-link-target-input").fill("茶")
    await operatorPage.getByTestId("banner-sort-input").fill("4")
    await operatorPage.getByTestId("banner-save-button").click()
    await expect(operatorPage.getByTestId("banner-row").filter({ hasText: "新客专享" })).toBeVisible()
    await shot(operatorPage, "operator-02b-content-banner-created.png")
    await operatorPage.getByTestId("content-tab-recommendations").click()
    await expect(operatorPage.getByTestId("recommendation-row").first()).toBeVisible()
    await shot(operatorPage, "operator-03-content-recommendations.png")
    await operatorPage.getByTestId("content-tab-activities").click()
    await expect(operatorPage.getByTestId("activity-row").first()).toBeVisible()
    await shot(operatorPage, "operator-04-content-activities.png")

    await operatorPage.goto(`${OPERATOR}/merchants`)
    await expect(operatorPage.getByTestId("merchant-row").first()).toBeVisible()
    await shot(operatorPage, "operator-05-merchants-shop-profile.png")

    log("phase 2: storefront screenshots with fixture customer")
    const anonContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" })
    const anonPage = await anonContext.newPage()
    await anonPage.goto(`${STORE}/login`)
    await expect(anonPage.getByTestId("login-title")).toBeVisible()
    await shot(anonPage, "storefront-07-login.png")
    await anonPage.goto(`${STORE}/register`)
    await expect(anonPage.getByTestId("register-submit-button")).toBeVisible()
    await shot(anonPage, "storefront-08-register.png")
    await anonContext.close()

    const shopperContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" })
    const shopperPage = await shopperContext.newPage()
    await loginUi(shopperPage, STORE, customer1.email, customer1.password)
    await shopperPage.waitForURL((url) => url.pathname === "/")
    await expect(shopperPage.getByTestId("storefront-user-name")).toContainText("林溪")
    await expect(shopperPage.getByTestId("banner-carousel")).toBeVisible()
    await expect(shopperPage.getByTestId("home-recommendations")).toBeVisible()
    await shot(shopperPage, "storefront-01-home.png")

    await shopperPage.goto(`${STORE}/products`)
    await expect(shopperPage.getByTestId("products-grid")).toBeVisible()
    await expect(shopperPage.getByTestId("product-card").first()).toBeVisible()
    await shot(shopperPage, "storefront-02-products.png")
    await shopperPage.getByTestId("products-category-select").selectOption("home-fragrance")
    await shopperPage.getByTestId("products-apply-filters").click()
    await expect(shopperPage).toHaveURL(/category=/)
    await expect(shopperPage.getByTestId("products-grid")).toContainText("静谧香薰礼盒")
    await shot(shopperPage, "storefront-02b-products-filtered.png")

    await shopperPage.goto(`${STORE}/products/${productA1.id}`)
    await expect(shopperPage.getByTestId("product-detail-title")).toContainText("静谧香薰礼盒")
    await expect(shopperPage.getByTestId("product-reviews")).toContainText("香薰味道很干净")
    await shot(shopperPage, "storefront-03-product-detail.png")

    await shopperPage.goto(`${STORE}/shops`)
    await expect(shopperPage.getByTestId("shop-card").first()).toBeVisible()
    await shot(shopperPage, "storefront-04-shops.png")
    await shopperPage.goto(`${STORE}/shops/${merchantA.slug}`)
    await expect(shopperPage.getByTestId("shop-detail-page")).toContainText("星河优选旗舰店")
    await expect(shopperPage.getByTestId("shop-products")).toBeVisible()
    await shot(shopperPage, "storefront-05-shop-detail.png")
    await shopperPage.goto(`${STORE}/activities/${activity.section.id}`)
    await expect(shopperPage.getByTestId("activity-detail-page")).toContainText("冬日暖意生活节")
    await expect(shopperPage.getByTestId("activity-products")).toBeVisible()
    await shot(shopperPage, "storefront-06-activity.png")

    await shopperPage.goto(`${STORE}/cart`)
    await expect(shopperPage.getByTestId("cart-group").first()).toBeVisible()
    await shopperPage.locator('[data-testid="cart-coupon-option"][data-code="WELCOME"]:not([disabled])').first().click()
    await shot(shopperPage, "storefront-09-cart.png")
    await shopperPage.getByTestId("cart-checkout-button").click()
    await shopperPage.waitForURL((url) => url.pathname === "/checkout")
    await expect(shopperPage.getByTestId("checkout-address-option").first()).toBeVisible()
    await expect(shopperPage.getByTestId("checkout-group").first()).toBeVisible()
    await shopperPage.locator('[data-testid="checkout-coupon-option"][data-code="WELCOME"]:not([disabled])').first().click()
    await shot(shopperPage, "storefront-10-checkout.png")

    await shopperPage.goto(`${STORE}/favorites`)
    await expect(shopperPage.getByTestId("favorite-item").first()).toBeVisible()
    await shot(shopperPage, "storefront-16-favorites.png")
    await shopperPage.goto(`${STORE}/addresses`)
    await expect(shopperPage.getByTestId("address-card")).toHaveCount(2)
    await shot(shopperPage, "storefront-17-addresses.png")

    await shopperPage.goto(`${STORE}/orders`)
    await expect(shopperPage.getByTestId("order-row").first()).toBeVisible()
    await shot(shopperPage, "storefront-12-orders.png")

    await shopperPage.goto(`${STORE}/orders/${merchantA.tenantId}/${orderA.id}`)
    await expect(shopperPage.getByTestId("order-detail-status")).toContainText("已完成")
    await expect(shopperPage.getByTestId("order-shipment-carrier")).toContainText("顺丰速运")
    await shot(shopperPage, "storefront-13-order-detail-completed.png")
    await shopperPage.goto(`${STORE}/orders/${merchantB.tenantId}/${orderB1.id}`)
    await expect(shopperPage.getByTestId("order-detail-status")).toContainText("已发货")
    await shot(shopperPage, "storefront-14-order-detail-shipped.png")
    await shopperPage.goto(`${STORE}/orders/${merchantB.tenantId}/${orderB2.id}`)
    await expect(shopperPage.getByTestId("order-detail-status")).toContainText("已退款")
    await shot(shopperPage, "storefront-15-order-detail-refunded.png")

    await shopperPage.goto(`${STORE}/pay/${merchantA.tenantId}/${orderC.id}/${paymentC.id}`)
    await expect(shopperPage.getByTestId("cashier-page")).toBeVisible()
    await expect(shopperPage.getByTestId("cashier-amount")).toBeVisible()
    await shot(shopperPage, "storefront-11-cashier.png", false)
    await shopperPage.getByTestId("cashier-confirm-button").click()
    await expect(shopperPage.getByTestId("cashier-success")).toBeVisible()
    await shot(shopperPage, "storefront-11b-cashier-success.png", false)
    await shopperPage.getByRole("link", { name: "查看订单" }).first().click()
    await shopperPage.waitForURL(/\/orders\/.+\/.+/)
    await expect(shopperPage.getByTestId("order-detail-status")).toContainText("待发货")
    await shot(shopperPage, "storefront-11c-order-detail-fulfilling.png")

    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "zh-CN" })
    const mobilePage = await mobileContext.newPage()
    await mobilePage.goto(`${STORE}/`)
    await expect(mobilePage.getByTestId("home-page")).toBeVisible()
    await shot(mobilePage, "storefront-01b-home-mobile.png")
    await mobileContext.close()
    await shopperContext.close()

    log("phase 3: customer UI end-to-end (register -> checkout -> cashier -> receipt -> review -> refund)")
    const customerUiContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" })
    const customerPage = await customerUiContext.newPage()
    const uiEmail = `suwan-${short}@w5.test`
    await customerPage.goto(`${STORE}/register`)
    await customerPage.getByTestId("register-email-input").fill(uiEmail)
    await customerPage.getByTestId("register-name-input").fill("苏晚")
    await customerPage.getByTestId("register-password-input").fill(password)
    await customerPage.getByTestId("register-submit-button").click()
    await customerPage.waitForURL((url) => url.pathname === "/")
    await expect(customerPage.getByTestId("storefront-user-name")).toContainText("苏晚")

    await customerPage.goto(`${STORE}/products`)
    await customerPage.getByTestId("products-search-input").fill("原木")
    await customerPage.getByTestId("products-search-submit").click()
    await expect(customerPage.getByTestId("products-grid")).toContainText("原木桌面收纳盒")
    await customerPage.getByTestId("product-card").filter({ hasText: "原木桌面收纳盒" }).click()
    await customerPage.waitForURL(/\/products\/.+/)
    await expect(customerPage.getByTestId("product-detail-title")).toContainText("原木桌面收纳盒")
    await customerPage.getByTestId("product-add-to-cart").click()
    await expect(customerPage.getByTestId("product-add-feedback")).toBeVisible()
    await customerPage.getByTestId("product-favorite-toggle").click()
    await expect(customerPage.getByTestId("product-favorite-feedback")).toBeVisible()

    await customerPage.goto(`${STORE}/cart`)
    await expect(customerPage.getByTestId("cart-group")).toHaveCount(1)
    await customerPage.locator('[data-testid="cart-coupon-option"][data-code="WELCOME"]:not([disabled])').first().click()
    await customerPage.getByTestId("cart-checkout-button").click()
    await customerPage.waitForURL((url) => url.pathname === "/checkout")
    await expect(customerPage.getByTestId("checkout-address-empty")).toBeVisible()
    await customerPage.getByTestId("checkout-add-address-button").click()
    await customerPage.getByTestId("address-recipient-input").fill("苏晚")
    await customerPage.getByTestId("address-phone-input").fill("13900007890")
    await customerPage.getByTestId("address-province-input").fill("江苏省")
    await customerPage.getByTestId("address-city-input").fill("南京市")
    await customerPage.getByTestId("address-district-input").fill("鼓楼区")
    await customerPage.getByTestId("address-detail-input").fill("中山北路 88 号 2 单元 501")
    await customerPage.getByTestId("address-submit-button").click()
    await expect(customerPage.getByTestId("checkout-address-option").first()).toBeVisible()
    await expect(customerPage.getByTestId("checkout-group").first()).toBeVisible()
    await customerPage.locator('[data-testid="checkout-coupon-option"][data-code="WELCOME"]:not([disabled])').first().click()
    await customerPage.getByTestId("checkout-submit-button").click()
    await expect(customerPage.getByTestId("checkout-success")).toBeVisible()
    await shot(customerPage, "storefront-18-checkout-success.png")
    await customerPage.getByTestId("checkout-pay-button").first().click()
    await customerPage.waitForURL(/\/pay\/.+\/.+\/.+/)
    await expect(customerPage.getByTestId("cashier-page")).toBeVisible()
    await customerPage.getByTestId("cashier-confirm-button").click()
    await expect(customerPage.getByTestId("cashier-success")).toBeVisible()
    await customerPage.getByRole("link", { name: "查看订单" }).first().click()
    await customerPage.waitForURL(/\/orders\/.+\/.+/)
    await expect(customerPage.getByTestId("order-detail-status")).toContainText("待发货")
    const uiOrderUrl = new URL(customerPage.url())
    const uiPathParts = uiOrderUrl.pathname.split("/").filter((part) => part.length > 0)
    const uiOrder = { tenantId: uiPathParts[1], orderId: uiPathParts[2] }
    const uiCustomerLogin = await api("POST", "/storefront/auth/login", {
      body: { username: uiEmail, password }
    })
    const uiOrderView = await api("GET", `/storefront/orders/${uiOrder.tenantId}/${uiOrder.orderId}`, {
      token: uiCustomerLogin.token
    })
    uiOrder.orderNo = uiOrderView.order.orderNo
    log("UI order created", uiOrder.orderNo)

    log("phase 3: merchant UI (product category/edit, deliver, refund decisions, profile)")
    const merchantContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" })
    const merchantPage = await merchantContext.newPage()
    await loginUi(merchantPage, TENANT, merchantA.adminEmail, merchantA.adminPassword)
    await merchantPage.waitForURL((url) => url.pathname === "/products")
    await expect(merchantPage.getByTestId("product-card").first()).toBeVisible()
    await shot(merchantPage, "tenant-01-products-category.png")
    await merchantPage.getByTestId("product-create-button").click()
    await merchantPage.getByTestId("product-title-input").fill("陶土无火香薰")
    await merchantPage.getByTestId("product-description-input").fill("手工陶土瓶身搭配藤条扩香，淡雅木质香调。")
    await merchantPage.getByTestId("product-parent-category-select").selectOption({ label: "家居生活" })
    await merchantPage.getByTestId("product-category-select").selectOption({ label: "香氛蜡烛" })
    await merchantPage.getByTestId("product-create-submit").click()
    const createdCard = merchantPage.getByTestId("product-card").filter({ hasText: "陶土无火香薰" })
    await expect(createdCard).toBeVisible()
    await createdCard.getByTestId("product-edit-button").click()
    await expect(merchantPage.getByTestId("edit-product-title-input")).toHaveValue("陶土无火香薰")
    await merchantPage.getByTestId("edit-product-title-input").fill("陶土无火香薰（限定）")
    await shot(merchantPage, "tenant-02-products-edit-dialog.png", false)
    await merchantPage.getByTestId("edit-product-submit").click()
    await expect(merchantPage.getByTestId("product-card").filter({ hasText: "陶土无火香薰（限定）" })).toBeVisible()

    await merchantPage.goto(`${TENANT}/orders`)
    await expect(merchantPage.getByTestId("order-row").first()).toBeVisible()
    const uiOrderRow = merchantPage.getByTestId("order-row").filter({ hasText: uiOrder.orderNo })
    await uiOrderRow.getByTestId("order-detail-link").click()
    await merchantPage.waitForURL(/\/orders\/.+/)
    await expect(merchantPage.getByTestId("order-detail-status")).toContainText("待发货")
    await merchantPage.getByTestId("order-deliver-carrier-input").fill("顺丰速运")
    await merchantPage.getByTestId("order-deliver-tracking-input").fill(`SF${short}UI1`)
    await merchantPage.getByTestId("order-deliver-button").click()
    await expect(merchantPage.getByTestId("order-detail-status")).toContainText("已发货")
    await shot(merchantPage, "tenant-03-order-detail-shipped.png")

    await merchantPage.goto(`${TENANT}/refund-requests`)
    await expect(merchantPage.getByTestId("refund-request-row").first()).toBeVisible()
    await shot(merchantPage, "tenant-04-refund-requests.png")
    const pendingFixtureRow = merchantPage.getByTestId("refund-request-row").filter({ hasText: "礼盒外包装有轻微压痕" })
    await pendingFixtureRow.getByTestId("refund-reject-button").click()
    await merchantPage.getByTestId("refund-decision-note-input").fill("已核实为物流运输造成，补偿金额请调整为 500 元后重新申请。")
    await merchantPage.getByTestId("refund-decision-submit").click()
    await expect(pendingFixtureRow).toContainText("已拒绝")

    await merchantPage.goto(`${TENANT}/shop-profile`)
    await expect(merchantPage.getByTestId("shop-profile-page")).toBeVisible()
    await merchantPage.getByTestId("shop-profile-announcement-input").fill("每晚 8 点直播好物；满 99 包邮，7 天无理由退换；客服在线 9:00–22:00。")
    await merchantPage.getByTestId("shop-profile-submit").click()
    await expect(merchantPage.getByTestId("shop-profile-success")).toBeVisible()
    await shot(merchantPage, "tenant-08-shop-profile.png")

    log("phase 3: customer UI receipt, review, refund request after delivery")
    await customerPage.goto(`${STORE}/orders`)
    const uiCustomerRow = customerPage.getByTestId("order-row").filter({ hasText: uiOrder.orderNo })
    await uiCustomerRow.getByTestId("order-detail-link").click()
    await customerPage.waitForURL(/\/orders\/.+\/.+/)
    await expect(customerPage.getByTestId("order-detail-status")).toContainText("已发货")
    await customerPage.getByTestId("order-received-button").click()
    await expect(customerPage.getByTestId("order-detail-status")).toContainText("已完成")
    await customerPage.getByTestId("order-review-button").first().click()
    await customerPage.getByTestId("rating-star-5").click()
    await customerPage.getByTestId("review-content-input").fill("桌面立刻整齐了，木纹很温润，做工超出预期。")
    await customerPage.getByTestId("review-submit-button").click()
    await expect(customerPage.getByText("已评价").first()).toBeVisible()
    await customerPage.getByTestId("order-refund-request-button").click()
    await customerPage.getByTestId("refund-amount-input").fill("10.00")
    await customerPage.getByTestId("refund-reason-input").fill("盒子边角有轻微磕碰，申请小额补偿。")
    await customerPage.getByTestId("refund-request-submit").click()
    await expect(customerPage.getByTestId("refund-request-item").filter({ hasText: "待商户审核" }).first()).toBeVisible()
    await shot(customerPage, "storefront-19-order-detail-ui-flow.png")

    log("phase 3: merchant UI refund approval on UI flow request")
    await merchantPage.goto(`${TENANT}/refund-requests`)
    await expect(merchantPage.getByTestId("refund-request-row").filter({ hasText: "盒子边角有轻微磕碰" })).toBeVisible()
    await merchantPage.getByTestId("refund-request-row").filter({ hasText: "盒子边角有轻微磕碰" }).getByTestId("refund-detail-button").click()
    await expect(merchantPage.getByRole("dialog")).toBeVisible()
    await shot(merchantPage, "tenant-04c-refund-detail-dialog.png", false)
    await merchantPage.keyboard.press("Escape")
    await expect(merchantPage.getByRole("dialog")).toBeHidden()
    const uiRefundRow = merchantPage.getByTestId("refund-request-row").filter({ hasText: "盒子边角有轻微磕碰" })
    await uiRefundRow.getByTestId("refund-approve-button").click()
    await merchantPage.getByTestId("refund-decision-note-input").fill("抱歉给您带来不便，同意补偿 10 元。")
    await shot(merchantPage, "tenant-05-refund-approve-dialog.png", false)
    await merchantPage.getByTestId("refund-decision-submit").click()
    await expect(uiRefundRow).toContainText("已同意")
    await shot(merchantPage, "tenant-04b-refund-requests-decided.png")

    log("phase 4: reconciliation via API, then operator settlement confirm")
    const businessDate = new Date().toISOString().slice(0, 10)
    const runResult = await api("POST", "/platform/reconciliation/run", {
      token: platformToken,
      body: { date: businessDate }
    })
    log("reconciliation runs", runResult.runs.map((run) => `${run.tenantId}:${run.status}`).join(", "))
    const pendingSettlements = (
      await api("GET", "/platform/finance/settlements?status=pending", { token: platformToken })
    ).settlements
    const settlementA = pendingSettlements.find((entry) => entry.tenantId === merchantA.tenantId)
    const settlementB = pendingSettlements.find((entry) => entry.tenantId === merchantB.tenantId)
    if (!settlementA || !settlementB) throw new Error("expected pending settlements for both merchants")

    await operatorPage.goto(`${OPERATOR}/settlements`)
    await expect(operatorPage.getByTestId("settlement-row").first()).toBeVisible()
    await shot(operatorPage, "operator-06-settlements.png")
    const settlementRowA = operatorPage.getByTestId("settlement-row").filter({ hasText: "星河优选贸易有限公司" })
    await settlementRowA.getByTestId("settlement-confirm-button").click()
    await expect(operatorPage.getByRole("dialog")).toBeVisible()
    await shot(operatorPage, "operator-06b-settlement-confirm-dialog.png", false)
    await operatorPage.getByTestId("settlement-confirm-submit").click()
    await expect(settlementRowA).toContainText("已确认")
    await shot(operatorPage, "operator-06c-settlements-confirmed.png")

    await operatorPage.goto(`${OPERATOR}/reconciliation`)
    await expect(operatorPage.getByTestId("reconciliation-run-row").first()).toBeVisible()
    await shot(operatorPage, "operator-08-reconciliation.png")

    log("phase 4: merchant UI withdrawals")
    await merchantPage.goto(`${TENANT}/finance`)
    await expect(merchantPage.getByTestId("finance-page")).toBeVisible()
    await expect(merchantPage.getByTestId("settlement-row").first()).toBeVisible()
    await shot(merchantPage, "tenant-06-finance.png")
    await merchantPage.getByTestId("withdraw-amount-input").fill("300")
    await merchantPage.getByTestId("withdraw-submit-button").click()
    await expect(merchantPage.getByTestId("withdraw-success")).toBeVisible()
    await merchantPage.getByTestId("withdraw-amount-input").fill("100")
    await merchantPage.getByTestId("withdraw-submit-button").click()
    await expect(merchantPage.getByTestId("withdrawal-row")).toHaveCount(2)
    await shot(merchantPage, "tenant-07-finance-withdrawals.png")

    log("phase 4: operator withdrawals approve and reject")
    await operatorPage.goto(`${OPERATOR}/withdrawals`)
    await expect(operatorPage.getByTestId("withdrawal-row").first()).toBeVisible()
    await shot(operatorPage, "operator-07-withdrawals.png")
    const approveRow = operatorPage.getByTestId("withdrawal-row").filter({ hasText: "¥300.00" })
    await approveRow.getByTestId("withdrawal-approve-button").click()
    await expect(operatorPage.getByRole("dialog")).toBeVisible()
    await operatorPage.getByTestId("withdrawal-note-input").fill("已通过 mock 打款，请查收。")
    await shot(operatorPage, "operator-07b-withdrawal-approve-dialog.png", false)
    await operatorPage.getByTestId("withdrawal-decision-submit").click()
    await expect(approveRow).toContainText("已打款")
    const rejectRow = operatorPage.getByTestId("withdrawal-row").filter({ hasText: "¥100.00" })
    await rejectRow.getByTestId("withdrawal-reject-button").click()
    await operatorPage.getByTestId("withdrawal-note-input").fill("收款账户信息待核实，请补充后重新申请。")
    await operatorPage.getByTestId("withdrawal-decision-submit").click()
    await expect(rejectRow).toContainText("已拒绝")
    await shot(operatorPage, "operator-07c-withdrawals-decided.png")

    await merchantPage.goto(`${TENANT}/finance`)
    await expect(merchantPage.getByTestId("finance-page")).toBeVisible()
    await expect(merchantPage.getByTestId("withdrawal-row")).toHaveCount(2)
    await shot(merchantPage, "tenant-06b-finance-final.png")

    await customerPage.goto(`${STORE}/favorites`)
    await expect(customerPage.getByTestId("favorite-item")).toHaveCount(1)
    await customerPage.goto(`${STORE}/orders`)
    await expect(customerPage.getByTestId("order-row").first()).toBeVisible()
    await customerPage.goto(`${STORE}/addresses`)
    await expect(customerPage.getByTestId("address-card")).toHaveCount(1)
    await customerPage.goto(`${STORE}/products/${productA3.id}`)
    await expect(customerPage.getByTestId("product-reviews")).toContainText("桌面立刻整齐了")
    await shot(customerPage, "storefront-20-product-detail-reviewed.png")

    await customerUiContext.close()
    await merchantContext.close()
    await operatorContext.close()
  } finally {
    await browser.close()
  }

  log("smoke complete", JSON.stringify(fixture))
}

main().catch((error) => {
  console.error("[w5-smoke] FAILED", error)
  process.exit(1)
})
