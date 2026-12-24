import { expect, test } from "bun:test"
import {
  orderStatusLabels,
  orderStatusTone,
  productStatusLabels,
  refundReasonLabels,
  refundRequestStatusLabels,
  refundRequestStatusTone,
  settlementStatusLabels,
  settlementStatusTone,
  withdrawalStatusLabels,
  withdrawalStatusTone
} from "./labels"

test("tenant status labels cover every backend state", () => {
  expect(Object.keys(orderStatusLabels)).toHaveLength(9)
  expect(Object.keys(orderStatusTone)).toHaveLength(9)
  expect(orderStatusLabels.fulfilling).toBe("待发货")
  expect(orderStatusLabels.shipped).toBe("已发货")
  expect(orderStatusLabels.refunded).toBe("已退款")
  expect(productStatusLabels.pending_review).toBe("待平台审核")
  expect(refundReasonLabels.full).toBe("全额退款")
})

test("refund request status labels and tones", () => {
  expect(Object.keys(refundRequestStatusLabels)).toHaveLength(3)
  expect(Object.keys(refundRequestStatusTone)).toHaveLength(3)
  expect(refundRequestStatusLabels.pending).toBe("待审核")
  expect(refundRequestStatusLabels.approved).toBe("已同意")
  expect(refundRequestStatusLabels.rejected).toBe("已拒绝")
  expect(refundRequestStatusTone.pending).toBe("warning")
  expect(refundRequestStatusTone.approved).toBe("success")
  expect(refundRequestStatusTone.rejected).toBe("destructive")
})

test("settlement status labels and tones", () => {
  expect(Object.keys(settlementStatusLabels)).toHaveLength(2)
  expect(Object.keys(settlementStatusTone)).toHaveLength(2)
  expect(settlementStatusLabels.pending).toBe("待确认")
  expect(settlementStatusLabels.confirmed).toBe("已确认")
  expect(settlementStatusTone.pending).toBe("warning")
  expect(settlementStatusTone.confirmed).toBe("success")
})

test("withdrawal status labels and tones", () => {
  expect(Object.keys(withdrawalStatusLabels)).toHaveLength(3)
  expect(Object.keys(withdrawalStatusTone)).toHaveLength(3)
  expect(withdrawalStatusLabels.requested).toBe("处理中")
  expect(withdrawalStatusLabels.paid).toBe("已打款")
  expect(withdrawalStatusLabels.rejected).toBe("已拒绝")
  expect(withdrawalStatusTone.requested).toBe("warning")
  expect(withdrawalStatusTone.paid).toBe("success")
  expect(withdrawalStatusTone.rejected).toBe("destructive")
})
