import { expect, test } from "bun:test"
import { orderStatusLabels, orderStatusTone, productStatusLabels, refundReasonLabels } from "./labels"

test("tenant status labels cover every backend state", () => {
  expect(Object.keys(orderStatusLabels)).toHaveLength(9)
  expect(Object.keys(orderStatusTone)).toHaveLength(9)
  expect(orderStatusLabels.fulfilling).toBe("待发货")
  expect(orderStatusLabels.shipped).toBe("已发货")
  expect(orderStatusLabels.refunded).toBe("已退款")
  expect(productStatusLabels.pending_review).toBe("待平台审核")
  expect(refundReasonLabels.full).toBe("全额退款")
})
