import {
  BarChart3,
  Boxes,
  ClipboardList,
  FileText,
  LayoutGrid,
  ListChecks,
  MessageSquare,
  Package,
  ShieldCheck,
  Star,
  Store,
  Tag,
  Truck,
  User,
  Users,
  Wallet,
  WifiOff,
  Wrench,
  type LucideIcon
} from "lucide-react"
import type { Role } from "@fox-mall/web-core"

export type MerchantPageKey =
  | "my"
  | "dashboard"
  | "completeness"
  | "products"
  | "orders"
  | "refund-requests"
  | "crm"
  | "reviews"
  | "marketing"
  | "purchase"
  | "contract"
  | "finance"
  | "ledger"
  | "templates"
  | "collab"
  | "chat"
  | "offline"
  | "shop-profile"

export interface MerchantNavItem {
  readonly key: MerchantPageKey
  readonly to: string
  readonly label: string
  readonly icon: LucideIcon
  readonly permission: string
}

export interface MerchantNavGroup {
  readonly key: string
  readonly label: string
  readonly items: ReadonlyArray<MerchantNavItem>
}

export const MERCHANT_NAV: ReadonlyArray<MerchantNavItem> = [
  { key: "my", to: "/my", label: "我的中心", icon: User, permission: "merchant.my.read" },
  { key: "dashboard", to: "/dashboard", label: "工作台", icon: LayoutGrid, permission: "merchant.dashboard.read" },
  { key: "completeness", to: "/completeness", label: "资料完整度", icon: ShieldCheck, permission: "merchant.completeness.read" },
  { key: "products", to: "/products", label: "商品管理", icon: Boxes, permission: "catalog.read" },
  { key: "orders", to: "/orders", label: "订单中心", icon: ClipboardList, permission: "order.read.tenant" },
  { key: "refund-requests", to: "/refund-requests", label: "售后服务", icon: Package, permission: "order.read.tenant" },
  { key: "crm", to: "/crm", label: "会员与客户", icon: Users, permission: "merchant.crm.read" },
  { key: "reviews", to: "/reviews", label: "评价管理", icon: Star, permission: "merchant.review.read" },
  { key: "marketing", to: "/marketing", label: "营销活动", icon: Tag, permission: "merchant.marketing.read" },
  { key: "purchase", to: "/purchase", label: "采购管理", icon: Truck, permission: "merchant.purchase.read" },
  { key: "contract", to: "/contract", label: "合同与电子签", icon: FileText, permission: "merchant.contract.read" },
  { key: "finance", to: "/finance", label: "结算对账", icon: Wallet, permission: "finance.read" },
  { key: "ledger", to: "/ledger", label: "台账中心", icon: ListChecks, permission: "merchant.ledger.read" },
  { key: "templates", to: "/templates", label: "单据模板", icon: Wrench, permission: "merchant.template.read" },
  { key: "collab", to: "/collab", label: "协作看板", icon: BarChart3, permission: "merchant.collab.read" },
  { key: "chat", to: "/chat", label: "协同沟通", icon: MessageSquare, permission: "merchant.chat.read" },
  { key: "offline", to: "/offline", label: "离线与补录", icon: WifiOff, permission: "merchant.offline.read" },
  { key: "shop-profile", to: "/shop-profile", label: "店铺设置", icon: Store, permission: "merchant.settings.read" }
]

const GROUP_DEFS: ReadonlyArray<{ readonly key: string; readonly label: string; readonly keys: ReadonlyArray<MerchantPageKey> }> = [
  { key: "me", label: "个人", keys: ["my"] },
  {
    key: "biz",
    label: "经营看板",
    keys: [
      "dashboard",
      "completeness",
      "collab",
      "chat",
      "offline",
      "orders",
      "refund-requests",
      "crm",
      "reviews",
      "marketing"
    ]
  },
  { key: "supply", label: "仓储供应", keys: ["purchase"] },
  { key: "fin", label: "财务法务", keys: ["finance", "contract", "ledger", "templates"] },
  { key: "sys", label: "系统与运营", keys: ["shop-profile"] },
  { key: "other", label: "其他", keys: ["products"] }
]

const findItem = (key: MerchantPageKey): MerchantNavItem => {
  const item = MERCHANT_NAV.find((candidate) => candidate.key === key)
  if (item === undefined) throw new Error(`unknown merchant nav key: ${key}`)
  return item
}

export const MERCHANT_NAV_GROUPS: ReadonlyArray<MerchantNavGroup> = GROUP_DEFS.map((group) => ({
  key: group.key,
  label: group.label,
  items: group.keys.map(findItem)
}))

const ROLE_PERMISSIONS: Readonly<Record<Role, ReadonlyArray<string>>> = {
  platform_admin: [],
  platform_support: [],
  customer: [],
  merchant_admin: ["*"],
  merchant_order: [
    "merchant.my.read",
    "merchant.dashboard.read",
    "merchant.completeness.read",
    "catalog.read",
    "order.read.tenant",
    "merchant.crm.read",
    "merchant.chat.read",
    "merchant.collab.read"
  ],
  merchant_goods: [
    "merchant.my.read",
    "merchant.dashboard.read",
    "merchant.completeness.read",
    "catalog.read",
    "merchant.marketing.read",
    "merchant.purchase.read",
    "merchant.chat.read",
    "merchant.collab.read"
  ],
  merchant_support: [
    "merchant.my.read",
    "merchant.dashboard.read",
    "merchant.completeness.read",
    "order.read.tenant",
    "merchant.crm.read",
    "merchant.review.read",
    "merchant.chat.read",
    "merchant.collab.read"
  ],
  merchant_finance: [
    "merchant.my.read",
    "merchant.dashboard.read",
    "merchant.completeness.read",
    "merchant.contract.read",
    "finance.read",
    "merchant.ledger.read",
    "merchant.template.read",
    "merchant.purchase.read",
    "merchant.chat.read",
    "merchant.collab.read"
  ]
}

export const permissionsForRoles = (roles: ReadonlyArray<Role>): ReadonlyArray<string> => {
  const merged = new Set<string>()
  for (const role of roles) {
    for (const permission of ROLE_PERMISSIONS[role] ?? []) merged.add(permission)
  }
  return [...merged]
}

export const canAccess = (permissions: ReadonlyArray<string>, permission: string): boolean =>
  permissions.includes("*") || permissions.includes(permission)

export const visibleNavGroups = (permissions: ReadonlyArray<string>): ReadonlyArray<MerchantNavGroup> =>
  MERCHANT_NAV_GROUPS.map((group) => ({
    key: group.key,
    label: group.label,
    items: group.items.filter((item) => canAccess(permissions, item.permission))
  })).filter((group) => group.items.length > 0)

export const navItemForPath = (pathname: string): MerchantNavItem | undefined => {
  const exact = MERCHANT_NAV.find((item) => pathname === item.to || pathname.startsWith(`${item.to}/`))
  if (exact !== undefined) return exact
  return undefined
}

const SEARCH_HINTS: Readonly<Record<MerchantPageKey, string>> = {
  dashboard: "搜索单据号、客户、商品",
  completeness: "搜索部门、人员、缺漏事项",
  products: "搜索商品名称 / 条码",
  orders: "搜索订单号 / 买家",
  "refund-requests": "搜索售后单号 / 买家",
  crm: "搜索会员 / 客户",
  reviews: "搜索评价 / 商品",
  marketing: "搜索活动名称",
  purchase: "搜索采购单 / 供应商",
  contract: "搜索合同编号 / 签约方",
  finance: "搜索对账单 / 往来单位",
  "shop-profile": "搜索设置项",
  ledger: "搜索单据号 / 台账 / 经办人",
  templates: "搜索模板名称",
  chat: "搜索会话 / 成员 / 单据号",
  collab: "搜索协作单据号 / 责任人 / 部门",
  my: "搜索我的申请 / 工资 / 合同 / 资料",
  offline: "搜索单据号、名称、经办人"
}

export const searchHintForPath = (pathname: string): string => {
  const item = navItemForPath(pathname)
  if (item === undefined) return "搜索单据号、名称、经办人"
  return SEARCH_HINTS[item.key]
}

export const ROLE_FOOTER_LABELS: Readonly<Record<Role, string>> = {
  platform_admin: "平台主管理员",
  platform_support: "平台客服",
  customer: "消费者",
  merchant_admin: "主管理员",
  merchant_order: "订单管理员",
  merchant_goods: "商品管理员",
  merchant_support: "客服管理员",
  merchant_finance: "财务管理员"
}

export const tenantShortName = (name: string): string =>
  name.length <= 6 ? name : `${name.slice(0, 6)}…`
