import { expect, test } from "bun:test"
import {
  applicationStatusLabels,
  exceptionKindLabels,
  productStatusLabels,
  qualificationStatusLabels,
  reconciliationStatusLabels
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
