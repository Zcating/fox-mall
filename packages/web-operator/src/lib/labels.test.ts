import { expect, test } from "bun:test"
import {
  activeStatusLabels,
  applicationStatusLabels,
  bannerLinkTypeLabels,
  categoryStatusLabels,
  contentStatusLabels,
  exceptionKindLabels,
  productStatusLabels,
  qualificationStatusLabels,
  reconciliationStatusLabels,
  settlementStatusLabels,
  settlementStatusTone,
  withdrawalStatusLabels,
  withdrawalStatusTone
} from "./labels"

test("operator status labels cover every backend state", () => {
  expect(Object.keys(applicationStatusLabels)).toHaveLength(3)
  expect(Object.keys(productStatusLabels)).toHaveLength(4)
  expect(Object.keys(reconciliationStatusLabels)).toHaveLength(2)
  expect(Object.keys(qualificationStatusLabels)).toHaveLength(3)
  expect(applicationStatusLabels.pending).toBe("待审核")
  expect(reconciliationStatusLabels.exceptions).toBe("存在异常")
  expect(exceptionKindLabels["net_mismatch"]).toBe("净额不一致")
})

test("operator content labels cover link types and active states", () => {
  expect(Object.keys(bannerLinkTypeLabels)).toHaveLength(5)
  expect(bannerLinkTypeLabels.none).toBe("无跳转")
  expect(bannerLinkTypeLabels.category).toBe("类目")
  expect(bannerLinkTypeLabels.product).toBe("商品")
  expect(bannerLinkTypeLabels.shop).toBe("店铺")
  expect(bannerLinkTypeLabels.search).toBe("搜索")
  expect(Object.keys(activeStatusLabels)).toHaveLength(2)
  expect(Object.keys(categoryStatusLabels)).toHaveLength(2)
  expect(Object.keys(contentStatusLabels)).toHaveLength(2)
  expect(activeStatusLabels.active).toBe("启用")
  expect(activeStatusLabels.inactive).toBe("停用")
})

test("operator finance labels cover settlement and withdrawal states", () => {
  expect(Object.keys(settlementStatusLabels)).toHaveLength(2)
  expect(Object.keys(settlementStatusTone)).toHaveLength(2)
  expect(Object.keys(withdrawalStatusLabels)).toHaveLength(3)
  expect(Object.keys(withdrawalStatusTone)).toHaveLength(3)
  expect(settlementStatusLabels.pending).toBe("待确认")
  expect(settlementStatusLabels.confirmed).toBe("已确认")
  expect(settlementStatusTone.pending).toBe("warning")
  expect(settlementStatusTone.confirmed).toBe("success")
  expect(withdrawalStatusLabels.requested).toBe("处理中")
  expect(withdrawalStatusLabels.paid).toBe("已打款")
  expect(withdrawalStatusLabels.rejected).toBe("已拒绝")
  expect(withdrawalStatusTone.requested).toBe("warning")
  expect(withdrawalStatusTone.paid).toBe("success")
  expect(withdrawalStatusTone.rejected).toBe("destructive")
})
