import { createHash } from "node:crypto"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"

const TENANT_ID = "tenant-demo-zhongshan"
const PLATFORM_TENANT_ID = "platform"
const WAREHOUSE_ID = "demo-zhongshan-wh-1"
const DAY = 86400000

const hash = (password: string): string => createHash("sha256").update(password).digest("hex")
const PASSWORD_HASH = hash("Abcd1234")

const startOfDayMs = (ms: number): number => {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

const ymdCompact = (ms: number): string => {
  const d = new Date(ms)
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`
}

const padded3 = (n: number): string => String(n).padStart(3, "0")

interface DemoAccount {
  readonly key: string
  readonly userId: string
  readonly identityId: string
  readonly username: string
  readonly name: string
  readonly role: string
  readonly disabled: boolean
  readonly subject: string
}

const DEMO_ACCOUNTS: ReadonlyArray<DemoAccount> = [
  {
    key: "admin",
    userId: "demo-zhongshan-admin",
    identityId: "idp-demo-zhongshan-admin",
    username: "13900000001",
    name: "张经理",
    role: "merchant_admin",
    disabled: false,
    subject: "sub_demo_zhongshan_admin"
  },
  {
    key: "order",
    userId: "demo-zhongshan-order",
    identityId: "idp-demo-zhongshan-order",
    username: "13900000002",
    name: "林晓",
    role: "merchant_order",
    disabled: false,
    subject: "sub_demo_zhongshan_order"
  },
  {
    key: "goods",
    userId: "demo-zhongshan-goods",
    identityId: "idp-demo-zhongshan-goods",
    username: "13900000003",
    name: "陈果",
    role: "merchant_goods",
    disabled: false,
    subject: "sub_demo_zhongshan_goods"
  },
  {
    key: "support",
    userId: "demo-zhongshan-support",
    identityId: "idp-demo-zhongshan-support",
    username: "13900000004",
    name: "周敏",
    role: "merchant_support",
    disabled: false,
    subject: "sub_demo_zhongshan_support"
  },
  {
    key: "finance",
    userId: "demo-zhongshan-finance",
    identityId: "idp-demo-zhongshan-finance",
    username: "13900000005",
    name: "赵会计",
    role: "merchant_finance",
    disabled: false,
    subject: "sub_demo_zhongshan_finance"
  },
  {
    key: "disabled",
    userId: "demo-zhongshan-disabled",
    identityId: "idp-demo-zhongshan-disabled",
    username: "13900000009",
    name: "小林",
    role: "merchant_order",
    disabled: true,
    subject: "sub_demo_zhongshan_disabled"
  }
]

interface DemoStaffProfile {
  readonly userId: string
  readonly name: string
  readonly employeeNo: string
  readonly dept: string
  readonly position: string
  readonly employmentType: string
  readonly completenessPct: number
  readonly phone: string
  readonly emergencyContact: string
  readonly bankCard: string
  readonly idDocs: string
}

const DEMO_STAFF_PROFILES: ReadonlyArray<DemoStaffProfile> = [
  {
    userId: "demo-zhongshan-admin",
    name: "李建国",
    employeeNo: "FG1105",
    dept: "运营部",
    position: "操作工",
    employmentType: "试用期",
    completenessPct: 85,
    phone: "138****6621",
    emergencyContact: "张父 · 135****0099",
    bankCard: "建设银行 ****8821",
    idDocs: "身份证、健康证已上传 · 叉车证待补"
  },
  {
    userId: "demo-zhongshan-order",
    name: "林晓",
    employeeNo: "FG1106",
    dept: "订单部",
    position: "订单专员",
    employmentType: "正式",
    completenessPct: 90,
    phone: "138****0102",
    emergencyContact: "林父 · 135****0102",
    bankCard: "工商银行 ****2201",
    idDocs: "身份证已上传"
  },
  {
    userId: "demo-zhongshan-goods",
    name: "陈果",
    employeeNo: "FG1107",
    dept: "商品部",
    position: "商品专员",
    employmentType: "正式",
    completenessPct: 90,
    phone: "138****0103",
    emergencyContact: "陈母 · 135****0103",
    bankCard: "农业银行 ****3302",
    idDocs: "身份证已上传"
  },
  {
    userId: "demo-zhongshan-support",
    name: "周敏",
    employeeNo: "FG1108",
    dept: "客服部",
    position: "客服专员",
    employmentType: "正式",
    completenessPct: 90,
    phone: "138****0104",
    emergencyContact: "周父 · 135****0104",
    bankCard: "中国银行 ****4403",
    idDocs: "身份证已上传"
  },
  {
    userId: "demo-zhongshan-finance",
    name: "赵会计",
    employeeNo: "FG0871",
    dept: "财务部",
    position: "财务专员",
    employmentType: "正式",
    completenessPct: 90,
    phone: "138****0105",
    emergencyContact: "赵父 · 135****0105",
    bankCard: "建设银行 ****5504",
    idDocs: "身份证、会计证已上传"
  }
]

interface DemoCustomer {
  readonly id: string
  readonly name: string
  readonly phone: string
  readonly level: string
  readonly tag: string
  readonly points: number
  readonly lastLabel: string
}

const DEMO_CUSTOMERS: ReadonlyArray<DemoCustomer> = [
  { id: "demo-customer-wang", name: "王女士", phone: "138****0012", level: "金卡", tag: "孕晚期", points: 2860, lastLabel: "12-08" },
  { id: "demo-customer-liu", name: "刘女士", phone: "139****6688", level: "银卡", tag: "产后", points: 1240, lastLabel: "12-08" },
  { id: "demo-customer-chen", name: "陈先生", phone: "137****2211", level: "普通", tag: "三口之家", points: 320, lastLabel: "12-06" },
  { id: "demo-customer-huang", name: "黄女士", phone: "135****8899", level: "黑卡", tag: "高复购", points: 6800, lastLabel: "12-05" },
  { id: "demo-customer-li", name: "李女士", phone: "136****3344", level: "普通", tag: "新客", points: 120, lastLabel: "12-08" },
  { id: "demo-customer-zhang", name: "张先生", phone: "133****5566", level: "普通", tag: "新客", points: 80, lastLabel: "12-08" }
]

interface DemoCategory {
  readonly id: string
  readonly parentId: string | null
  readonly slug: string
  readonly name: string
  readonly sort: number
}

const DEMO_CATEGORIES: ReadonlyArray<DemoCategory> = [
  { id: "cat-food", parentId: null, slug: "food", name: "生鲜食材", sort: 1 },
  { id: "cat-maternity", parentId: null, slug: "maternity-kit", name: "待产包", sort: 2 },
  { id: "cat-meal", parentId: null, slug: "meal", name: "月子餐", sort: 3 },
  { id: "cat-mom", parentId: null, slug: "mom-baby", name: "母婴用品", sort: 4 },
  { id: "cat-food-leaf", parentId: "cat-food", slug: "food-leaf", name: "生鲜食材", sort: 0 },
  { id: "cat-maternity-leaf", parentId: "cat-maternity", slug: "maternity-kit-leaf", name: "待产包", sort: 0 },
  { id: "cat-meal-leaf", parentId: "cat-meal", slug: "meal-leaf", name: "月子餐", sort: 0 },
  { id: "cat-mom-leaf", parentId: "cat-mom", slug: "mom-baby-leaf", name: "母婴用品", sort: 0 }
]

const CATEGORY_LEAVES: ReadonlyArray<string> = [
  "cat-food-leaf",
  "cat-maternity-leaf",
  "cat-meal-leaf",
  "cat-mom-leaf"
]

interface DemoProduct {
  readonly id: string
  readonly title: string
  readonly description: string
  readonly status: "approved" | "draft"
  readonly categoryId: string
}

interface DemoSku {
  readonly id: string
  readonly productId: string
  readonly code: string
  readonly name: string
  readonly priceCents: number
  readonly status: "active"
}

interface DemoStock {
  readonly skuId: string
  readonly qty: number
}

const demoProducts: DemoProduct[] = []
const demoSkus: DemoSku[] = []
const demoStock: DemoStock[] = []

interface VariantSeed {
  readonly suffix: string
  readonly name: string
  readonly priceCents: number
  readonly stock: number
}

const registerProduct = (
  product: DemoProduct,
  variants: ReadonlyArray<VariantSeed>
): void => {
  demoProducts.push(product)
  const numberPart = product.id.slice("demo-prod-".length)
  for (const variant of variants) {
    const id = `demo-sku-${numberPart}${variant.suffix}`
    demoSkus.push({
      id,
      productId: product.id,
      code: `SKU-${numberPart.toUpperCase()}${variant.suffix.toUpperCase()}`,
      name: variant.name,
      priceCents: variant.priceCents,
      status: "active"
    })
    demoStock.push({ skuId: id, qty: variant.stock })
  }
}

registerProduct(
  {
    id: "demo-prod-001",
    title: "月子餐 · 三餐三点",
    description: "每日三餐三点，营养师搭配，准时送达",
    status: "approved",
    categoryId: "cat-meal-leaf"
  },
  [
    { suffix: "a", name: "单日三餐", priceCents: 12800, stock: 999 },
    { suffix: "b", name: "3 日套餐", priceCents: 36800, stock: 999 },
    { suffix: "c", name: "7 日套餐", priceCents: 82800, stock: 999 }
  ]
)

registerProduct(
  {
    id: "demo-prod-002",
    title: "本地鲜鸡蛋 30 枚",
    description: "本地农场直供，新鲜营养",
    status: "approved",
    categoryId: "cat-food-leaf"
  },
  [{ suffix: "a", name: "30 枚装", priceCents: 2990, stock: 320 }]
)

registerProduct(
  {
    id: "demo-prod-003",
    title: "产褥垫 10 片装",
    description: "亲肤透气，产后护理必备",
    status: "approved",
    categoryId: "cat-maternity-leaf"
  },
  [
    { suffix: "a", name: "10 片装", priceCents: 4900, stock: 56 },
    { suffix: "b", name: "20 片装", priceCents: 8900, stock: 40 }
  ]
)

registerProduct(
  {
    id: "demo-prod-004",
    title: "母婴护理包",
    description: "母婴日常护理用品一站备齐",
    status: "approved",
    categoryId: "cat-mom-leaf"
  },
  [{ suffix: "a", name: "标准装", priceCents: 8900, stock: 100 }]
)

registerProduct(
  {
    id: "demo-prod-005",
    title: "待产包 豪华版",
    description: "入院待产一站备齐，豪华配置",
    status: "approved",
    categoryId: "cat-maternity-leaf"
  },
  [{ suffix: "a", name: "豪华版", priceCents: 19900, stock: 0 }]
)

registerProduct(
  {
    id: "demo-prod-006",
    title: "有机小米 500g",
    description: "有机种植，温润好吸收",
    status: "approved",
    categoryId: "cat-food-leaf"
  },
  [{ suffix: "a", name: "500g", priceCents: 1990, stock: 0 }]
)

for (let n = 7; n <= 70; n++) {
  const leaf = CATEGORY_LEAVES[(n - 7) % CATEGORY_LEAVES.length] ?? "cat-mom-leaf"
  registerProduct(
    {
      id: `demo-prod-${padded3(n)}`,
      title: `母婴好物 ${n}`,
      description: `严选母婴好物 ${n}，品质保障`,
      status: "approved",
      categoryId: leaf
    },
    [
      {
        suffix: "a",
        name: "标准装",
        priceCents: 1990 + ((n * 733) % 16000),
        stock: 20 + ((n * 37) % 181)
      }
    ]
  )
}

for (let n = 71; n <= 76; n++) {
  const leaf = CATEGORY_LEAVES[(n - 71) % CATEGORY_LEAVES.length] ?? "cat-mom-leaf"
  registerProduct(
    {
      id: `demo-prod-${padded3(n)}`,
      title: `母婴好物 ${n}`,
      description: `母婴好物精选 ${n}，待完善后上架`,
      status: "draft",
      categoryId: leaf
    },
    []
  )
}

const skuLookup: ReadonlyMap<
  string,
  { readonly title: string; readonly skuName: string; readonly unitPrice: number }
> = new Map(
  demoSkus.map((sku) => {
    const product = demoProducts.find((item) => item.id === sku.productId)
    return [
      sku.id,
      {
        title: product?.title ?? sku.name,
        skuName: sku.name,
        unitPrice: sku.priceCents
      }
    ] as const
  })
)

const TREND_TARGETS_CENTS: ReadonlyArray<number> = [
  860000,
  940000,
  780000,
  1120000,
  1280000,
  1188000,
  1286000
]

const OTHER_DAY_COUNTS: Readonly<Record<number, number>> = {
  0: 12,
  1: 12,
  2: 10,
  3: 12,
  4: 12
}

const ORDER_CUSTOMER_OVERRIDES: Readonly<Record<string, string>> = {
  "6-1": "demo-customer-wang",
  "6-11": "demo-customer-huang",
  "6-19": "demo-customer-liu",
  "5-10": "demo-customer-zhang"
}

const splitSum = (total: number, count: number, min: number): number[] => {
  const parts: number[] = []
  let remaining = total
  for (let i = 0; i < count - 1; i++) {
    const left = count - i
    const avg = Math.floor(remaining / left)
    const delta = (((i * 37) % 5) - 2) * 500
    const upper = remaining - min * (left - 1)
    const value = Math.max(min, Math.min(upper, avg + delta))
    parts.push(value)
    remaining -= value
  }
  parts.push(remaining)
  return parts
}

type DemoOrderStatus =
  | "paid"
  | "fulfilling"
  | "shipped"
  | "completed"
  | "pending_payment"
  | "cancelled"

interface DemoOrderItemSeed {
  readonly skuId: string
  readonly qty: number
}

interface DemoOrderSeed {
  readonly id: string
  readonly orderNo: string
  readonly customerId: string
  readonly status: DemoOrderStatus
  readonly payableCents: number
  readonly cancelReason: string | null
  readonly createdAtMs: number
  readonly paidAtMs: number | null
  readonly items: ReadonlyArray<DemoOrderItemSeed>
}

const PAID_STATUSES: ReadonlyArray<DemoOrderStatus> = [
  "paid",
  "fulfilling",
  "shipped",
  "completed"
]

const MUYING_QUANTITIES: ReadonlyArray<number> = [1, 1, 1, 1, 1, 2, 2, 3, 3, 3]
const EGG_QUANTITIES: ReadonlyArray<number> = [1, 1, 1, 1, 2, 2, 2, 2]
const PENDING_PAYABLES: ReadonlyArray<number> = [8900, 2990, 4900, 12800, 8900, 2990, 4900, 8900]
const CANCELLED_PAYABLES: ReadonlyArray<number> = [12800, 8900, 2990, 4900, 12800, 8900, 2990]

const itemsForToday = (n: number, status: DemoOrderStatus): ReadonlyArray<DemoOrderItemSeed> => {
  if (n <= 10) {
    return [{ skuId: "demo-sku-001a", qty: MUYING_QUANTITIES[n - 1] ?? 1 }]
  }
  if (n <= 18) {
    return [{ skuId: "demo-sku-002a", qty: EGG_QUANTITIES[n - 11] ?? 1 }]
  }
  if (n <= 27) {
    return [{ skuId: "demo-sku-003a", qty: 1 }]
  }
  if (n <= 31) {
    return [{ skuId: "demo-sku-004a", qty: n % 2 === 0 ? 2 : 1 }]
  }
  if (status === "pending_payment") {
    return [{ skuId: "demo-sku-002a", qty: 1 }]
  }
  return [{ skuId: "demo-sku-001a", qty: 1 }]
}

const itemsForPastDay = (n: number): ReadonlyArray<DemoOrderItemSeed> => {
  if (n % 3 === 0) return [{ skuId: "demo-sku-003a", qty: 1 }]
  if (n % 3 === 1) return [{ skuId: "demo-sku-004a", qty: 1 }]
  return [{ skuId: "demo-sku-002a", qty: 1 }]
}

const buildDemoOrders = (nowMs: number): ReadonlyArray<DemoOrderSeed> => {
  const todayStart = startOfDayMs(nowMs)
  const todayEnd = Math.max(todayStart, nowMs - 1000)
  const dayStartOf = (dayIdx: number): number => todayStart - (6 - dayIdx) * DAY
  const customerFor = (dayIdx: number, n: number): string => {
    const override = ORDER_CUSTOMER_OVERRIDES[`${dayIdx}-${n}`]
    if (override !== undefined) return override
    const index = (dayIdx * 3 + n - 1) % DEMO_CUSTOMERS.length
    return DEMO_CUSTOMERS[index]?.id ?? "demo-customer-wang"
  }
  const orders: DemoOrderSeed[] = []

  for (let dayIdx = 0; dayIdx < 7; dayIdx++) {
    const dayStart = dayStartOf(dayIdx)
    const target = TREND_TARGETS_CENTS[dayIdx] ?? 0

    const makeOrder = (
      n: number,
      status: DemoOrderStatus,
      payableCents: number,
      createdAtMs: number,
      cancelReason: string | null,
      items: ReadonlyArray<DemoOrderItemSeed>
    ): DemoOrderSeed => {
      const paid = PAID_STATUSES.includes(status)
      return {
        id: `demo-order-${dayIdx}-${n}`,
        orderNo: `DD${ymdCompact(dayStart)}${padded3(n)}`,
        customerId: customerFor(dayIdx, n),
        status,
        payableCents,
        cancelReason,
        createdAtMs,
        paidAtMs: paid ? Math.min(createdAtMs + 60000, nowMs) : null,
        items
      }
    }

    if (dayIdx === 6) {
      const paidParts = splitSum(target, 31, 5000)
      for (let n = 1; n <= 31; n++) {
        const status: DemoOrderStatus =
          n <= 18 ? (n % 3 === 0 ? "paid" : "fulfilling") : n <= 28 ? "shipped" : "completed"
        const createdAtMs = todayStart + Math.floor(((todayEnd - todayStart) * n) / 47)
        orders.push(
          makeOrder(n, status, paidParts[n - 1] ?? 5000, createdAtMs, null, itemsForToday(n, status))
        )
      }
      for (let n = 32; n <= 39; n++) {
        const createdAtMs = todayStart + Math.floor(((todayEnd - todayStart) * n) / 47)
        orders.push(
          makeOrder(
            n,
            "pending_payment",
            PENDING_PAYABLES[n - 32] ?? 8900,
            createdAtMs,
            null,
            itemsForToday(n, "pending_payment")
          )
        )
      }
      for (let n = 40; n <= 46; n++) {
        const createdAtMs = todayStart + Math.floor(((todayEnd - todayStart) * n) / 47)
        orders.push(
          makeOrder(
            n,
            "cancelled",
            CANCELLED_PAYABLES[n - 40] ?? 8900,
            createdAtMs,
            "用户取消",
            itemsForToday(n, "cancelled")
          )
        )
      }
      continue
    }

    if (dayIdx === 5) {
      const paidParts = splitSum(target, 20, 5000)
      for (let n = 1; n <= 20; n++) {
        const status: DemoOrderStatus =
          n <= 5
            ? n % 2 === 0
              ? "paid"
              : "fulfilling"
            : n % 2 === 0
              ? "shipped"
              : "completed"
        const createdAtMs = n <= 5 ? dayStart : dayStart + 9 * 3600000 + n * 600000
        orders.push(
          makeOrder(n, status, paidParts[n - 1] ?? 5000, createdAtMs, null, itemsForPastDay(n))
        )
      }
      continue
    }

    const count = OTHER_DAY_COUNTS[dayIdx] ?? 10
    const parts = splitSum(target, count, 5000)
    for (let n = 1; n <= count; n++) {
      const status: DemoOrderStatus = n % 2 === 0 ? "shipped" : "completed"
      const createdAtMs = dayStart + 9 * 3600000 + n * 600000
      orders.push(makeOrder(n, status, parts[n - 1] ?? 5000, createdAtMs, null, itemsForPastDay(n)))
    }
  }

  return orders
}

interface RefundRequestSeed {
  readonly id: string
  readonly orderId: string
  readonly amountCents: number
  readonly reason: string
  readonly status: "pending" | "approved"
  readonly createdOffsetMs: number
  readonly decidedOffsetMs: number | null
}

const REFUND_REQUESTS: ReadonlyArray<RefundRequestSeed> = [
  {
    id: "SH1208003",
    orderId: "demo-order-6-19",
    amountCents: 8900,
    reason: "退款 · 尺码不合适",
    status: "pending",
    createdOffsetMs: 3 * 3600000,
    decidedOffsetMs: null
  },
  {
    id: "SH1208002",
    orderId: "demo-order-6-20",
    amountCents: 7900,
    reason: "退货退款 · 外包装破损",
    status: "pending",
    createdOffsetMs: 5 * 3600000,
    decidedOffsetMs: null
  },
  {
    id: "SH1207018",
    orderId: "demo-order-6-21",
    amountCents: 12800,
    reason: "退货退款 · 质量问题",
    status: "pending",
    createdOffsetMs: 26 * 3600000,
    decidedOffsetMs: null
  },
  {
    id: "SH1208001",
    orderId: "demo-order-6-22",
    amountCents: 8900,
    reason: "换货 · 颜色不一致",
    status: "pending",
    createdOffsetMs: 8 * 3600000,
    decidedOffsetMs: null
  },
  {
    id: "SH1208004",
    orderId: "demo-order-6-23",
    amountCents: 5600,
    reason: "退款 · 未按约定时间送达",
    status: "pending",
    createdOffsetMs: 2 * 3600000,
    decidedOffsetMs: null
  },
  {
    id: "SH1207015",
    orderId: "demo-order-5-8",
    amountCents: 5600,
    reason: "退款 · 未发货取消",
    status: "approved",
    createdOffsetMs: 3 * DAY,
    decidedOffsetMs: 2 * DAY
  }
]

const DEMO_TODOS = [
  { id: "demo-todo-1", icon: "!", title: "3 笔订单待发货", detail: "承诺 24 小时内发货", timeLabel: "09:30" },
  { id: "demo-todo-2", icon: "退", title: "2 笔退款待审核", detail: "合计 ¥168", timeLabel: "08:55" },
  { id: "demo-todo-3", icon: "签", title: "2 份合同待电子签署", detail: "供应商年度框架协议", timeLabel: "昨日" },
  { id: "demo-todo-4", icon: "券", title: "「满 99 减 10」今日到期", detail: "已核销 62 张", timeLabel: "今日" }
]

const DEMO_HOT_PRODUCTS = [
  {
    id: "demo-hot-1",
    productId: "demo-prod-001",
    name: "月子餐 · 三餐三点",
    skuLabel: "SKU 3 个规格",
    category: "月子餐",
    todaySales: "18",
    stockLabel: "不限",
    status: "在售"
  },
  {
    id: "demo-hot-2",
    productId: "demo-prod-002",
    name: "本地鲜鸡蛋 30 枚",
    skuLabel: "SKU 1 个规格",
    category: "生鲜食材",
    todaySales: "12",
    stockLabel: "320",
    status: "在售"
  },
  {
    id: "demo-hot-3",
    productId: "demo-prod-003",
    name: "产褥垫 10 片装",
    skuLabel: "SKU 2 个规格",
    category: "待产包",
    todaySales: "9",
    stockLabel: "56",
    status: "在售"
  }
]

interface KpiCardSeed {
  readonly scope: string
  readonly key: string
  readonly label: string
  readonly value: string
  readonly desc: string
}

const KPI_CARDS: ReadonlyArray<KpiCardSeed> = [
  { scope: "completeness", key: "archiveCompleteness", label: "档案完整度", value: "92%", desc: "128 名员工 · 缺 10 项" },
  { scope: "completeness", key: "contractSignRate", label: "合同签署率", value: "88%", desc: "到期前 30 天自动提醒" },
  { scope: "completeness", key: "licenseCompleteness", label: "证照齐全率", value: "85%", desc: "资质过期前提醒更新" },
  { scope: "completeness", key: "docArchiveRate", label: "单据归档率", value: "94%", desc: "已锁账期只读留痕" },
  { scope: "ledger", key: "monthlyDocs", label: "本月单据", value: "128", desc: "待审核 16 · 待归档 9" },
  { scope: "ledger", key: "currentPeriod", label: "进行中账期", value: "2026-12", desc: "未锁账，可正常编辑" },
  { scope: "ledger", key: "archivedPeriods", label: "已归档账期", value: "11 期", desc: "历史账册只读可查可导出" },
  { scope: "ledger", key: "todayCollaborators", label: "今日协同编辑", value: "6 人", desc: "编辑锁 + 操作留痕" },
  { scope: "collab", key: "inflightDocs", label: "跨部门在途单据", value: "8", desc: "订单 / 售后 / 采购 / 生产 / 质量 / 财务 / 合同 / 人事" },
  { scope: "collab", key: "minePending", label: "待我处理", value: "3", desc: "指派给当前登录人" },
  { scope: "collab", key: "overdue", label: "卡点超时", value: "2", desc: "超过约定处理时长未流转" },
  { scope: "collab", key: "closedToday", label: "今日已闭环", value: "12", desc: "跨部门单据已流转完成" },
  { scope: "offline", key: "abnormalPoints", label: "异常点位", value: "3", desc: "打卡机 / 扫码枪 / PLC 离线" },
  { scope: "offline", key: "pendingRecords", label: "待补录单据", value: "14", desc: "跨人事 / 财务 / 仓储 / 生产 / 业务" },
  { scope: "offline", key: "pendingReview", label: "待复核补录", value: "6", desc: "复核通过后计入正式账" },
  { scope: "offline", key: "recordedThisPeriod", label: "本期已补录", value: "32", desc: "对账平衡 · 缺漏 0 笔" },
  { scope: "crm", key: "totalMembers", label: "会员总数", value: "1,286", desc: "本月新增 86" },
  { scope: "crm", key: "memberShare", label: "会员消费占比", value: "68%", desc: "较上月 ＋4%" },
  { scope: "crm", key: "repurchaseRate", label: "复购率", value: "42%", desc: "30 天内二次购买" },
  { scope: "crm", key: "pendingFollowups", label: "待跟进客户", value: "12", desc: "7 天未下单的高价值客户" },
  { scope: "reviews", key: "overallRating", label: "综合评分", value: "4.8", desc: "近 30 天 128 条评价" },
  { scope: "reviews", key: "positiveRate", label: "好评率", value: "96%", desc: "差评 2 条已回访" },
  { scope: "reviews", key: "pendingReply", label: "待回复", value: "6", desc: "建议 24 小时内回复" },
  { scope: "reviews", key: "replyRate", label: "评价回复率", value: "92%", desc: "高于类目均值 78%" },
  { scope: "purchases", key: "pendingApproval", label: "待审批", value: "2", desc: "采购申请待主管理员确认" },
  { scope: "purchases", key: "pendingArrival", label: "待到货", value: "3", desc: "在途采购单跟踪到货" },
  { scope: "purchases", key: "monthlyAmount", label: "本月采购额", value: "¥26,800", desc: "含已入库与在途采购" },
  { scope: "my", key: "todoCount", label: "待办事项", value: "3", desc: "待审批 / 待确认" },
  { scope: "my", key: "attendanceDays", label: "本月出勤", value: "21", desc: "加班 0 h" },
  { scope: "my", key: "overtimeHours", label: "加班时长", value: "0", desc: "" },
  { scope: "my", key: "pendingCount", label: "处理中申请", value: "2", desc: "请假 / 报销" },
  { scope: "settings", key: "completenessPct", label: "资料完整度", value: "85", desc: "" },
  { scope: "settings", key: "carouselCount", label: "首页轮播", value: "3", desc: "" },
  { scope: "settings", key: "carouselNote", label: "轮播说明", value: "3 张 · 关联「月子餐 8 折」活动", desc: "" },
  { scope: "settings", key: "qualificationStatusLabel", label: "资质状态", value: "资质已认证", desc: "" },
  { scope: "settings", key: "categories", label: "分类导航", value: '["生鲜","待产包","月子餐","母婴用品"]', desc: "" },
  { scope: "contracts", key: "monthSignedCount", label: "本月已签", value: "24", desc: "" },
  { scope: "contracts", key: "savedAmountYuan", label: "较纸质节省", value: "705", desc: "" },
  { scope: "contracts", key: "avgHoursLabel", label: "平均签署时长", value: "3.5 小时", desc: "" }
]

interface DistributionStatSeed {
  readonly scope: string
  readonly label: string
  readonly pct: number
  readonly count: number
}

const DISTRIBUTION_STATS: ReadonlyArray<DistributionStatSeed> = [
  { scope: "reviews.rating", label: "5 星", pct: 84, count: 108 },
  { scope: "reviews.rating", label: "4 星", pct: 10, count: 13 },
  { scope: "reviews.rating", label: "3 星", pct: 3, count: 4 },
  { scope: "reviews.rating", label: "2 星", pct: 2, count: 2 },
  { scope: "reviews.rating", label: "1 星", pct: 1, count: 1 },
  { scope: "reviews.negative", label: "配送时效", pct: 46, count: 5 },
  { scope: "reviews.negative", label: "包装破损", pct: 27, count: 3 },
  { scope: "reviews.negative", label: "商品与描述不符", pct: 18, count: 2 }
]

interface LedgerItemSeed {
  readonly k: string
  readonly n: string
  readonly cols: ReadonlyArray<string>
  readonly rows: ReadonlyArray<ReadonlyArray<string>>
}

interface LedgerGroupSeed {
  readonly key: string
  readonly name: string
  readonly desc: string
  readonly items: ReadonlyArray<LedgerItemSeed>
}

const LEDGER_GROUPS: ReadonlyArray<LedgerGroupSeed> = [
  {
    key: "finance",
    name: "财务账",
    desc: "报销 · 应收 · 应付 · 流水 · 发票 · 工资 · 资产 · 调账",
    items: [
      {
        k: "expense",
        n: "费用报销台账",
        cols: ["单据号", "申请人", "工号", "事由", "金额", "部门", "状态"],
        rows: [
          ["BX1208003", "王建国", "FG1023", "车间劳保用品", "¥860", "生产部", "待审核"],
          ["BX1208002", "李工", "FG0871", "设备维修差旅", "¥1,240", "设备部", "待审核"],
          ["BX1207009", "周敏", "FG1105", "招聘会物料", "¥320", "人事部", "已完成"],
          ["BX1207006", "陈芳", "FG0966", "办公耗材采购", "¥518", "行政部", "已完成"]
        ]
      },
      {
        k: "ar",
        n: "应收款台账",
        cols: ["单据号", "客户", "关联合同", "应收金额", "已收", "到期日", "状态"],
        rows: [
          ["AR1208-01", "华南电器", "HT-2026-0118", "¥86,400", "¥0", "12-15", "待结算"],
          ["AR1207-04", "东莞小家电", "HT-2026-0096", "¥100,000", "¥40,000", "11-30", "退款中"],
          ["AR1206-11", "中山母婴生活馆", "HT-2026-0072", "¥12,600", "¥12,600", "12-02", "已结算"]
        ]
      },
      {
        k: "ap",
        n: "应付款台账",
        cols: ["单据号", "供应商", "关联采购单", "应付金额", "已付", "约定付款日", "状态"],
        rows: [
          ["AP1208-02", "华南塑胶原料", "PO-1208-01", "¥68,400", "¥0", "12-20", "待结算"],
          ["AP1207-07", "恒力五金配件", "PO-1207-05", "¥22,800", "¥22,800", "12-05", "已结算"],
          ["AP1207-03", "顺丰物流", "PO-1207-02", "¥4,600", "¥0", "12-18", "待结算"]
        ]
      },
      {
        k: "flow",
        n: "资金流水账",
        cols: ["流水号", "收支类型", "账户", "金额", "关联单据", "经办人", "状态"],
        rows: [
          ["LS1208-21", "收入", "对公账户", "¥86,400", "AR1208-01", "财务-赵会计", "已入账"],
          ["LS1208-20", "支出", "对公账户", "¥68,400", "AP1208-02", "财务-赵会计", "待复核"],
          ["LS1208-19", "支出", "微信商户", "¥1,240", "BX1208002", "出纳-小钱", "已入账"]
        ]
      },
      {
        k: "invoice",
        n: "发票台账",
        cols: ["发票号", "类型", "购方/销方", "金额", "税额", "开票日期", "状态"],
        rows: [
          ["04412026-118", "销项", "华南电器", "¥86,400", "¥11,232", "12-08", "已通过"],
          ["—", "销项", "东莞小家电", "¥100,000", "¥13,000", "—", "待开票"],
          ["04412026-096", "进项", "华南塑胶原料", "¥68,400", "¥8,892", "12-06", "待认证"]
        ]
      },
      {
        k: "payroll",
        n: "工资核算台账",
        cols: ["核算期", "部门", "人数", "应发", "代扣社保公积金", "实发", "状态"],
        rows: [
          ["2026-11", "生产一部", "86", "¥312,400", "¥38,600", "¥273,800", "已发放"],
          ["2026-11", "生产二部", "64", "¥228,900", "¥28,100", "¥200,800", "已发放"],
          ["2026-11", "职能部门", "22", "¥96,200", "¥11,400", "¥84,800", "待复核"]
        ]
      },
      {
        k: "asset",
        n: "固定资产台账",
        cols: ["资产编号", "资产名称", "购入价", "购入日期", "折旧年限", "存放位置", "状态"],
        rows: [
          ["ZC-0218", "注塑机 3#", "¥186,000", "2024-03-12", "10 年", "一车间", "在用"],
          ["ZC-0176", "台式电脑", "¥5,200", "2025-06-20", "5 年", "行政办公室", "在用"],
          ["ZC-0152", "叉车", "¥68,000", "2023-11-08", "8 年", "成品仓", "维修中"]
        ]
      },
      {
        k: "adj",
        n: "调整凭证台账",
        cols: ["凭证号", "调整原因", "对应旧单据", "调整金额", "审批人", "状态"],
        rows: [
          ["TZ-1128-02", "补提 10 月设备折旧", "记-1031-14", "¥1,860", "财务主管", "已归档"],
          ["TZ-1115-01", "冲回多记运费", "记-1112-07", "-¥420", "财务主管", "已归档"]
        ]
      }
    ]
  },
  {
    key: "hr",
    name: "人事账",
    desc: "档案 · 考勤 · 请假 · 合同 · 异动 · 培训 · 宿舍",
    items: [
      {
        k: "emp",
        n: "员工档案台账",
        cols: ["工号", "姓名", "部门", "岗位", "入职日期", "状态", "备注"],
        rows: [
          ["FG1023", "张三", "生产一部", "装配工", "2025-04-16", "在职", "装配 A 组"],
          ["FG1187", "张三", "成品仓", "仓管员", "2026-02-09", "在职", "同名 · 仓库"],
          ["FG0871", "李工", "设备部", "维修技师", "2023-08-01", "在职", ""],
          ["FG1105", "周敏", "人事部", "人事专员", "2025-11-20", "复职沿用", "复职沿用原工号"]
        ]
      },
      {
        k: "attend",
        n: "考勤台账",
        cols: ["日期", "工号", "姓名", "班次", "打卡记录", "异常类型", "状态"],
        rows: [
          ["12-08", "FG1023", "张三", "白班", "08:02 / 17:55", "正常", "已确认"],
          ["12-08", "FG1187", "张三", "中班", "13:05 / 21:40", "迟到 5 分", "待补卡"],
          ["12-08", "FG0871", "李工", "白班", "07:58 / 18:12", "正常", "已确认"]
        ]
      },
      {
        k: "leave",
        n: "请假台账",
        cols: ["单号", "工号", "姓名", "假期类型", "起止时间", "时长", "状态"],
        rows: [
          ["QJ1208-05", "FG1105", "周敏", "事假", "12-10 全天", "1 天", "待审批"],
          ["QJ1207-02", "FG0871", "李工", "年假", "12-15 ~ 12-16", "2 天", "已通过"],
          ["QJ1206-01", "FG1023", "张三", "病假", "12-06 半天", "0.5 天", "已通过"]
        ]
      },
      {
        k: "empcontract",
        n: "劳动合同台账",
        cols: ["合同编号", "工号", "姓名", "合同类型", "起止日期", "签署状态"],
        rows: [
          ["HT-HR-1023", "FG1023", "张三", "固定期限", "2025-04-16 ~ 2028-04-15", "已签署"],
          ["HT-HR-1187", "FG1187", "张三", "固定期限", "2026-02-09 ~ 2029-02-08", "已签署"],
          ["HT-HR-1105", "FG1105", "周敏", "试用期", "2025-11-20 ~ 2026-02-19", "待续签"]
        ]
      },
      {
        k: "change",
        n: "异动台账",
        cols: ["单号", "工号", "姓名", "异动类型", "生效日期", "原信息 → 新信息", "状态"],
        rows: [
          ["YD1205-01", "FG0871", "李工", "调岗", "12-01", "装配工 → 维修技师", "已生效"],
          ["YD1128-02", "FG1105", "周敏", "复职", "11-28", "离职 → 在职", "已生效"],
          ["YD1120-03", "FG1023", "张三", "转正", "11-16", "试用期 → 正式", "已生效"]
        ]
      },
      {
        k: "train",
        n: "培训台账",
        cols: ["培训主题", "时间", "参训人数", "考核方式", "组织部门", "记录状态"],
        rows: [
          ["安全生产三级教育", "12-05 14:00", "86", "闭卷考试", "人事部", "已归档"],
          ["设备操作规程", "12-02 10:00", "24", "实操考核", "设备部", "已归档"],
          ["质量意识与不良识别", "11-28 15:00", "64", "签到+问答", "人事部", "待补签到"]
        ]
      },
      {
        k: "dorm",
        n: "宿舍台账",
        cols: ["房号", "床位", "工号", "姓名", "入住时间", "押金/水电", "状态"],
        rows: [
          ["3-201", "03 床", "FG1023", "张三", "2025-04-16", "押金 ¥300 · 水电待结", "入住中"],
          ["3-202", "01 床", "FG1187", "张三", "2026-02-09", "押金 ¥300 · 水电待结", "入住中"],
          ["2-115", "02 床", "FG0871", "李工", "2023-08-01", "押金 ¥300 · 已结清", "退宿"]
        ]
      }
    ]
  },
  {
    key: "stock",
    name: "仓库与生产账",
    desc: "入库 · 领料 · 成品出入库 · 盘点 · 设备 · 报工",
    items: [
      {
        k: "pin",
        n: "物料入库台账",
        cols: ["入库单", "物料编码", "名称", "数量", "批次", "供应商", "库位", "状态"],
        rows: [
          ["RK1208-06", "WL-A102", "ABS 颗粒", "1,200 kg", "B20261208", "华南塑胶原料", "原料仓 A-01", "已上架"],
          ["RK1208-05", "WL-B303", "不锈钢螺丝", "8,000 颗", "B20261207", "恒力五金配件", "原料仓 B-12", "待质检"]
        ]
      },
      {
        k: "out",
        n: "领料出库台账",
        cols: ["领料单", "工单", "物料编码", "领用数量", "领用工号", "领用人", "用途", "状态"],
        rows: [
          ["LL1208-11", "WO-1208-01", "WL-A102", "400 kg", "FG1023", "张三", "A 型收纳盒注塑", "已出库"],
          ["LL1208-09", "WO-1208-02", "WL-B303", "1,200 颗", "FG0871", "李工", "B 型支架装配", "已出库"]
        ]
      },
      {
        k: "fg",
        n: "成品出入库台账",
        cols: ["单据号", "产品码", "产品名称", "数量", "工单/客户", "库位", "状态"],
        rows: [
          ["CK1208-03", "FG-A101", "A 型收纳盒", "3,200", "WO-1208-01", "成品仓 A-03", "待放行"],
          ["CK1207-08", "FG-C202", "C 型外壳", "1,860", "WO-1207-08", "成品仓 A-07", "在售"],
          ["FH1208-02", "FG-A101", "A 型收纳盒", "1,500", "华南电器", "—", "已发货"]
        ]
      },
      {
        k: "check",
        n: "库存盘点台账",
        cols: ["盘点单号", "仓库", "账面数量", "实盘数量", "差异", "差异原因", "状态"],
        rows: [
          ["PD1206-01", "原料仓 A", "3,200", "3,196", "-4", "损耗待核", "待复核"],
          ["PD1206-02", "成品仓 A", "5,600", "5,600", "0", "账实相符", "已归档"]
        ]
      },
      {
        k: "equip",
        n: "设备台账",
        cols: ["设备编号", "设备名称", "位置", "保养周期", "最近保养", "状态"],
        rows: [
          ["SB-0218", "注塑机 3#", "一车间", "每月", "11-28", "在用"],
          ["SB-0176", "空压机", "动力房", "每季度", "11-15", "保养中"],
          ["SB-0152", "叉车", "成品仓", "每月", "12-02", "维修中"]
        ]
      },
      {
        k: "report",
        n: "生产报工台账",
        cols: ["报工号", "工单", "工序", "员工工号", "合格数", "不良数", "班次", "状态"],
        rows: [
          ["BG1208-18", "WO-1208-01", "注塑", "FG1023", "1,180", "12", "白班", "已核对"],
          ["BG1208-16", "WO-1208-01", "装配", "FG1187", "960", "5", "白班", "已核对"],
          ["BG1208-15", "WO-1207-08", "检验", "FG0871", "1,860", "0", "中班", "待复核"]
        ]
      }
    ]
  },
  {
    key: "biz",
    name: "业务与机构账",
    desc: "客户跟进 · 销售订单 · 服务工单 · 合作合同",
    items: [
      {
        k: "follow",
        n: "客户跟进台账",
        cols: ["跟进单号", "客户名称", "联系人", "跟进时间", "跟进内容", "意向等级", "业务员"],
        rows: [
          ["GJ1208-07", "中山火炬母婴生活馆", "林老板", "12-08 10:20", "沟通商城入驻与商品上架", "高", "业务-小陈"],
          ["GJ1208-04", "东莞精密五金制造厂", "刘厂长", "12-07 15:40", "回访系统使用与培训需求", "中", "业务-小陈"],
          ["GJ1206-02", "邻里托育点", "陈主任", "12-06 11:10", "咨询长护险对接流程", "高", "业务-小周"]
        ]
      },
      {
        k: "order",
        n: "销售订单台账",
        cols: ["订单号", "客户", "商品/服务", "金额", "发货/服务状态", "售后", "经办人"],
        rows: [
          ["DD20261208012", "李**", "月子餐 ×3", "¥384", "待发货", "无", "商家运营"],
          ["DD20261208011", "陈**", "产褥垫 ×2、纸尿裤 ×1", "¥157", "待付款", "无", "商家运营"],
          ["DD20261207033", "吴**", "月子餐周调理 ×5", "¥740", "已完成", "无", "商家运营"]
        ]
      },
      {
        k: "wo",
        n: "服务工单台账",
        cols: ["工单号", "客户", "服务项目", "师傅", "预约时间", "完工状态", "结算状态"],
        rows: [
          ["GD20261208012", "王女士", "育儿嫂 · 钟点", "张阿姨", "今日 14:00—17:00", "待服务", "待结算"],
          ["GD20261208011", "刘女士", "上门催乳 · 单次", "李技师", "今日 16:00", "进行中", "待结算"],
          ["GD20261207028", "黄女士", "月子餐配送 · 每日", "配送组", "每日 07:30", "已完成", "已结算"]
        ]
      },
      {
        k: "bizcontract",
        n: "合作合同台账",
        cols: ["合同编号", "合作方", "合同金额", "履约节点", "到期日", "状态"],
        rows: [
          ["HT-2026-0118", "华南电器", "¥28,600", "按季度结算", "2027-03-31", "履约中"],
          ["HT-2026-0096", "东莞小家电", "¥42,000", "分批交付", "2027-01-15", "履约中"],
          ["HT-2026-0072", "中山母婴生活馆", "¥9,800", "框架合作", "2026-12-31", "即将到期"]
        ]
      }
    ]
  }
]

const LEDGER_PERIODS = [
  { period: "2026-12", status: "进行中", note: "", sort: 0 },
  { period: "2026-11", status: "已锁定", note: "只读，调整走调账凭证", sort: 1 },
  { period: "2026-10", status: "已归档", note: "可查询导出", sort: 2 }
]

interface DocTemplateSeed {
  readonly id: string
  readonly name: string
  readonly category: string
  readonly appliesTo: string
  readonly fields: ReadonlyArray<{ readonly label: string; readonly type: string }>
}

const DOC_TEMPLATES: ReadonlyArray<DocTemplateSeed> = [
  {
    id: "demo-tpl-1",
    name: "费用报销单",
    category: "财务账",
    appliesTo: "制单文员 / 审核会计 / 出纳",
    fields: ["单据号", "申请人", "工号", "事由", "金额", "部门", "附件", "状态"].map((label) => ({
      label,
      type: "text"
    }))
  },
  {
    id: "demo-tpl-2",
    name: "应收款台账",
    category: "财务账",
    appliesTo: "财务 / 业务",
    fields: ["单据号", "客户", "关联合同", "应收金额", "已收金额", "到期日", "经办人", "部门", "备注", "状态"].map(
      (label) => ({ label, type: "text" })
    )
  },
  {
    id: "demo-tpl-3",
    name: "员工档案台账",
    category: "人事账",
    appliesTo: "人事专员 / 人事主管",
    fields: [
      "工号",
      "姓名",
      "部门",
      "岗位",
      "入职日期",
      "状态",
      "身份证号",
      "联系电话",
      "紧急联系人",
      "劳动合同",
      "健康证",
      "备注"
    ].map((label) => ({ label, type: "text" }))
  },
  {
    id: "demo-tpl-4",
    name: "生产报工单",
    category: "仓库与生产账",
    appliesTo: "班组长 / 仓管 / 工人扫码",
    fields: ["报工号", "工单", "工序", "员工工号", "合格数", "不良数", "班次", "日期", "状态"].map(
      (label) => ({ label, type: "text" })
    )
  }
]

const COLLAB_ITEMS = [
  {
    id: "DD20261208012",
    type: "订单交付",
    dept: "业务 → 仓储 → 财务",
    cur: "待发货",
    next: "仓储拣货出库",
    owner: "仓管-张伟",
    wait: "2 小时 10 分",
    over: false,
    st: "进行中"
  },
  {
    id: "SH1207018",
    type: "售后回流",
    dept: "客服 → 仓储 → 质检 → 财务",
    cur: "退货质检",
    next: "质检判定 → 财务退款",
    owner: "质检员-陈刚",
    wait: "1 小时 20 分",
    over: false,
    st: "退货质检"
  },
  {
    id: "CG-20261208-02",
    type: "采购入库",
    dept: "采购 → 仓储 → 质检 → 财务",
    cur: "在途运输",
    next: "到货来料检验",
    owner: "采购-小赵",
    wait: "1 天",
    over: false,
    st: "进行中"
  },
  {
    id: "WO-1208-01",
    type: "生产报工",
    dept: "计划 → 生产 → 质检",
    cur: "组装报工",
    next: "通电测试放行",
    owner: "班长-周磊",
    wait: "40 分",
    over: false,
    st: "进行中"
  },
  {
    id: "CL1208002",
    type: "不良返工",
    dept: "质检 → 生产",
    cur: "返工中",
    next: "复检后入库",
    owner: "生产主管",
    wait: "3 小时",
    over: true,
    st: "进行中"
  },
  {
    id: "BX1208003",
    type: "费用报销",
    dept: "员工 → 主管 → 财务",
    cur: "待主管审核",
    next: "财务复核付款",
    owner: "主管-周磊",
    wait: "1 小时",
    over: false,
    st: "待审核"
  },
  {
    id: "HT-2026-0225",
    type: "合同会签",
    dept: "业务 → 财务 → 老板",
    cur: "待财务审核",
    next: "老板终审",
    owner: "财务-赵会计",
    wait: "2 天",
    over: true,
    st: "待审核"
  },
  {
    id: "ZD-1208-01",
    type: "跨部门借调",
    dept: "冲压车间 → 总装车间",
    cur: "待双方审批",
    next: "借入主管审批",
    owner: "借出主管-周磊",
    wait: "30 分",
    over: false,
    st: "待审核"
  }
]

interface ChatMessageSeed {
  readonly who: string
  readonly role: string
  readonly mine: boolean
  readonly t: string
  readonly text: string
}

interface ChatSeed {
  readonly id: string
  readonly type: string
  readonly name: string
  readonly members: number
  readonly doc: string
  readonly time: string
  readonly unread: number
  readonly msgs: ReadonlyArray<ChatMessageSeed>
}

const CHATS: ReadonlyArray<ChatSeed> = [
  {
    id: "g1",
    type: "群聊",
    name: "生产一车间协同群",
    members: 32,
    doc: "",
    time: "10:24",
    unread: 2,
    msgs: [
      { who: "周磊", role: "班长", mine: false, t: "09:58", text: "注塑机 3# PLC 通信已恢复，夜班产量正在补录" },
      { who: "李厂长", role: "生产主管", mine: false, t: "10:05", text: "@周磊 补录完把班组记录照片发群里，质检要复核" },
      { who: "我", role: "管理员", mine: true, t: "10:20", text: "收到，离线补录单 BG-1208-20 已提交复核" }
    ]
  },
  {
    id: "c1",
    type: "协作",
    name: "WO-1208-01 工单协同",
    members: 6,
    doc: "工单 WO-1208-01",
    time: "10:12",
    unread: 1,
    msgs: [
      { who: "王建国", role: "操作工", mine: false, t: "09:40", text: "B 型螺丝领料已到工位，可以继续投产" },
      { who: "我", role: "管理员", mine: true, t: "09:55", text: "@王建国 这批做完先报工，质检到岗后再放行" },
      { who: "陈刚", role: "质检员", mine: false, t: "10:12", text: "质检单 QC-1208-03 已关联本工单，稍后判定" }
    ]
  },
  {
    id: "c2",
    type: "协作",
    name: "DD20261208012 订单协同",
    members: 4,
    doc: "订单 DD20261208012",
    time: "09:30",
    unread: 0,
    msgs: [
      { who: "客服-小周", role: "客服", mine: false, t: "09:10", text: "客户催单，订单 DD20261208012 请优先发货" },
      { who: "仓管-刘大勇", role: "仓管", mine: false, t: "09:25", text: "货已拣出，等待打包出库" },
      { who: "我", role: "管理员", mine: true, t: "09:30", text: "出库后把物流单号同步到订单" }
    ]
  },
  {
    id: "d1",
    type: "私聊",
    name: "赵会计（财务）",
    members: 2,
    doc: "",
    time: "09:40",
    unread: 0,
    msgs: [
      { who: "赵会计", role: "财务", mine: false, t: "09:35", text: "报销单 BX-1208-04 的小票照片已补传，麻烦复核" },
      { who: "我", role: "管理员", mine: true, t: "09:40", text: "收到，今天内走完审批" }
    ]
  },
  {
    id: "n1",
    type: "公告",
    name: "公司公告 / 通知",
    members: 99,
    doc: "",
    time: "昨日",
    unread: 3,
    msgs: [
      { who: "行政", role: "公告", mine: false, t: "昨日 16:00", text: "12 月 10 日进行原料 + 成品全盘盘点，各部门提前整理库位" },
      { who: "人事", role: "公告", mine: false, t: "昨日 11:20", text: "本月培训：安全生产与消防演练，12-12 上午 9:00" }
    ]
  }
]

const OFFLINE_DEVICES = [
  { name: "车间打卡闸机", status: "离线", range: "一车间 32 人", last: "12-08 08:00 断网" },
  { name: "仓库扫码枪", status: "故障", range: "原料仓 / 成品仓", last: "12-08 10:20 损坏" },
  { name: "工位采集终端", status: "在线", range: "26 个点位 · 24 在线", last: "运行正常" },
  { name: "设备 PLC 采集", status: "离线", range: "注塑机 3#", last: "12-08 夜班 通信中断" },
  { name: "网关 / 网络", status: "部分中断", range: "一车间 / 原料仓", last: "12-08 08:00" }
]

const OFFLINE_RULES = [
  {
    key: "hr",
    dept: "人事考勤",
    off: "纸质签到表 / 手机离线打卡，保留签到记录",
    back: "考勤补卡 · 补录打卡记录",
    check: "人事主管",
    voucher: "签到表 / 考勤表照片"
  },
  {
    key: "fin",
    dept: "财务做账",
    off: "小票、收据、手写记账单先留存",
    back: "报销 / 流水 / 应收应付补录",
    check: "财务主管",
    voucher: "小票 / 收据 / 合同扫描件"
  },
  {
    key: "stock",
    dept: "仓储出入库",
    off: "手写入库 / 领料 / 出库单",
    back: "出入库补录，关联工单批次",
    check: "仓管主管 + 财务",
    voucher: "手写单据照片"
  },
  {
    key: "prod",
    dept: "生产报工",
    off: "班长手工记产量、不良数、设备读数",
    back: "报工 / 设备产量补录",
    check: "生产主管 + 质检",
    voucher: "班组记录 / 抄表照片"
  },
  {
    key: "biz",
    dept: "业务服务",
    off: "纸质工单签字、手写收据、拜访记录",
    back: "工单 / 订单 / 跟进补录",
    check: "主管 + 客服复核",
    voucher: "签字单据 / 收据照片"
  }
]

const OFFLINE_RECORDS = [
  { tab: "人事考勤", id: "KQ-1208-03", obj: "FG1023 张三 · 12-08 上班打卡", time: "12-08 08:00", cause: "车间断网，打卡机离线", voucher: "车间签到表照片 1 张", owner: "人事专员", st: "待补录" },
  { tab: "人事考勤", id: "KQ-1208-05", obj: "FG1187 张三 · 中班退卡", time: "12-08 21:40", cause: "扫码枪故障，无法打卡", voucher: "纸质考勤表照片 1 张", owner: "人事专员", st: "待复核" },
  { tab: "人事考勤", id: "QJ-1208-02", obj: "FG0871 李工 · 请假申请", time: "12-08 10:15", cause: "手机无信号，表单本地暂存", voucher: "离线草稿已保存", owner: "班组长", st: "待同步" },
  { tab: "财务做账", id: "BX-1208-04", obj: "车间劳保用品报销", time: "12-08 09:40", cause: "网络中断，小票先留存", voucher: "购物小票照片 2 张", owner: "财务-赵会计", st: "待补录" },
  { tab: "财务做账", id: "LS-1208-11", obj: "线下收款 ¥1,200", time: "12-08 15:20", cause: "支付通道暂不可用", voucher: "收款收据照片", owner: "出纳-小钱", st: "待补录" },
  { tab: "财务做账", id: "AR-1206-02", obj: "东莞小家电应收对账", time: "12-06", cause: "合同关联未同步", voucher: "合同扫描件", owner: "财务-赵会计", st: "待复核" },
  { tab: "仓储出入库", id: "RK-1208-07", obj: "ABS 颗粒 600 kg 入库", time: "12-08 10:05", cause: "仓管工位机离线", voucher: "手写入库单照片", owner: "仓管-刘大勇", st: "待补录" },
  { tab: "仓储出入库", id: "LL-1208-12", obj: "B 型螺丝 2,000 颗领料", time: "12-08 10:40", cause: "扫码枪损坏", voucher: "手写领料单照片", owner: "班组长", st: "待补录" },
  { tab: "仓储出入库", id: "CK-1208-04", obj: "A 型收纳盒 800 件出库", time: "12-08 16:10", cause: "仓库网络中断", voucher: "手写出库单照片", owner: "仓管-刘大勇", st: "待复核" },
  { tab: "生产报工", id: "BG-1208-20", obj: "WO-1208-01 装配 960 件", time: "12-08 白班", cause: "工位机离线，班长手工记录", voucher: "班组产量记录照片", owner: "生产主管", st: "待补录" },
  { tab: "生产报工", id: "BG-1208-19", obj: "WO-1207-08 检验 1,860 件", time: "12-08 中班", cause: "采集点位掉线，人工抄录", voucher: "检验记录照片", owner: "质检员", st: "待复核" },
  { tab: "生产报工", id: "SB-1208-03", obj: "注塑机 3# 产量 1,120 件", time: "12-08 夜班", cause: "设备 PLC 通信中断", voucher: "设备运行抄表照片", owner: "设备部", st: "待补录" },
  { tab: "业务服务", id: "GD-1208-13", obj: "王女士 · 育儿嫂钟点工单", time: "12-08 14:00", cause: "师傅手机无信号", voucher: "客户签字工单照片", owner: "调度-小周", st: "待补录" },
  { tab: "业务服务", id: "GJ-1208-09", obj: "中山母婴生活馆 跟进", time: "12-08 11:30", cause: "拜访现场无信号", voucher: "拜访记录照片", owner: "业务-小陈", st: "待补录" },
  { tab: "业务服务", id: "DD-1208-15", obj: "线下到店订单 ¥356", time: "12-08 17:00", cause: "收银系统离线", voucher: "手写收据照片", owner: "商家运营", st: "待复核" }
]

const COMPLETENESS_RECORDS = [
  { dept: "人事档案", pct: 92, total: 128, miss: 10, owner: "人事专员", items: ["3 人缺劳动合同", "2 人证件照缺失", "5 人未上传健康证"] },
  { dept: "财务单据", pct: 94, total: 326, miss: 6, owner: "财务-赵会计", items: ["4 张报销缺发票附件", "2 笔应收缺关联合同"] },
  { dept: "仓储物料", pct: 88, total: 540, miss: 12, owner: "仓管-刘大勇", items: ["6 种物料缺批次 / 库位", "4 个供应商缺档案", "2 项物料未设安全库存"] },
  { dept: "生产报工", pct: 96, total: 486, miss: 3, owner: "生产主管", items: ["3 条报工缺质检结果"] },
  { dept: "业务客户", pct: 81, total: 156, miss: 15, owner: "业务-小陈", items: ["9 个客户缺联系人 / 资质", "6 个客户近 30 天无跟进"] },
  { dept: "商品档案", pct: 89, total: 68, miss: 7, owner: "商家运营", items: ["4 个商品缺主图 / 规格", "3 个商品缺资质证照"] }
]

const REVIEWS = [
  {
    id: "demo-review-1",
    customerId: "demo-customer-wang",
    orderId: "demo-order-6-1",
    orderItemId: "demo-oi-6-1-1",
    productId: "demo-prod-001",
    rating: 5,
    content: "月子餐很准时，搭配也合理，家人很满意"
  },
  {
    id: "demo-review-2",
    customerId: "demo-customer-liu",
    orderId: "demo-order-6-19",
    orderItemId: "demo-oi-6-19-1",
    productId: "demo-prod-003",
    rating: 5,
    content: "产褥垫质量不错，送货快"
  },
  {
    id: "demo-review-3",
    customerId: "demo-customer-huang",
    orderId: "demo-order-6-11",
    orderItemId: "demo-oi-6-11-1",
    productId: "demo-prod-002",
    rating: 3,
    content: "鸡蛋有两枚破了，希望包装加固"
  },
  {
    id: "demo-review-4",
    customerId: "demo-customer-zhang",
    orderId: "demo-order-5-10",
    orderItemId: "demo-oi-5-10-1",
    productId: "demo-prod-004",
    rating: 2,
    content: "发货慢了一天，没提前告知"
  }
]

const REVIEW_REPLIES = [
  {
    id: "review-reply-1",
    reviewId: "demo-review-1",
    content: "感谢您的认可，我们会继续用心做好每一餐！",
    repliedBy: "张经理",
    createdOffsetMs: 3 * 3600000
  },
  {
    id: "review-reply-2",
    reviewId: "demo-review-2",
    content: "感谢支持，我们会继续保持品质与配送时效！",
    repliedBy: "张经理",
    createdOffsetMs: 20 * 3600000
  }
]

interface CampaignSeed {
  readonly id: string
  readonly name: string
  readonly type: "coupon" | "seckill" | "groupbuy" | "fullreduce"
  readonly status: "active" | "ended"
  readonly description: string
  readonly startOffsetDays: number
  readonly endOffsetDays: number
  readonly rule: Readonly<Record<string, unknown>>
  readonly participants: number
  readonly gmvCents: number
  readonly sort: number
}

const CAMPAIGNS: ReadonlyArray<CampaignSeed> = [
  {
    id: "demo-campaign-1",
    name: "满 99 减 10",
    type: "coupon",
    status: "active",
    description: "满 99 元可用，立减 10 元",
    startOffsetDays: -10,
    endOffsetDays: 20,
    rule: { thresholdCents: 9900, discountCents: 1000 },
    participants: 312,
    gmvCents: 1824000,
    sort: 0
  },
  {
    id: "demo-campaign-2",
    name: "月子餐限时 8 折",
    type: "seckill",
    status: "ended",
    description: "月子餐限时 8 折，每日限量",
    startOffsetDays: -9,
    endOffsetDays: -6,
    rule: {
      productId: "demo-prod-001",
      productName: "月子餐 · 三餐三点",
      discountBps: 2000,
      skuId: "demo-sku-001a",
      priceCents: 10240,
      limitPerUser: 1
    },
    participants: 126,
    gmvCents: 1286000,
    sort: 1
  },
  {
    id: "demo-campaign-3",
    name: "待产包 2 人拼团",
    type: "groupbuy",
    status: "active",
    description: "2 人成团，待产包拼团更划算",
    startOffsetDays: -2,
    endOffsetDays: 10,
    rule: {
      productId: "demo-prod-003",
      productName: "产褥垫 10 片装",
      groupSize: 2,
      priceCents: 4900
    },
    participants: 0,
    gmvCents: 0,
    sort: 2
  },
  {
    id: "demo-campaign-4",
    name: "满 200 减 30",
    type: "fullreduce",
    status: "active",
    description: "满 200 减 30，满 100 减 15",
    startOffsetDays: -5,
    endOffsetDays: 25,
    rule: {
      tiers: [
        { thresholdCents: 20000, discountCents: 3000 },
        { thresholdCents: 10000, discountCents: 1500 }
      ]
    },
    participants: 96,
    gmvCents: 732000,
    sort: 3
  },
  {
    id: "demo-campaign-5",
    name: "鲜鸡蛋限时秒杀",
    type: "seckill",
    status: "active",
    description: "本地鲜鸡蛋 30 枚限时秒杀",
    startOffsetDays: -1,
    endOffsetDays: 7,
    rule: {
      productId: "demo-prod-002",
      productName: "本地鲜鸡蛋 30 枚",
      priceCents: 1990,
      skuId: "demo-sku-002a",
      limitPerUser: 2
    },
    participants: 58,
    gmvCents: 0,
    sort: 4
  },
  {
    id: "demo-campaign-6",
    name: "新客 5 元代金券",
    type: "coupon",
    status: "active",
    description: "无门槛立减 5 元",
    startOffsetDays: -5,
    endOffsetDays: 25,
    rule: { thresholdCents: 0, discountCents: 500 },
    participants: 40,
    gmvCents: 0,
    sort: 5
  },
  {
    id: "demo-campaign-7",
    name: "母婴用品 9 折券",
    type: "coupon",
    status: "active",
    description: "满 50 元享 9 折",
    startOffsetDays: -5,
    endOffsetDays: 25,
    rule: { thresholdCents: 5000, discountBps: 1000 },
    participants: 20,
    gmvCents: 0,
    sort: 6
  }
]

const CAMPAIGN_TEMPLATES = [
  {
    id: "campaign-tpl-1",
    name: "满减券模板",
    type: "coupon",
    description: "满减券，可配置使用门槛与立减金额",
    rule: { thresholdCents: 9900, discountCents: 1000 },
    sort: 0
  },
  {
    id: "campaign-tpl-2",
    name: "限时秒杀模板",
    type: "seckill",
    description: "限时特价秒杀，可配置活动库存与限购数量",
    rule: { discountBps: 2000, limitPerUser: 1 },
    sort: 1
  },
  {
    id: "campaign-tpl-3",
    name: "拼团模板",
    type: "groupbuy",
    description: "多人成团，可配置成团人数与拼团价",
    rule: { groupSize: 2, priceCents: 4900 },
    sort: 2
  },
  {
    id: "campaign-tpl-4",
    name: "满减满赠模板",
    type: "fullreduce",
    description: "满额立减，可配置多档阶梯",
    rule: { tiers: [{ thresholdCents: 20000, discountCents: 3000 }] },
    sort: 3
  }
]

const SUPPLIERS = [
  { id: "demo-sup-1", name: "火炬生鲜站", category: "生鲜", terms: "月结 30 天", rating: "4.8", status: "正常", sort: 0 },
  { id: "demo-sup-2", name: "广州母婴用品商行", category: "母婴用品", terms: "预付 30%", rating: "4.6", status: "正常", sort: 1 },
  { id: "demo-sup-3", name: "东莞母婴供应链", category: "纸尿裤", terms: "账期超 15 天", rating: "4.2", status: "待对账", sort: 2 }
]

interface ContractSeed {
  readonly id: string
  readonly contractNo: string
  readonly counterparty: string
  readonly contractType: string
  readonly amountCents: number
  readonly signMethod: "电子签" | "纸质"
  readonly status: string
  readonly quotaReserved: boolean
  readonly effectiveOffsetDays: number
  readonly expiresOffsetDays: number
  readonly signedOffsetDays: number | null
  readonly sort: number
}

const CONTRACTS: ReadonlyArray<ContractSeed> = [
  { id: "demo-contract-1", contractNo: "HT-2026-0182", counterparty: "火炬生鲜站", contractType: "采购合同", amountCents: 8640000, signMethod: "电子签", status: "active", quotaReserved: true, effectiveOffsetDays: -30, expiresOffsetDays: 335, signedOffsetDays: -28, sort: 0 },
  { id: "demo-contract-2", contractNo: "HT-2026-0181", counterparty: "广州母婴用品商行", contractType: "年度框架", amountCents: 21000000, signMethod: "电子签", status: "boss_review", quotaReserved: true, effectiveOffsetDays: -5, expiresOffsetDays: 360, signedOffsetDays: null, sort: 1 },
  { id: "demo-contract-3", contractNo: "HT-2026-0176", counterparty: "东莞母婴供应链", contractType: "采购合同", amountCents: 4200000, signMethod: "纸质", status: "active", quotaReserved: false, effectiveOffsetDays: -90, expiresOffsetDays: 18, signedOffsetDays: -90, sort: 2 },
  { id: "demo-contract-4", contractNo: "HT-2026-0175", counterparty: "中山包装材料厂", contractType: "采购合同", amountCents: 1260000, signMethod: "电子签", status: "active", quotaReserved: true, effectiveOffsetDays: -60, expiresOffsetDays: 200, signedOffsetDays: -58, sort: 3 },
  { id: "demo-contract-5", contractNo: "HT-2026-0170", counterparty: "火炬物流", contractType: "配送服务合同", amountCents: 3600000, signMethod: "电子签", status: "active", quotaReserved: true, effectiveOffsetDays: -45, expiresOffsetDays: 150, signedOffsetDays: -44, sort: 4 },
  { id: "demo-contract-6", contractNo: "HT-2026-0168", counterparty: "广州母婴用品商行", contractType: "采购合同", amountCents: 5880000, signMethod: "电子签", status: "active", quotaReserved: true, effectiveOffsetDays: -30, expiresOffsetDays: 280, signedOffsetDays: -29, sort: 5 },
  { id: "demo-contract-7", contractNo: "HT-2026-0165", counterparty: "中山冷链仓储", contractType: "仓储服务合同", amountCents: 2400000, signMethod: "纸质", status: "active", quotaReserved: false, effectiveOffsetDays: -90, expiresOffsetDays: 240, signedOffsetDays: -88, sort: 6 },
  { id: "demo-contract-8", contractNo: "HT-2026-0183", counterparty: "广东优品供应链", contractType: "采购合同", amountCents: 1980000, signMethod: "电子签", status: "pending_sign", quotaReserved: true, effectiveOffsetDays: -1, expiresOffsetDays: 300, signedOffsetDays: null, sort: 7 }
]

const CONTRACT_EVENTS = [
  { contractId: "demo-contract-1", action: "起草", detail: "采购合同起草完成，提交部门会签", actorName: "张经理", offsetDays: -31 },
  { contractId: "demo-contract-1", action: "部门会签通过", detail: "采购与财务会签通过", actorName: "赵会计", offsetDays: -30 },
  { contractId: "demo-contract-1", action: "电子签归档", detail: "双方电子签完成，合同自动生效", actorName: "张经理", offsetDays: -28 },
  { contractId: "demo-contract-2", action: "起草", detail: "年度框架协议起草完成", actorName: "张经理", offsetDays: -6 },
  { contractId: "demo-contract-2", action: "提交会签", detail: "业务 / 采购 → 部门负责人会签通过，待老板终审", actorName: "张经理", offsetDays: -5 },
  { contractId: "demo-contract-3", action: "纸质归档", detail: "纸质合同扫描件已上传归档", actorName: "张经理", offsetDays: -88 },
  { contractId: "demo-contract-4", action: "电子签归档", detail: "双方电子签完成，合同自动生效", actorName: "张经理", offsetDays: -58 },
  { contractId: "demo-contract-5", action: "电子签归档", detail: "双方电子签完成，合同自动生效", actorName: "张经理", offsetDays: -44 },
  { contractId: "demo-contract-6", action: "电子签归档", detail: "双方电子签完成，合同自动生效", actorName: "张经理", offsetDays: -29 },
  { contractId: "demo-contract-7", action: "纸质归档", detail: "纸质合同扫描件已上传归档", actorName: "张经理", offsetDays: -88 },
  { contractId: "demo-contract-8", action: "老板终审通过", detail: "终审通过，已发起电子签，等待对方签署", actorName: "张经理", offsetDays: -1 }
]

const CONTRACT_TEMPLATES = [
  { id: "contract-tpl-1", name: "采购合同模板", contractType: "采购合同", description: "标准采购合同，含品名、数量、单价、交付与账期条款", sort: 0 },
  { id: "contract-tpl-2", name: "年度框架协议模板", contractType: "年度框架", description: "年度采购框架协议，约定年度额度与结算方式", sort: 1 },
  { id: "contract-tpl-3", name: "配送服务合同模板", contractType: "配送服务", description: "同城配送服务合同，约定配送时效与赔付标准", sort: 2 }
]

const PURCHASES = [
  {
    id: "demo-purchase-1",
    purchaseNo: "CG1208002",
    material: "产褥垫（10 片装）",
    quantityLabel: "500 包",
    supplierId: "demo-sup-2",
    supplierName: "广州母婴用品商行",
    contractId: "demo-contract-2",
    contractNo: "HT-2026-0181",
    status: "待审核",
    tracking: "",
    inboundNote: "",
    amountCents: 2450000,
    sort: 0
  },
  {
    id: "demo-purchase-2",
    purchaseNo: "CG1208001",
    material: "鲜鸡蛋（30 枚装）",
    quantityLabel: "300 箱",
    supplierId: "demo-sup-1",
    supplierName: "火炬生鲜站",
    contractId: "demo-contract-1",
    contractNo: "HT-2026-0182",
    status: "进行中",
    tracking: "运输中 · 预计明日到货",
    inboundNote: "",
    amountCents: 1350000,
    sort: 1
  },
  {
    id: "demo-purchase-3",
    purchaseNo: "CG1207009",
    material: "纸尿裤 NB 码",
    quantityLabel: "200 包",
    supplierId: "demo-sup-3",
    supplierName: "东莞母婴供应链",
    contractId: "demo-contract-3",
    contractNo: "HT-2026-0176",
    status: "已完成",
    tracking: "",
    inboundNote: "已入库",
    amountCents: 980000,
    sort: 2
  }
]

const SETTINGS_QUALIFICATIONS = [
  { id: "demo-qual-1", name: "营业执照", statusLabel: "已通过 · 2026-08-12", note: "", tone: "ok", sort: 0 },
  { id: "demo-qual-2", name: "食品经营许可证", statusLabel: "已通过 · 2026-09-03", note: "", tone: "ok", sort: 1 },
  { id: "demo-qual-3", name: "母婴服务备案", statusLabel: "待补充 · 影响上门服务展示", note: "", tone: "warn", sort: 2 }
]

const PAYSLIPS = [
  {
    id: "demo-payslip-admin-10",
    userId: "demo-zhongshan-admin",
    month: "10 月",
    baseCents: 380000,
    pieceCents: 74000,
    overtimeCents: 0,
    allowanceCents: 18000,
    deductionCents: 54000,
    grossCents: 428000,
    netCents: 374000,
    sort: 0
  },
  {
    id: "demo-payslip-admin-11",
    userId: "demo-zhongshan-admin",
    month: "11 月",
    baseCents: 380000,
    pieceCents: 112000,
    overtimeCents: 12000,
    allowanceCents: 18000,
    deductionCents: 56000,
    grossCents: 510000,
    netCents: 454000,
    sort: 1
  },
  {
    id: "demo-payslip-admin-12",
    userId: "demo-zhongshan-admin",
    month: "12 月",
    baseCents: 380000,
    pieceCents: 86000,
    overtimeCents: 0,
    allowanceCents: 18000,
    deductionCents: 57600,
    grossCents: 484000,
    netCents: 426400,
    sort: 2
  },
  {
    id: "demo-payslip-order-12",
    userId: "demo-zhongshan-order",
    month: "12 月",
    baseCents: 320000,
    pieceCents: 42000,
    overtimeCents: 0,
    allowanceCents: 12000,
    deductionCents: 41000,
    grossCents: 374000,
    netCents: 333000,
    sort: 0
  },
  {
    id: "demo-payslip-goods-12",
    userId: "demo-zhongshan-goods",
    month: "12 月",
    baseCents: 330000,
    pieceCents: 38000,
    overtimeCents: 0,
    allowanceCents: 12000,
    deductionCents: 42000,
    grossCents: 380000,
    netCents: 338000,
    sort: 0
  },
  {
    id: "demo-payslip-support-12",
    userId: "demo-zhongshan-support",
    month: "12 月",
    baseCents: 310000,
    pieceCents: 28000,
    overtimeCents: 0,
    allowanceCents: 12000,
    deductionCents: 39000,
    grossCents: 350000,
    netCents: 311000,
    sort: 0
  },
  {
    id: "demo-payslip-finance-12",
    userId: "demo-zhongshan-finance",
    month: "12 月",
    baseCents: 420000,
    pieceCents: 30000,
    overtimeCents: 0,
    allowanceCents: 15000,
    deductionCents: 52000,
    grossCents: 465000,
    netCents: 413000,
    sort: 0
  }
]

const findColumnIndex = (
  cols: ReadonlyArray<string>,
  keywords: ReadonlyArray<string>
): number => cols.findIndex((col) => keywords.some((keyword) => col.includes(keyword)))

const parseAmountCents = (cells: ReadonlyArray<string>): number => {
  const cell = cells.find((item) => /^-?¥/.test(item))
  if (cell === undefined) return 0
  const numeric = cell.replace(/[¥,]/g, "")
  const value = Number.parseFloat(numeric)
  return Number.isFinite(value) ? Math.round(value * 100) : 0
}

export const seedMerchantDemo = (
  sql: SqlClient.SqlClient,
  nowMs: number
): Effect.Effect<void, unknown> =>
  Effect.gen(function*() {
    yield* sql`
      INSERT INTO tenants (id, slug, name, kind, status, provision_key, created_at_ms, updated_at_ms)
      VALUES (
        ${TENANT_ID}, ${"zhongshan-muying"}, ${"中山火炬母婴生活馆"}, ${"merchant"},
        ${"active"}, NULL, ${nowMs}, ${nowMs}
      )
      ON CONFLICT (id) DO UPDATE SET
        slug = EXCLUDED.slug,
        name = EXCLUDED.name,
        kind = EXCLUDED.kind,
        status = EXCLUDED.status,
        provision_key = EXCLUDED.provision_key,
        updated_at_ms = EXCLUDED.updated_at_ms
    `

    yield* sql`
      INSERT INTO shop_profiles (
        tenant_id, display_name, logo_url, announcement, updated_by, created_at_ms, updated_at_ms
      ) VALUES (
        ${TENANT_ID}, ${"中山火炬母婴生活馆"}, NULL,
        ${"「今日 17:00 前下单当日达」"}, ${"seed"}, ${nowMs}, ${nowMs}
      )
      ON CONFLICT (tenant_id) DO UPDATE SET
        display_name = EXCLUDED.display_name,
        announcement = EXCLUDED.announcement,
        updated_by = EXCLUDED.updated_by,
        updated_at_ms = EXCLUDED.updated_at_ms
    `

    for (const account of DEMO_ACCOUNTS) {
      const email = `${account.username}@foxmall.test`
      const rolesJson = JSON.stringify([account.role])
      yield* sql`
        INSERT INTO users (id, tenant_id, subject, email, name, roles, created_at_ms)
        VALUES (
          ${account.userId}, ${TENANT_ID}, ${account.subject}, ${email}, ${account.name},
          ${rolesJson}::jsonb, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          tenant_id = EXCLUDED.tenant_id,
          subject = EXCLUDED.subject,
          email = EXCLUDED.email,
          name = EXCLUDED.name,
          roles = EXCLUDED.roles
      `
      yield* sql`
        INSERT INTO mock_idp_identities (
          id, tenant_id, username, password_hash, subject, email, name, roles, created_at_ms, disabled
        ) VALUES (
          ${account.identityId}, ${TENANT_ID}, ${account.username}, ${PASSWORD_HASH},
          ${account.subject}, ${email}, ${account.name}, ${rolesJson}::jsonb, ${nowMs},
          ${account.disabled}
        )
        ON CONFLICT (id) DO UPDATE SET
          tenant_id = EXCLUDED.tenant_id,
          username = EXCLUDED.username,
          password_hash = EXCLUDED.password_hash,
          subject = EXCLUDED.subject,
          email = EXCLUDED.email,
          name = EXCLUDED.name,
          roles = EXCLUDED.roles,
          disabled = EXCLUDED.disabled
      `
      yield* sql`
        INSERT INTO merchant_subaccounts (
          id, tenant_id, user_id, name, username, role, status, created_at_ms, updated_at_ms
        ) VALUES (
          ${`sub-demo-zhongshan-${account.key}`}, ${TENANT_ID}, ${account.userId},
          ${account.name}, ${account.username}, ${account.role},
          ${account.disabled ? "disabled" : "active"}, ${nowMs}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          tenant_id = EXCLUDED.tenant_id,
          user_id = EXCLUDED.user_id,
          name = EXCLUDED.name,
          username = EXCLUDED.username,
          role = EXCLUDED.role,
          status = EXCLUDED.status,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    for (const staff of DEMO_STAFF_PROFILES) {
      yield* sql`
        INSERT INTO merchant_staff_profiles (
          id, tenant_id, user_id, name, employee_no, dept, position, joined_at,
          employment_type, completeness_pct, phone, emergency_contact, bank_card, id_docs,
          created_at_ms, updated_at_ms
        ) VALUES (
          ${`staff-${staff.userId}`}, ${TENANT_ID}, ${staff.userId}, ${staff.name},
          ${staff.employeeNo}, ${staff.dept}, ${staff.position}, ${"2026-12-01"},
          ${staff.employmentType}, ${staff.completenessPct}, ${staff.phone},
          ${staff.emergencyContact}, ${staff.bankCard}, ${staff.idDocs}, ${nowMs}, ${nowMs}
        )
        ON CONFLICT (tenant_id, user_id) DO UPDATE SET
          name = EXCLUDED.name,
          employee_no = EXCLUDED.employee_no,
          dept = EXCLUDED.dept,
          position = EXCLUDED.position,
          joined_at = EXCLUDED.joined_at,
          employment_type = EXCLUDED.employment_type,
          completeness_pct = EXCLUDED.completeness_pct,
          phone = EXCLUDED.phone,
          emergency_contact = EXCLUDED.emergency_contact,
          bank_card = EXCLUDED.bank_card,
          id_docs = EXCLUDED.id_docs,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    for (const customer of DEMO_CUSTOMERS) {
      const rolesJson = JSON.stringify(["customer"])
      yield* sql`
        INSERT INTO users (id, tenant_id, subject, email, name, roles, created_at_ms)
        VALUES (
          ${customer.id}, ${PLATFORM_TENANT_ID}, ${`sub_${customer.id}`},
          ${`${customer.id}@foxmall.test`}, ${customer.name}, ${rolesJson}::jsonb, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          tenant_id = EXCLUDED.tenant_id,
          subject = EXCLUDED.subject,
          email = EXCLUDED.email,
          name = EXCLUDED.name,
          roles = EXCLUDED.roles
      `
    }

    for (const category of DEMO_CATEGORIES) {
      yield* sql`
        INSERT INTO categories (
          id, parent_id, slug, name, sort, active, created_at_ms, updated_at_ms
        ) VALUES (
          ${category.id}, ${category.parentId}, ${category.slug}, ${category.name},
          ${category.sort}, true, ${nowMs}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          parent_id = EXCLUDED.parent_id,
          slug = EXCLUDED.slug,
          name = EXCLUDED.name,
          sort = EXCLUDED.sort,
          active = EXCLUDED.active,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    const warehouses = [
      { id: WAREHOUSE_ID, code: "WH-DEFAULT", name: "默认仓" },
      { id: "demo-zhongshan-wh-2", code: "WH-2", name: "成品仓 A" }
    ]
    for (const warehouse of warehouses) {
      yield* sql`
        INSERT INTO warehouses (id, tenant_id, code, name, created_at_ms)
        VALUES (${warehouse.id}, ${TENANT_ID}, ${warehouse.code}, ${warehouse.name}, ${nowMs})
        ON CONFLICT (id) DO UPDATE SET
          tenant_id = EXCLUDED.tenant_id,
          code = EXCLUDED.code,
          name = EXCLUDED.name
      `
    }

    for (let i = 0; i < demoProducts.length; i++) {
      const product = demoProducts[i]
      if (product === undefined) continue
      const createdAtMs = nowMs - (demoProducts.length - i) * 3600000
      const updatedAtMs = nowMs - Math.max(0, 20 - i) * 60000
      yield* sql`
        INSERT INTO products (
          id, tenant_id, title, description, status, review_note, idempotency_key,
          category_id, created_at_ms, updated_at_ms
        ) VALUES (
          ${product.id}, ${TENANT_ID}, ${product.title}, ${product.description},
          ${product.status}, NULL, ${`seed:${product.id}`}, ${product.categoryId},
          ${createdAtMs}, ${updatedAtMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          title = EXCLUDED.title,
          description = EXCLUDED.description,
          status = EXCLUDED.status,
          review_note = EXCLUDED.review_note,
          idempotency_key = EXCLUDED.idempotency_key,
          category_id = EXCLUDED.category_id,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    for (const sku of demoSkus) {
      yield* sql`
        INSERT INTO skus (
          id, tenant_id, product_id, code, name, price_cents, currency, status,
          created_at_ms, updated_at_ms
        ) VALUES (
          ${sku.id}, ${TENANT_ID}, ${sku.productId}, ${sku.code}, ${sku.name},
          ${sku.priceCents}, ${"CNY"}, ${sku.status}, ${nowMs}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          product_id = EXCLUDED.product_id,
          code = EXCLUDED.code,
          name = EXCLUDED.name,
          price_cents = EXCLUDED.price_cents,
          currency = EXCLUDED.currency,
          status = EXCLUDED.status,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    for (const stock of demoStock) {
      yield* sql`
        INSERT INTO inventory (tenant_id, sku_id, warehouse_id, on_hand, reserved, available)
        VALUES (${TENANT_ID}, ${stock.skuId}, ${WAREHOUSE_ID}, ${stock.qty}, ${0}, ${stock.qty})
        ON CONFLICT (tenant_id, sku_id, warehouse_id) DO UPDATE SET
          on_hand = EXCLUDED.on_hand,
          reserved = EXCLUDED.reserved,
          available = EXCLUDED.available
      `
    }

    const orders = buildDemoOrders(nowMs)
    const orderById = new Map(orders.map((order) => [order.id, order] as const))
    const customerById = new Map(DEMO_CUSTOMERS.map((customer) => [customer.id, customer] as const))

    for (const order of orders) {
      const customer = customerById.get(order.customerId)
      const paid = PAID_STATUSES.includes(order.status)
      const commissionCents = paid ? Math.round(order.payableCents * 0.03) : 0
      const paidCents = paid ? order.payableCents : 0
      const updatedAtMs = paid && order.paidAtMs !== null ? order.paidAtMs : order.createdAtMs
      yield* sql`
        INSERT INTO orders (
          id, tenant_id, order_no, customer_id, cart_id, status, currency,
          subtotal_cents, discount_cents, payable_cents, paid_cents, commission_cents,
          refunded_cents, refunded_commission_cents, refunded_receivable_cents,
          coupon_code, pre_refund_status, cancel_reason, idempotency_key,
          created_at_ms, updated_at_ms, paid_at_ms,
          address_recipient, address_phone, address_province, address_city,
          address_district, address_detail
        ) VALUES (
          ${order.id}, ${TENANT_ID}, ${order.orderNo}, ${order.customerId}, NULL,
          ${order.status}, ${"CNY"}, ${order.payableCents}, ${0}, ${order.payableCents},
          ${paidCents}, ${commissionCents}, ${0}, ${0}, ${0}, NULL, NULL,
          ${order.cancelReason}, ${`seed:order:${order.id}`}, ${order.createdAtMs},
          ${updatedAtMs}, ${order.paidAtMs},
          ${customer?.name ?? "客户"}, ${customer?.phone ?? "138****0000"},
          ${"广东省"}, ${"中山市"}, ${"火炬开发区"}, ${"康乐大道 12 号 3 栋 502"}
        )
        ON CONFLICT (id) DO UPDATE SET
          order_no = EXCLUDED.order_no,
          customer_id = EXCLUDED.customer_id,
          status = EXCLUDED.status,
          subtotal_cents = EXCLUDED.subtotal_cents,
          discount_cents = EXCLUDED.discount_cents,
          payable_cents = EXCLUDED.payable_cents,
          paid_cents = EXCLUDED.paid_cents,
          commission_cents = EXCLUDED.commission_cents,
          refunded_cents = EXCLUDED.refunded_cents,
          refunded_commission_cents = EXCLUDED.refunded_commission_cents,
          refunded_receivable_cents = EXCLUDED.refunded_receivable_cents,
          coupon_code = EXCLUDED.coupon_code,
          pre_refund_status = EXCLUDED.pre_refund_status,
          cancel_reason = EXCLUDED.cancel_reason,
          idempotency_key = EXCLUDED.idempotency_key,
          created_at_ms = EXCLUDED.created_at_ms,
          updated_at_ms = EXCLUDED.updated_at_ms,
          paid_at_ms = EXCLUDED.paid_at_ms,
          address_recipient = EXCLUDED.address_recipient,
          address_phone = EXCLUDED.address_phone,
          address_province = EXCLUDED.address_province,
          address_city = EXCLUDED.address_city,
          address_district = EXCLUDED.address_district,
          address_detail = EXCLUDED.address_detail
      `

      const orderKey = order.id.slice("demo-order-".length)
      for (let i = 0; i < order.items.length; i++) {
        const item = order.items[i]
        if (item === undefined) continue
        const info = skuLookup.get(item.skuId)
        if (info === undefined) continue
        yield* sql`
          INSERT INTO order_items (
            id, tenant_id, order_id, sku_id, warehouse_id, qty, unit_price_cents,
            product_title, sku_name, restocked, created_at_ms
          ) VALUES (
            ${`demo-oi-${orderKey}-${i + 1}`}, ${TENANT_ID}, ${order.id}, ${item.skuId},
            ${WAREHOUSE_ID}, ${item.qty}, ${info.unitPrice}, ${info.title},
            ${info.skuName}, false, ${order.createdAtMs}
          )
          ON CONFLICT (id) DO UPDATE SET
            order_id = EXCLUDED.order_id,
            sku_id = EXCLUDED.sku_id,
            warehouse_id = EXCLUDED.warehouse_id,
            qty = EXCLUDED.qty,
            unit_price_cents = EXCLUDED.unit_price_cents,
            product_title = EXCLUDED.product_title,
            sku_name = EXCLUDED.sku_name,
            restocked = EXCLUDED.restocked,
            created_at_ms = EXCLUDED.created_at_ms
        `
      }
    }

    for (const request of REFUND_REQUESTS) {
      const order = orderById.get(request.orderId)
      const customerId = order?.customerId ?? "demo-customer-wang"
      const createdAtMs = nowMs - request.createdOffsetMs
      const decidedAtMs = request.decidedOffsetMs === null ? null : nowMs - request.decidedOffsetMs
      const decidedBy =
        request.status === "approved" ? "staff-demo-zhongshan-finance" : null
      const decisionNote = request.status === "approved" ? "已同意退款" : null
      yield* sql`
        INSERT INTO refund_requests (
          id, tenant_id, order_id, customer_id, amount_cents, reason, status,
          decision_note, decided_by, decided_at_ms, refund_id, idempotency_key,
          created_at_ms, updated_at_ms
        ) VALUES (
          ${request.id}, ${TENANT_ID}, ${request.orderId}, ${customerId},
          ${request.amountCents}, ${request.reason}, ${request.status},
          ${decisionNote}, ${decidedBy}, ${decidedAtMs}, NULL,
          ${`seed:refund-request:${request.id}`}, ${createdAtMs},
          ${decidedAtMs ?? createdAtMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          order_id = EXCLUDED.order_id,
          customer_id = EXCLUDED.customer_id,
          amount_cents = EXCLUDED.amount_cents,
          reason = EXCLUDED.reason,
          status = EXCLUDED.status,
          decision_note = EXCLUDED.decision_note,
          decided_by = EXCLUDED.decided_by,
          decided_at_ms = EXCLUDED.decided_at_ms,
          refund_id = EXCLUDED.refund_id,
          idempotency_key = EXCLUDED.idempotency_key,
          created_at_ms = EXCLUDED.created_at_ms,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    for (let i = 0; i < DEMO_TODOS.length; i++) {
      const todo = DEMO_TODOS[i]
      if (todo === undefined) continue
      yield* sql`
        INSERT INTO merchant_todos (
          id, tenant_id, icon, title, detail, time_label, done, sort, created_at_ms, updated_at_ms
        ) VALUES (
          ${todo.id}, ${TENANT_ID}, ${todo.icon}, ${todo.title}, ${todo.detail},
          ${todo.timeLabel}, false, ${i}, ${nowMs}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          icon = EXCLUDED.icon,
          title = EXCLUDED.title,
          detail = EXCLUDED.detail,
          time_label = EXCLUDED.time_label,
          done = EXCLUDED.done,
          sort = EXCLUDED.sort,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    for (let i = 0; i < DEMO_HOT_PRODUCTS.length; i++) {
      const hot = DEMO_HOT_PRODUCTS[i]
      if (hot === undefined) continue
      yield* sql`
        INSERT INTO merchant_dashboard_hot_products (
          id, tenant_id, product_id, name, sku_label, category, today_sales,
          stock_label, status, sort, created_at_ms
        ) VALUES (
          ${hot.id}, ${TENANT_ID}, ${hot.productId}, ${hot.name}, ${hot.skuLabel},
          ${hot.category}, ${hot.todaySales}, ${hot.stockLabel}, ${hot.status},
          ${i}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          product_id = EXCLUDED.product_id,
          name = EXCLUDED.name,
          sku_label = EXCLUDED.sku_label,
          category = EXCLUDED.category,
          today_sales = EXCLUDED.today_sales,
          stock_label = EXCLUDED.stock_label,
          status = EXCLUDED.status,
          sort = EXCLUDED.sort
      `
    }

    const kpiSortByScope = new Map<string, number>()
    for (const card of KPI_CARDS) {
      const sort = kpiSortByScope.get(card.scope) ?? 0
      kpiSortByScope.set(card.scope, sort + 1)
      yield* sql`
        INSERT INTO merchant_kpi_cards (
          id, tenant_id, scope, "key", label, value, "desc", sort, created_at_ms, updated_at_ms
        ) VALUES (
          ${`kpi-${card.scope}-${card.key}`}, ${TENANT_ID}, ${card.scope}, ${card.key},
          ${card.label}, ${card.value}, ${card.desc}, ${sort}, ${nowMs}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          scope = EXCLUDED.scope,
          "key" = EXCLUDED."key",
          label = EXCLUDED.label,
          value = EXCLUDED.value,
          "desc" = EXCLUDED."desc",
          sort = EXCLUDED.sort,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    const distSortByScope = new Map<string, number>()
    for (const stat of DISTRIBUTION_STATS) {
      const sort = distSortByScope.get(stat.scope) ?? 0
      distSortByScope.set(stat.scope, sort + 1)
      const scopeId = stat.scope.replace(".", "-")
      yield* sql`
        INSERT INTO merchant_distribution_stats (
          id, tenant_id, scope, label, pct, count, sort, created_at_ms, updated_at_ms
        ) VALUES (
          ${`dist-${scopeId}-${sort + 1}`}, ${TENANT_ID}, ${stat.scope}, ${stat.label},
          ${stat.pct}, ${stat.count}, ${sort}, ${nowMs}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          scope = EXCLUDED.scope,
          label = EXCLUDED.label,
          pct = EXCLUDED.pct,
          count = EXCLUDED.count,
          sort = EXCLUDED.sort,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    const staffRequests = [
      { id: "demo-req-1", type: "事假", period: "12-09 全天", duration: "1 天", status: "待审核", offsetHours: 2 },
      { id: "demo-req-2", type: "补卡", period: "12-08 08:30", duration: "上班卡", status: "待审核", offsetHours: 5 },
      { id: "demo-req-3", type: "年假", period: "12-15 至 12-16", duration: "2 天", status: "已通过", offsetHours: 30 }
    ]
    for (const request of staffRequests) {
      yield* sql`
        INSERT INTO merchant_staff_requests (
          id, tenant_id, user_id, type, period, duration, status, created_at_ms, updated_at_ms
        ) VALUES (
          ${request.id}, ${TENANT_ID}, ${"demo-zhongshan-admin"}, ${request.type},
          ${request.period}, ${request.duration}, ${request.status},
          ${nowMs - request.offsetHours * 3600000}, ${nowMs - request.offsetHours * 3600000}
        )
        ON CONFLICT (id) DO UPDATE SET
          user_id = EXCLUDED.user_id,
          type = EXCLUDED.type,
          period = EXCLUDED.period,
          duration = EXCLUDED.duration,
          status = EXCLUDED.status,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    const staffExpenses = [
      { id: "demo-exp-1", docNo: "BX1208003", reason: "车间劳保用品", amountCents: 86000, status: "待审核", offsetHours: 4 },
      { id: "demo-exp-2", docNo: "BX1207012", reason: "招聘会物料", amountCents: 32000, status: "已付款", offsetHours: 48 }
    ]
    for (const expense of staffExpenses) {
      yield* sql`
        INSERT INTO merchant_staff_expenses (
          id, tenant_id, user_id, doc_no, reason, amount_cents, status, created_at_ms, updated_at_ms
        ) VALUES (
          ${expense.id}, ${TENANT_ID}, ${"demo-zhongshan-admin"}, ${expense.docNo},
          ${expense.reason}, ${expense.amountCents}, ${expense.status},
          ${nowMs - expense.offsetHours * 3600000}, ${nowMs - expense.offsetHours * 3600000}
        )
        ON CONFLICT (id) DO UPDATE SET
          user_id = EXCLUDED.user_id,
          doc_no = EXCLUDED.doc_no,
          reason = EXCLUDED.reason,
          amount_cents = EXCLUDED.amount_cents,
          status = EXCLUDED.status,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    for (const payslip of PAYSLIPS) {
      yield* sql`
        INSERT INTO merchant_payslips (
          id, tenant_id, user_id, month, base_cents, piece_cents, overtime_cents,
          allowance_cents, deduction_cents, gross_cents, net_cents, sort, created_at_ms
        ) VALUES (
          ${payslip.id}, ${TENANT_ID}, ${payslip.userId}, ${payslip.month},
          ${payslip.baseCents}, ${payslip.pieceCents}, ${payslip.overtimeCents},
          ${payslip.allowanceCents}, ${payslip.deductionCents}, ${payslip.grossCents},
          ${payslip.netCents}, ${payslip.sort}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          user_id = EXCLUDED.user_id,
          month = EXCLUDED.month,
          base_cents = EXCLUDED.base_cents,
          piece_cents = EXCLUDED.piece_cents,
          overtime_cents = EXCLUDED.overtime_cents,
          allowance_cents = EXCLUDED.allowance_cents,
          deduction_cents = EXCLUDED.deduction_cents,
          gross_cents = EXCLUDED.gross_cents,
          net_cents = EXCLUDED.net_cents,
          sort = EXCLUDED.sort
      `
    }

    yield* sql`
      INSERT INTO merchant_contract_quota (tenant_id, total, used, updated_at_ms)
      VALUES (${TENANT_ID}, ${300}, ${114}, ${nowMs})
      ON CONFLICT (tenant_id) DO UPDATE SET
        total = EXCLUDED.total,
        used = EXCLUDED.used,
        updated_at_ms = EXCLUDED.updated_at_ms
    `

    for (let i = 0; i < COMPLETENESS_RECORDS.length; i++) {
      const record = COMPLETENESS_RECORDS[i]
      if (record === undefined) continue
      yield* sql`
        INSERT INTO merchant_completeness_records (
          id, tenant_id, dept, owner, metric_pct, total_count, pending_count,
          items, sort, created_at_ms, updated_at_ms
        ) VALUES (
          ${`comp-rec-${i + 1}`}, ${TENANT_ID}, ${record.dept}, ${record.owner},
          ${record.pct}, ${record.total}, ${record.miss}, ${JSON.stringify(record.items)}::jsonb,
          ${i}, ${nowMs}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          dept = EXCLUDED.dept,
          owner = EXCLUDED.owner,
          metric_pct = EXCLUDED.metric_pct,
          total_count = EXCLUDED.total_count,
          pending_count = EXCLUDED.pending_count,
          items = EXCLUDED.items,
          sort = EXCLUDED.sort,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
      for (let j = 0; j < record.items.length; j++) {
        const item = record.items[j]
        if (item === undefined) continue
        yield* sql`
          INSERT INTO merchant_completeness_items (
            id, tenant_id, dept, item, owner, status, last_reminded_at_ms,
            sort, created_at_ms, updated_at_ms
          ) VALUES (
            ${`comp-item-${i + 1}-${j + 1}`}, ${TENANT_ID}, ${record.dept}, ${item},
            ${record.owner}, ${"待补充"}, NULL, ${j}, ${nowMs}, ${nowMs}
          )
          ON CONFLICT (id) DO UPDATE SET
            dept = EXCLUDED.dept,
            item = EXCLUDED.item,
            owner = EXCLUDED.owner,
            status = EXCLUDED.status,
            last_reminded_at_ms = EXCLUDED.last_reminded_at_ms,
            sort = EXCLUDED.sort,
            updated_at_ms = EXCLUDED.updated_at_ms
        `
      }
    }

    for (let i = 0; i < LEDGER_GROUPS.length; i++) {
      const group = LEDGER_GROUPS[i]
      if (group === undefined) continue
      yield* sql`
        INSERT INTO merchant_ledger_books (
          id, tenant_id, book_key, book_name, note, sort, created_at_ms, updated_at_ms
        ) VALUES (
          ${`ledger-book-${group.key}`}, ${TENANT_ID}, ${group.key}, ${group.name},
          ${group.desc}, ${i}, ${nowMs}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          book_key = EXCLUDED.book_key,
          book_name = EXCLUDED.book_name,
          note = EXCLUDED.note,
          sort = EXCLUDED.sort,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
      for (let j = 0; j < group.items.length; j++) {
        const item = group.items[j]
        if (item === undefined) continue
        const accountId = `ledger-acct-${group.key}-${item.k}`
        yield* sql`
          INSERT INTO merchant_ledger_accounts (
            id, tenant_id, book_key, name, record_count, columns, sort,
            created_at_ms, updated_at_ms
          ) VALUES (
            ${accountId}, ${TENANT_ID}, ${group.key}, ${item.n}, ${item.rows.length},
            ${JSON.stringify(item.cols)}::jsonb, ${j}, ${nowMs}, ${nowMs}
          )
          ON CONFLICT (id) DO UPDATE SET
            book_key = EXCLUDED.book_key,
            name = EXCLUDED.name,
            record_count = EXCLUDED.record_count,
            columns = EXCLUDED.columns,
            sort = EXCLUDED.sort,
            updated_at_ms = EXCLUDED.updated_at_ms
        `
      }
    }

    let docCounter = 0
    for (const group of LEDGER_GROUPS) {
      for (const item of group.items) {
        const deptIdx = findColumnIndex(item.cols, ["部门"])
        const summaryIdx = findColumnIndex(item.cols, [
          "事由",
          "摘要",
          "调整原因",
          "说明",
          "资产名称",
          "台账说明"
        ])
        for (let r = 0; r < item.rows.length; r++) {
          const row = item.rows[r]
          if (row === undefined) continue
          const docNo = row[0] ?? "—"
          const dept = deptIdx >= 0 ? (row[deptIdx] ?? "—") : "—"
          const summary = (summaryIdx >= 0 ? row[summaryIdx] : undefined) ?? row[1] ?? docNo
          const status = row[row.length - 1] ?? "待审核"
          const amountCents = parseAmountCents(row)
          const createdAtMs = nowMs - docCounter * 3600000
          docCounter += 1
          yield* sql`
            INSERT INTO merchant_ledger_docs (
              id, tenant_id, doc_no, account_id, account_type, book_key, book_name,
              dept, summary, status, period, amount_cents, row_data,
              created_at_ms, updated_at_ms
            ) VALUES (
              ${`ledger-doc-${group.key}-${item.k}-${r + 1}`}, ${TENANT_ID}, ${docNo},
              ${`ledger-acct-${group.key}-${item.k}`}, ${item.n}, ${group.key},
              ${group.name}, ${dept}, ${summary}, ${status}, ${"2026-12"},
              ${amountCents}, ${JSON.stringify(row)}::jsonb, ${createdAtMs}, ${createdAtMs}
            )
            ON CONFLICT (id) DO UPDATE SET
              doc_no = EXCLUDED.doc_no,
              account_id = EXCLUDED.account_id,
              account_type = EXCLUDED.account_type,
              book_key = EXCLUDED.book_key,
              book_name = EXCLUDED.book_name,
              dept = EXCLUDED.dept,
              summary = EXCLUDED.summary,
              status = EXCLUDED.status,
              period = EXCLUDED.period,
              amount_cents = EXCLUDED.amount_cents,
              row_data = EXCLUDED.row_data,
              updated_at_ms = EXCLUDED.updated_at_ms
          `
        }
      }
    }

    for (const period of LEDGER_PERIODS) {
      yield* sql`
        INSERT INTO merchant_ledger_periods (
          id, tenant_id, period, status, note, sort, created_at_ms, updated_at_ms
        ) VALUES (
          ${`ledger-period-${period.period}`}, ${TENANT_ID}, ${period.period},
          ${period.status}, ${period.note}, ${period.sort}, ${nowMs}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          period = EXCLUDED.period,
          status = EXCLUDED.status,
          note = EXCLUDED.note,
          sort = EXCLUDED.sort,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    for (let i = 0; i < DOC_TEMPLATES.length; i++) {
      const template = DOC_TEMPLATES[i]
      if (template === undefined) continue
      const fieldsJson = JSON.stringify(template.fields)
      yield* sql`
        INSERT INTO merchant_doc_templates (
          id, tenant_id, name, category, applies_to, fields, enabled, edit_lock,
          version_log, auto_archive, allow_export, version, sort, created_at_ms, updated_at_ms
        ) VALUES (
          ${template.id}, ${TENANT_ID}, ${template.name}, ${template.category},
          ${template.appliesTo}, ${fieldsJson}::jsonb, true, true, true, true, true,
          ${1}, ${i}, ${nowMs}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          category = EXCLUDED.category,
          applies_to = EXCLUDED.applies_to,
          fields = EXCLUDED.fields,
          enabled = EXCLUDED.enabled,
          edit_lock = EXCLUDED.edit_lock,
          version_log = EXCLUDED.version_log,
          auto_archive = EXCLUDED.auto_archive,
          allow_export = EXCLUDED.allow_export,
          version = EXCLUDED.version,
          sort = EXCLUDED.sort,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
      const snapshot = JSON.stringify({
        id: template.id,
        name: template.name,
        category: template.category,
        appliesTo: template.appliesTo,
        fields: template.fields,
        enabled: true,
        editLock: true,
        versionLog: true,
        autoArchive: true,
        allowExport: true,
        version: 1
      })
      yield* sql`
        INSERT INTO merchant_doc_template_versions (
          id, tenant_id, template_id, version, note, changed_by, snapshot, created_at_ms
        ) VALUES (
          ${`demo-tpl-ver-${i + 1}-1`}, ${TENANT_ID}, ${template.id}, ${1},
          ${"初始版本"}, ${"系统"}, ${snapshot}::jsonb, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          template_id = EXCLUDED.template_id,
          version = EXCLUDED.version,
          note = EXCLUDED.note,
          changed_by = EXCLUDED.changed_by,
          snapshot = EXCLUDED.snapshot,
          created_at_ms = EXCLUDED.created_at_ms
      `
    }

    for (let i = 0; i < COLLAB_ITEMS.length; i++) {
      const collab = COLLAB_ITEMS[i]
      if (collab === undefined) continue
      yield* sql`
        INSERT INTO merchant_collab_items (
          id, tenant_id, doc_no, type, chain, current_node, next_node, owner,
          stay_label, status, overdue, sort, created_at_ms, updated_at_ms
        ) VALUES (
          ${`collab-${i + 1}`}, ${TENANT_ID}, ${collab.id}, ${collab.type}, ${collab.dept},
          ${collab.cur}, ${collab.next}, ${collab.owner}, ${collab.wait}, ${collab.st},
          ${collab.over}, ${i}, ${nowMs - (COLLAB_ITEMS.length - i) * 3600000}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          doc_no = EXCLUDED.doc_no,
          type = EXCLUDED.type,
          chain = EXCLUDED.chain,
          current_node = EXCLUDED.current_node,
          next_node = EXCLUDED.next_node,
          owner = EXCLUDED.owner,
          stay_label = EXCLUDED.stay_label,
          status = EXCLUDED.status,
          overdue = EXCLUDED.overdue,
          sort = EXCLUDED.sort,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    for (let i = 0; i < CHATS.length; i++) {
      const chat = CHATS[i]
      if (chat === undefined) continue
      const conversationId = `chat-${chat.id}`
      const lastMessage = chat.msgs[chat.msgs.length - 1]
      const kind = chat.type === "私聊" ? "dm" : "group"
      const createdAtMs = nowMs - (CHATS.length - i) * 3600000
      yield* sql`
        INSERT INTO merchant_chat_conversations (
          id, tenant_id, kind, title, preview, time_label, unread, member_count,
          meta, sort, created_at_ms, updated_at_ms
        ) VALUES (
          ${conversationId}, ${TENANT_ID}, ${kind}, ${chat.name},
          ${lastMessage?.text ?? ""}, ${chat.time}, ${chat.unread}, ${chat.members},
          ${chat.doc}, ${i}, ${createdAtMs}, ${createdAtMs + 600000}
        )
        ON CONFLICT (id) DO UPDATE SET
          kind = EXCLUDED.kind,
          title = EXCLUDED.title,
          preview = EXCLUDED.preview,
          time_label = EXCLUDED.time_label,
          unread = EXCLUDED.unread,
          member_count = EXCLUDED.member_count,
          meta = EXCLUDED.meta,
          sort = EXCLUDED.sort,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
      for (let j = 0; j < chat.msgs.length; j++) {
        const message = chat.msgs[j]
        if (message === undefined) continue
        yield* sql`
          INSERT INTO merchant_chat_messages (
            id, tenant_id, conversation_id, sender_name, sender_role, content,
            time_label, created_at_ms
          ) VALUES (
            ${`chat-msg-${chat.id}-${j + 1}`}, ${TENANT_ID}, ${conversationId},
            ${message.mine ? "我" : message.who}, ${message.role}, ${message.text},
            ${message.t}, ${createdAtMs + (j + 1) * 600000}
          )
          ON CONFLICT (id) DO UPDATE SET
            conversation_id = EXCLUDED.conversation_id,
            sender_name = EXCLUDED.sender_name,
            sender_role = EXCLUDED.sender_role,
            content = EXCLUDED.content,
            time_label = EXCLUDED.time_label,
            created_at_ms = EXCLUDED.created_at_ms
        `
      }
    }

    for (let i = 0; i < OFFLINE_DEVICES.length; i++) {
      const device = OFFLINE_DEVICES[i]
      if (device === undefined) continue
      yield* sql`
        INSERT INTO merchant_offline_devices (
          id, tenant_id, name, detail, status, sort, created_at_ms, updated_at_ms
        ) VALUES (
          ${`offdev-${i + 1}`}, ${TENANT_ID}, ${device.name},
          ${`${device.range} · ${device.last}`}, ${device.status}, ${i}, ${nowMs}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          detail = EXCLUDED.detail,
          status = EXCLUDED.status,
          sort = EXCLUDED.sort,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    for (let i = 0; i < OFFLINE_RULES.length; i++) {
      const rule = OFFLINE_RULES[i]
      if (rule === undefined) continue
      yield* sql`
        INSERT INTO merchant_offline_rules (
          id, tenant_id, dept, dept_label, manual_action, entry, reviewer,
          required_proof, sort, created_at_ms, updated_at_ms
        ) VALUES (
          ${`offrule-${rule.key}`}, ${TENANT_ID}, ${rule.dept}, ${rule.dept},
          ${rule.off}, ${rule.back}, ${rule.check}, ${rule.voucher}, ${i},
          ${nowMs}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          dept = EXCLUDED.dept,
          dept_label = EXCLUDED.dept_label,
          manual_action = EXCLUDED.manual_action,
          entry = EXCLUDED.entry,
          reviewer = EXCLUDED.reviewer,
          required_proof = EXCLUDED.required_proof,
          sort = EXCLUDED.sort,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    for (let i = 0; i < OFFLINE_RECORDS.length; i++) {
      const record = OFFLINE_RECORDS[i]
      if (record === undefined) continue
      yield* sql`
        INSERT INTO merchant_offline_records (
          id, tenant_id, doc_no, dept, subject, occurred_label, reason, proof,
          owner, status, created_at_ms, updated_at_ms
        ) VALUES (
          ${`offrec-${i + 1}`}, ${TENANT_ID}, ${record.id}, ${record.tab},
          ${record.obj}, ${record.time}, ${record.cause}, ${record.voucher},
          ${record.owner}, ${record.st}, ${nowMs - (OFFLINE_RECORDS.length - i) * 600000},
          ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          doc_no = EXCLUDED.doc_no,
          dept = EXCLUDED.dept,
          subject = EXCLUDED.subject,
          occurred_label = EXCLUDED.occurred_label,
          reason = EXCLUDED.reason,
          proof = EXCLUDED.proof,
          owner = EXCLUDED.owner,
          status = EXCLUDED.status,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    for (let i = 0; i < DEMO_CUSTOMERS.length; i++) {
      const customer = DEMO_CUSTOMERS[i]
      if (customer === undefined) continue
      if (i >= 4) continue
      yield* sql`
        INSERT INTO merchant_crm_profiles (
          id, tenant_id, customer_id, phone, level, tag, points, note,
          created_at_ms, updated_at_ms
        ) VALUES (
          ${`crm-${customer.id.slice("demo-customer-".length)}`}, ${TENANT_ID},
          ${customer.id}, ${customer.phone}, ${customer.level}, ${customer.tag},
          ${customer.points}, ${`最近下单 ${customer.lastLabel}`},
          ${nowMs - (4 - i) * 60000}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          customer_id = EXCLUDED.customer_id,
          phone = EXCLUDED.phone,
          level = EXCLUDED.level,
          tag = EXCLUDED.tag,
          points = EXCLUDED.points,
          note = EXCLUDED.note,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    const crmFollowups = [
      {
        id: "crm-followup-1",
        customerId: "demo-customer-wang",
        kind: "跟进",
        content: "孕晚期客户，已推荐月子餐 7 日套餐与待产包",
        createdBy: "张经理",
        offsetMs: 2 * DAY
      },
      {
        id: "crm-followup-2",
        customerId: "demo-customer-huang",
        kind: "跟进",
        content: "高复购客户，邀约参加待产包 2 人拼团",
        createdBy: "张经理",
        offsetMs: DAY
      }
    ]
    for (const followup of crmFollowups) {
      yield* sql`
        INSERT INTO merchant_crm_followups (
          id, tenant_id, customer_id, kind, content, created_by, created_at_ms
        ) VALUES (
          ${followup.id}, ${TENANT_ID}, ${followup.customerId}, ${followup.kind},
          ${followup.content}, ${followup.createdBy}, ${nowMs - followup.offsetMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          customer_id = EXCLUDED.customer_id,
          kind = EXCLUDED.kind,
          content = EXCLUDED.content,
          created_by = EXCLUDED.created_by,
          created_at_ms = EXCLUDED.created_at_ms
      `
    }

    const reviewCreatedOffsets = [3600000, 25 * 3600000, 31 * 3600000, 2 * DAY + 2 * 3600000]
    for (let i = 0; i < REVIEWS.length; i++) {
      const review = REVIEWS[i]
      if (review === undefined) continue
      yield* sql`
        INSERT INTO customer_reviews (
          id, tenant_id, customer_id, order_id, order_item_id, product_id,
          merchant_tenant_id, rating, content, created_at_ms
        ) VALUES (
          ${review.id}, ${PLATFORM_TENANT_ID}, ${review.customerId}, ${review.orderId},
          ${review.orderItemId}, ${review.productId}, ${TENANT_ID}, ${review.rating},
          ${review.content}, ${nowMs - (reviewCreatedOffsets[i] ?? DAY)}
        )
        ON CONFLICT (id) DO UPDATE SET
          customer_id = EXCLUDED.customer_id,
          order_id = EXCLUDED.order_id,
          order_item_id = EXCLUDED.order_item_id,
          product_id = EXCLUDED.product_id,
          merchant_tenant_id = EXCLUDED.merchant_tenant_id,
          rating = EXCLUDED.rating,
          content = EXCLUDED.content,
          created_at_ms = EXCLUDED.created_at_ms
      `
    }

    for (const reply of REVIEW_REPLIES) {
      yield* sql`
        INSERT INTO merchant_review_replies (
          id, tenant_id, review_id, content, replied_by, created_at_ms
        ) VALUES (
          ${reply.id}, ${TENANT_ID}, ${reply.reviewId}, ${reply.content},
          ${reply.repliedBy}, ${nowMs - reply.createdOffsetMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          review_id = EXCLUDED.review_id,
          content = EXCLUDED.content,
          replied_by = EXCLUDED.replied_by,
          created_at_ms = EXCLUDED.created_at_ms
      `
    }

    for (const campaign of CAMPAIGNS) {
      yield* sql`
        INSERT INTO merchant_campaigns (
          id, tenant_id, name, type, status, description, start_at_ms, end_at_ms,
          rule, participants, gmv_cents, created_by, sort, created_at_ms, updated_at_ms
        ) VALUES (
          ${campaign.id}, ${TENANT_ID}, ${campaign.name}, ${campaign.type},
          ${campaign.status}, ${campaign.description},
          ${nowMs + campaign.startOffsetDays * DAY}, ${nowMs + campaign.endOffsetDays * DAY},
          ${JSON.stringify(campaign.rule)}::jsonb, ${campaign.participants},
          ${campaign.gmvCents}, ${"张经理"}, ${campaign.sort}, ${nowMs}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          type = EXCLUDED.type,
          status = EXCLUDED.status,
          description = EXCLUDED.description,
          start_at_ms = EXCLUDED.start_at_ms,
          end_at_ms = EXCLUDED.end_at_ms,
          rule = EXCLUDED.rule,
          participants = EXCLUDED.participants,
          gmv_cents = EXCLUDED.gmv_cents,
          created_by = EXCLUDED.created_by,
          sort = EXCLUDED.sort,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    for (const template of CAMPAIGN_TEMPLATES) {
      yield* sql`
        INSERT INTO merchant_campaign_templates (
          id, tenant_id, name, type, description, rule, sort, created_at_ms
        ) VALUES (
          ${template.id}, ${TENANT_ID}, ${template.name}, ${template.type},
          ${template.description}, ${JSON.stringify(template.rule)}::jsonb, ${template.sort},
          ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          type = EXCLUDED.type,
          description = EXCLUDED.description,
          rule = EXCLUDED.rule,
          sort = EXCLUDED.sort
      `
    }

    yield* sql`
      INSERT INTO merchant_group_buys (
        id, tenant_id, campaign_id, product_id, status, member_count,
        required_count, price_cents, created_at_ms, updated_at_ms
      ) VALUES (
        ${"demo-groupbuy-1"}, ${TENANT_ID}, ${"demo-campaign-3"}, ${"demo-prod-003"},
        ${"open"}, ${0}, ${2}, ${4900}, ${nowMs}, ${nowMs}
      )
      ON CONFLICT (id) DO UPDATE SET
        campaign_id = EXCLUDED.campaign_id,
        product_id = EXCLUDED.product_id,
        status = EXCLUDED.status,
        member_count = EXCLUDED.member_count,
        required_count = EXCLUDED.required_count,
        price_cents = EXCLUDED.price_cents,
        updated_at_ms = EXCLUDED.updated_at_ms
    `

    for (const supplier of SUPPLIERS) {
      yield* sql`
        INSERT INTO merchant_suppliers (
          id, tenant_id, name, category, terms, rating, status, sort,
          created_at_ms, updated_at_ms
        ) VALUES (
          ${supplier.id}, ${TENANT_ID}, ${supplier.name}, ${supplier.category},
          ${supplier.terms}, ${supplier.rating}, ${supplier.status}, ${supplier.sort},
          ${nowMs}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          category = EXCLUDED.category,
          terms = EXCLUDED.terms,
          rating = EXCLUDED.rating,
          status = EXCLUDED.status,
          sort = EXCLUDED.sort,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    for (const contract of CONTRACTS) {
      yield* sql`
        INSERT INTO merchant_contracts (
          id, tenant_id, contract_no, counterparty, contract_type, amount_cents,
          sign_method, status, quota_reserved, effective_at_ms, expires_at_ms,
          signed_at_ms, created_by, sort, created_at_ms, updated_at_ms
        ) VALUES (
          ${contract.id}, ${TENANT_ID}, ${contract.contractNo}, ${contract.counterparty},
          ${contract.contractType}, ${contract.amountCents}, ${contract.signMethod},
          ${contract.status}, ${contract.quotaReserved},
          ${nowMs + contract.effectiveOffsetDays * DAY},
          ${nowMs + contract.expiresOffsetDays * DAY},
          ${contract.signedOffsetDays === null ? null : nowMs + contract.signedOffsetDays * DAY},
          ${"张经理"}, ${contract.sort}, ${nowMs + contract.effectiveOffsetDays * DAY}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          contract_no = EXCLUDED.contract_no,
          counterparty = EXCLUDED.counterparty,
          contract_type = EXCLUDED.contract_type,
          amount_cents = EXCLUDED.amount_cents,
          sign_method = EXCLUDED.sign_method,
          status = EXCLUDED.status,
          quota_reserved = EXCLUDED.quota_reserved,
          effective_at_ms = EXCLUDED.effective_at_ms,
          expires_at_ms = EXCLUDED.expires_at_ms,
          signed_at_ms = EXCLUDED.signed_at_ms,
          created_by = EXCLUDED.created_by,
          sort = EXCLUDED.sort,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    for (let i = 0; i < CONTRACT_EVENTS.length; i++) {
      const event = CONTRACT_EVENTS[i]
      if (event === undefined) continue
      yield* sql`
        INSERT INTO merchant_contract_events (
          id, tenant_id, contract_id, action, detail, actor_name, created_at_ms
        ) VALUES (
          ${`demo-contract-event-${i + 1}`}, ${TENANT_ID}, ${event.contractId},
          ${event.action}, ${event.detail}, ${event.actorName}, ${nowMs + event.offsetDays * DAY}
        )
        ON CONFLICT (id) DO UPDATE SET
          contract_id = EXCLUDED.contract_id,
          action = EXCLUDED.action,
          detail = EXCLUDED.detail,
          actor_name = EXCLUDED.actor_name,
          created_at_ms = EXCLUDED.created_at_ms
      `
    }

    for (const template of CONTRACT_TEMPLATES) {
      yield* sql`
        INSERT INTO merchant_contract_templates (
          id, tenant_id, name, contract_type, description, sort, created_at_ms
        ) VALUES (
          ${template.id}, ${TENANT_ID}, ${template.name}, ${template.contractType},
          ${template.description}, ${template.sort}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          contract_type = EXCLUDED.contract_type,
          description = EXCLUDED.description,
          sort = EXCLUDED.sort
      `
    }

    for (const purchase of PURCHASES) {
      yield* sql`
        INSERT INTO merchant_purchases (
          id, tenant_id, purchase_no, material, quantity_label, supplier_id,
          supplier_name, contract_id, contract_no, status, tracking, inbound_note,
          amount_cents, sort, created_at_ms, updated_at_ms
        ) VALUES (
          ${purchase.id}, ${TENANT_ID}, ${purchase.purchaseNo}, ${purchase.material},
          ${purchase.quantityLabel}, ${purchase.supplierId}, ${purchase.supplierName},
          ${purchase.contractId}, ${purchase.contractNo}, ${purchase.status},
          ${purchase.tracking}, ${purchase.inboundNote}, ${purchase.amountCents},
          ${purchase.sort}, ${nowMs - (PURCHASES.length - purchase.sort) * DAY}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          purchase_no = EXCLUDED.purchase_no,
          material = EXCLUDED.material,
          quantity_label = EXCLUDED.quantity_label,
          supplier_id = EXCLUDED.supplier_id,
          supplier_name = EXCLUDED.supplier_name,
          contract_id = EXCLUDED.contract_id,
          contract_no = EXCLUDED.contract_no,
          status = EXCLUDED.status,
          tracking = EXCLUDED.tracking,
          inbound_note = EXCLUDED.inbound_note,
          amount_cents = EXCLUDED.amount_cents,
          sort = EXCLUDED.sort,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    yield* sql`
      INSERT INTO merchant_shop_settings (
        tenant_id, main_category, intro, business_status, delivery_scope, theme,
        updated_by, updated_at_ms
      ) VALUES (
        ${TENANT_ID}, ${"母婴用品 / 生鲜 / 月子餐"},
        ${"服务火炬开发区周边家庭，提供母婴用品、生鲜与月子餐配送。"},
        ${"营业中"}, ${"火炬开发区 5 公里内"}, ${"母婴暖色"}, ${"seed"}, ${nowMs}
      )
      ON CONFLICT (tenant_id) DO UPDATE SET
        main_category = EXCLUDED.main_category,
        intro = EXCLUDED.intro,
        business_status = EXCLUDED.business_status,
        delivery_scope = EXCLUDED.delivery_scope,
        theme = EXCLUDED.theme,
        updated_by = EXCLUDED.updated_by,
        updated_at_ms = EXCLUDED.updated_at_ms
    `

    yield* sql`
      INSERT INTO merchant_notification_settings (
        tenant_id, new_order, after_sale, contract_expiry, updated_at_ms
      ) VALUES (${TENANT_ID}, true, true, true, ${nowMs})
      ON CONFLICT (tenant_id) DO UPDATE SET
        new_order = EXCLUDED.new_order,
        after_sale = EXCLUDED.after_sale,
        contract_expiry = EXCLUDED.contract_expiry,
        updated_at_ms = EXCLUDED.updated_at_ms
    `

    for (const qualification of SETTINGS_QUALIFICATIONS) {
      yield* sql`
        INSERT INTO merchant_settings_qualifications (
          id, tenant_id, name, status_label, note, tone, sort, created_at_ms, updated_at_ms
        ) VALUES (
          ${qualification.id}, ${TENANT_ID}, ${qualification.name},
          ${qualification.statusLabel}, ${qualification.note}, ${qualification.tone},
          ${qualification.sort}, ${nowMs}, ${nowMs}
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          status_label = EXCLUDED.status_label,
          note = EXCLUDED.note,
          tone = EXCLUDED.tone,
          sort = EXCLUDED.sort,
          updated_at_ms = EXCLUDED.updated_at_ms
      `
    }

    yield* sql`
      INSERT INTO merchant_review_settings (
        tenant_id, auto_reply, auto_reply_template, updated_at_ms
      ) VALUES (
        ${TENANT_ID}, false, ${"感谢您的评价，我们会继续用心服务！"}, ${nowMs}
      )
      ON CONFLICT (tenant_id) DO UPDATE SET
        auto_reply = EXCLUDED.auto_reply,
        auto_reply_template = EXCLUDED.auto_reply_template,
        updated_at_ms = EXCLUDED.updated_at_ms
    `

    yield* sql`
      INSERT INTO reconciliation_runs (
        id, tenant_id, business_date, channel_net_cents, ledger_net_cents,
        orders_net_cents, exception_count, status, created_at_ms
      ) VALUES
        (${"demo-recon-2026-12"}, ${TENANT_ID}, ${"2026-12"}, 1842000, 1842000, 1842000, 0, ${"matched"}, ${nowMs}),
        (${"demo-recon-2026-11"}, ${TENANT_ID}, ${"2026-11"}, 7333400, 7333400, 7333400, 0, ${"matched"}, ${nowMs})
      ON CONFLICT (id) DO UPDATE SET
        business_date = EXCLUDED.business_date,
        channel_net_cents = EXCLUDED.channel_net_cents,
        ledger_net_cents = EXCLUDED.ledger_net_cents,
        orders_net_cents = EXCLUDED.orders_net_cents,
        exception_count = EXCLUDED.exception_count,
        status = EXCLUDED.status
    `

    yield* sql`
      INSERT INTO settlement_statements (
        id, tenant_id, reconciliation_run_id, business_date, amount_cents, status,
        confirmed_by, confirmed_at_ms, ledger_transaction_id, created_at_ms
      ) VALUES
        (
          ${"demo-settlement-2026-12"}, ${TENANT_ID}, ${"demo-recon-2026-12"}, ${"2026-12"},
          1842000, ${"pending"}, NULL, NULL, NULL, ${nowMs}
        ),
        (
          ${"demo-settlement-2026-11"}, ${TENANT_ID}, ${"demo-recon-2026-11"}, ${"2026-11"},
          7333400, ${"confirmed"}, ${"platform-admin-user"}, ${nowMs}, NULL, ${nowMs}
        )
      ON CONFLICT (id) DO UPDATE SET
        business_date = EXCLUDED.business_date,
        amount_cents = EXCLUDED.amount_cents,
        status = EXCLUDED.status,
        confirmed_by = EXCLUDED.confirmed_by,
        confirmed_at_ms = EXCLUDED.confirmed_at_ms
    `

    yield* sql`
      INSERT INTO withdrawals (
        id, tenant_id, amount_cents, status, payout_ref, decision_note,
        decided_by, decided_at_ms, ledger_transaction_id, idempotency_key,
        requested_by, created_at_ms, updated_at_ms
      ) VALUES (
        ${"demo-withdrawal-2026-11"}, ${TENANT_ID}, 500000, ${"paid"}, ${"PAY-2026-1101"},
        NULL, ${"platform-admin-user"}, ${nowMs}, NULL, ${"seed-demo-withdrawal-2026-11"},
        ${"demo-zhongshan-finance"}, ${nowMs}, ${nowMs}
      )
      ON CONFLICT (id) DO UPDATE SET
        amount_cents = EXCLUDED.amount_cents,
        status = EXCLUDED.status,
        payout_ref = EXCLUDED.payout_ref,
        decided_by = EXCLUDED.decided_by,
        decided_at_ms = EXCLUDED.decided_at_ms,
        updated_at_ms = EXCLUDED.updated_at_ms
    `

    yield* sql`
      INSERT INTO merchant_qualifications (
        tenant_id, license_no, license_type, status, note, updated_at_ms
      ) VALUES (
        ${TENANT_ID}, ${"ZS-2026-0001"}, ${"business"}, ${"verified"},
        ${"演示商户资质"}, ${nowMs}
      )
      ON CONFLICT (tenant_id) DO UPDATE SET
        license_no = EXCLUDED.license_no,
        license_type = EXCLUDED.license_type,
        status = EXCLUDED.status,
        note = EXCLUDED.note,
        updated_at_ms = EXCLUDED.updated_at_ms
    `
  }).pipe(Effect.asVoid)
