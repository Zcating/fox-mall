import { assert, describe, it } from "@effect/vitest"
import { benchmarkIndex, FAULT_CYCLE, faultCategory, providerFault, shouldFailDbWrite } from "../src/faults.ts"

describe("deterministic fault plan", () => {
  it("partitions the 20-slot cycle into the documented categories", () => {
    const categories = Array.from({ length: FAULT_CYCLE }, (_, index) => faultCategory(index))
    assert.strictEqual(categories.filter((c) => c === "provider_outage_persistent").length, 1)
    assert.strictEqual(categories.filter((c) => c === "db_failure_once").length, 1)
    assert.strictEqual(categories.filter((c) => c === "provider_fail_before_once").length, 4)
    assert.strictEqual(categories.filter((c) => c === "provider_timeout_after_effect_once").length, 2)
    assert.strictEqual(categories.filter((c) => c === "clean").length, 12)
  })

  it("injects provider faults per attempt and DB failure only on slot 1", () => {
    assert.strictEqual(providerFault(0, 1), "fail_before")
    assert.strictEqual(providerFault(0, 3), "fail_before")
    assert.strictEqual(providerFault(0, 4), "none")
    assert.strictEqual(providerFault(2, 1), "fail_before")
    assert.strictEqual(providerFault(2, 2), "none")
    assert.strictEqual(providerFault(5, 1), "fail_before")
    assert.strictEqual(providerFault(6, 1), "fail_after")
    assert.strictEqual(providerFault(6, 2), "none")
    assert.strictEqual(providerFault(7, 1), "fail_after")
    assert.strictEqual(providerFault(8, 1), "none")
    assert.strictEqual(shouldFailDbWrite(1), true)
    assert.strictEqual(shouldFailDbWrite(21), true)
    assert.strictEqual(shouldFailDbWrite(0), false)
    assert.strictEqual(shouldFailDbWrite(2), false)
  })

  it("derives benchmark index from event id", () => {
    assert.strictEqual(benchmarkIndex("evt-42"), 42)
    assert.strictEqual(benchmarkIndex("evt-0"), 0)
    assert.strictEqual(benchmarkIndex("custom-event"), -1)
  })
})
