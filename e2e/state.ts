import fs from "node:fs"
import path from "node:path"
import { ensureDir, evidenceDir } from "./helpers"

export interface MerchantState {
  slug: string
  companyName: string
  licenseNo: string
  adminName: string
  adminEmail: string
  adminPassword: string
  applicationId: string
  tenantId: string
  warehouseCode: string
  warehouseId: string
  shopDisplayName: string
  shopAnnouncement: string
  adminToken: string
}

export interface ProductState {
  id: string
  title: string
  skuId: string
  skuCode: string
  skuName: string
  priceCents: number
  stockQty: number
}

export interface CategoryState {
  id: string
  slug: string
  name: string
}

export interface OrderState {
  tenantId: string
  orderId: string
  orderNo: string
  paymentId: string
  itemId: string
  skuId: string
  subtotalCents: number
  discountCents: number
  payableCents: number
  carrier: string
  trackingNo: string
  refundRequestId: string
}

export interface ClosedLoopState {
  suffix: string
  shotSeq: number
  merchants: { a: MerchantState; b: MerchantState }
  categories: { root: CategoryState; child: CategoryState }
  content: {
    bannerTitle: string
    bannerId: string
    slotKey: string
    slotTitle: string
    slotId: string
    activityTitle: string
    activityTag: string
    activityId: string
  }
  products: { a1: ProductState; a2: ProductState; b1: ProductState }
  customer: {
    email: string
    password: string
    name: string
    userId: string
    token: string
    addressId: string
    addressDetail: string
  }
  orders: { a1: OrderState; b1: OrderState; unpaid: OrderState }
  finance: {
    businessDate: string
    reconciliationRunA: string
    reconciliationRunB: string
    settlementA: string
    settlementB: string
    withdrawalPaid: string
    withdrawalRejected: string
    withdrawalPaidCents: number
    withdrawalRejectedCents: number
    merchantABalanceAfterSettlementCents: number
    merchantABalanceAfterPayoutCents: number
  }
  refunds: {
    approvedRefundId: string
    approvedAmountCents: number
    rejectedRequestId: string
    rejectedAmountCents: number
  }
  notes: Record<string, string>
}

export const emptyMerchant = (): MerchantState => ({
  slug: "",
  companyName: "",
  licenseNo: "",
  adminName: "",
  adminEmail: "",
  adminPassword: "",
  applicationId: "",
  tenantId: "",
  warehouseCode: "",
  warehouseId: "",
  shopDisplayName: "",
  shopAnnouncement: "",
  adminToken: ""
})

export const emptyProduct = (): ProductState => ({
  id: "",
  title: "",
  skuId: "",
  skuCode: "",
  skuName: "",
  priceCents: 0,
  stockQty: 0
})

export const emptyOrder = (): OrderState => ({
  tenantId: "",
  orderId: "",
  orderNo: "",
  paymentId: "",
  itemId: "",
  skuId: "",
  subtotalCents: 0,
  discountCents: 0,
  payableCents: 0,
  carrier: "",
  trackingNo: "",
  refundRequestId: ""
})

export const createState = (suffix: string): ClosedLoopState => ({
  suffix,
  shotSeq: 0,
  merchants: { a: emptyMerchant(), b: emptyMerchant() },
  categories: {
    root: { id: "", slug: "", name: "" },
    child: { id: "", slug: "", name: "" }
  },
  content: {
    bannerTitle: "",
    bannerId: "",
    slotKey: "",
    slotTitle: "",
    slotId: "",
    activityTitle: "",
    activityTag: "",
    activityId: ""
  },
  products: { a1: emptyProduct(), a2: emptyProduct(), b1: emptyProduct() },
  customer: {
    email: "",
    password: "",
    name: "",
    userId: "",
    token: "",
    addressId: "",
    addressDetail: ""
  },
  orders: { a1: emptyOrder(), b1: emptyOrder(), unpaid: emptyOrder() },
  finance: {
    businessDate: "",
    reconciliationRunA: "",
    reconciliationRunB: "",
    settlementA: "",
    settlementB: "",
    withdrawalPaid: "",
    withdrawalRejected: "",
    withdrawalPaidCents: 0,
    withdrawalRejectedCents: 0,
    merchantABalanceAfterSettlementCents: 0,
    merchantABalanceAfterPayoutCents: 0
  },
  refunds: {
    approvedRefundId: "",
    approvedAmountCents: 0,
    rejectedRequestId: "",
    rejectedAmountCents: 0
  },
  notes: {}
})

const stateFile = (): string => path.join(evidenceDir, "state.json")

export const saveState = (state: ClosedLoopState): void => {
  ensureDir(evidenceDir)
  fs.writeFileSync(stateFile(), JSON.stringify(state, null, 2))
}

export const loadState = (): ClosedLoopState | undefined => {
  if (!fs.existsSync(stateFile())) return undefined
  return JSON.parse(fs.readFileSync(stateFile(), "utf8")) as ClosedLoopState
}

export const noteOf = (state: ClosedLoopState, key: string): string => state.notes[key] ?? ""

export const setNote = (state: ClosedLoopState, key: string, value: string): void => {
  state.notes[key] = value
}
